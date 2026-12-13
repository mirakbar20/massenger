// ============================================================
// Supabase Edge Function: Send Push Notification
// Deploy: supabase functions deploy send-notification
//
// Contract:
//   message: { chatId, senderId, messageId, messageText?, type: 'message' }
//   call:    { chatId, senderId, callId, type: 'call' }
// The sender is always taken from the verified JWT, never from the body.
// ============================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

interface PushPayload {
  chatId: string;
  senderId: string;
  messageText?: string;
  messageId?: string;
  callId?: string;
  // "system" is intentionally not accepted from clients: otherwise any chat
  // member could push arbitrary text to every participant.
  type?: "message" | "call";
}

interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  sound?: string;
  priority?: "default" | "normal" | "high";
}

function fail(message: string, status = 400): never {
  const error = new Error(message) as Error & { status?: number };
  error.status = status;
  throw error;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 405,
    });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

    if (!supabaseUrl || !supabaseServiceKey || !supabaseAnonKey) {
      return new Response(JSON.stringify({ error: "Server is not configured" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 500,
      });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) fail("Missing authorization header", 401);

    const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader! } },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const {
      data: { user },
      error: authError,
    } = await supabaseUser.auth.getUser();
    if (authError || !user) fail("Unauthorized", 401);

    const payload: PushPayload = await req.json();
    const { chatId, senderId, type = "message" } = payload;

    if (!chatId || !senderId) {
      fail("Missing required fields: chatId, senderId");
    }
    if (senderId !== user.id) {
      fail("senderId must match the authenticated user", 403);
    }
    if (!["message", "call"].includes(type)) {
      fail("Unsupported notification type");
    }

    const { data: senderMembership, error: membershipError } = await supabase
      .from("chat_participants")
      .select("user_id")
      .eq("chat_id", chatId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (membershipError || !senderMembership) {
      fail("User is not a member of this chat", 403);
    }

    // Validate the event against the database instead of trusting the body.
    let notificationText = (payload.messageText || "").trim();
    let messageId: string | undefined;
    let callId: string | undefined;
    let isVideo = false;
    let roomName: string | undefined;

    if (type === "message") {
      if (!payload.messageId) fail("messageId is required for message notifications");
      const { data: message, error: messageError } = await supabase
        .from("messages")
        .select("id, chat_id, sender_id, content, type, deleted_at")
        .eq("id", payload.messageId)
        .maybeSingle();

      if (messageError || !message) fail("Message not found", 404);
      if (message.chat_id !== chatId) fail("Message does not belong to this chat");
      if (message.sender_id !== senderId) fail("Message was not sent by this user", 403);
      if (message.deleted_at) fail("Message was deleted", 410);

      messageId = message.id;
      const mediaTypes = ["image", "video", "file", "audio", "voice", "gif"];
      notificationText = mediaTypes.includes(message.type)
        ? "Вложение"
        : (message.content || notificationText || "Новое сообщение").trim();
    } else if (type === "call") {
      if (!payload.callId) fail("callId is required for call notifications");
      const { data: call, error: callError } = await supabase
        .from("calls")
        .select("id, chat_id, caller_id, type, status, room_name")
        .eq("id", payload.callId)
        .maybeSingle();

      if (callError || !call) fail("Call not found", 404);
      if (call.chat_id !== chatId) fail("Call does not belong to this chat");
      if (call.caller_id !== senderId) fail("Call was not started by this user", 403);
      if (call.status !== "ringing") fail("Call is not ringing", 409);

      callId = call.id;
      roomName = call.room_name;
      isVideo = call.type === "video";
      notificationText = isVideo ? "Входящий видеозвонок" : "Входящий звонок";
    }

    const { data: senderProfile, error: senderError } = await supabase
      .from("profiles")
      .select("full_name, username, avatar_url")
      .eq("id", senderId)
      .maybeSingle();
    if (senderError || !senderProfile) fail("Sender not found", 404);

    const { data: participants, error: participantsError } = await supabase
      .from("chat_participants")
      .select("user_id, is_muted")
      .eq("chat_id", chatId)
      .neq("user_id", senderId);
    if (participantsError) fail("Failed to fetch participants", 500);

    // A muted chat suppresses message pushes (calls still ring, like compact UI).
    const recipients = (participants || []).filter(
      (participant) => type === "call" || participant.is_muted !== true
    );

    if (recipients.length === 0) {
      return new Response(
        JSON.stringify({ success: true, message: "No participants to notify" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
      );
    }

    const participantIds = recipients.map((p) => p.user_id);

    // Notification preferences are stored on the profile so the server can
    // honour toggles even when the recipient app is not running.
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, ui_preferences")
      .in("id", participantIds);

    const prefsById = new Map<string, Record<string, unknown>>();
    for (const profile of profiles || []) {
      const prefs = profile.ui_preferences;
      prefsById.set(
        profile.id,
        prefs && typeof prefs === "object" && !Array.isArray(prefs)
          ? (prefs as Record<string, unknown>)
          : {}
      );
    }

    const { data: tokens, error: tokensError } = await supabase
      .from("push_tokens")
      .select("token, platform, user_id")
      .in("user_id", participantIds)
      .eq("is_active", true);
    if (tokensError) fail("Failed to fetch push tokens", 500);

    const eligibleTokens = (tokens || []).filter((token) => {
      const prefs = prefsById.get(token.user_id) || {};
      return prefs.pushNotifications !== false;
    });

    if (eligibleTokens.length === 0) {
      return new Response(
        JSON.stringify({ success: true, message: "No push tokens found" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
      );
    }

    const { data: chat } = await supabase
      .from("chats")
      .select("name, type")
      .eq("id", chatId)
      .maybeSingle();

    const senderName = senderProfile.full_name || senderProfile.username || "Пользователь";
    const chatName = chat?.type === "group" && chat.name ? chat.name : senderName;

    const messages: ExpoPushMessage[] = eligibleTokens.map((token) => {
      const prefs = prefsById.get(token.user_id) || {};
      const previewEnabled = prefs.messagePreview !== false;
      const soundEnabled = prefs.messageSounds !== false;

      const body =
        type === "call"
          ? notificationText
          : previewEnabled
          ? notificationText.length > 100
            ? `${notificationText.substring(0, 100)}...`
            : notificationText
          : "Новое сообщение";

      const data: Record<string, unknown> = {
        chatId,
        senderId,
        senderName,
        type,
      };
      if (messageId) data.messageId = messageId;
      if (callId) {
        data.callId = callId;
        data.roomName = roomName;
        data.isVideo = isVideo;
      }

      return {
        to: token.token,
        title: chatName,
        body,
        data,
        sound: soundEnabled ? "default" : undefined,
        priority: type === "call" ? "high" : "default",
      };
    });

    const abortController = new AbortController();
    const timeout = setTimeout(() => abortController.abort(), 10000);
    const expoResponse = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(messages),
      signal: abortController.signal,
    });
    clearTimeout(timeout);

    if (!expoResponse.ok) {
      const errorBody = await expoResponse.text();
      console.error(
        `[send-notification] Expo push failed (${expoResponse.status}):`,
        errorBody.slice(0, 300)
      );
      fail("Push provider request failed", 502);
    }

    const expoResult = await expoResponse.json();
    if (Array.isArray(expoResult?.errors) && expoResult.errors.length > 0) {
      fail(
        `Expo push failed: ${JSON.stringify(expoResult.errors).slice(0, 300)}`,
        502
      );
    }

    const tickets = Array.isArray(expoResult?.data) ? expoResult.data : [];
    const invalidTokens: string[] = [];

    tickets.forEach((ticket: any, index: number) => {
      if (
        ticket?.status === "error" &&
        (ticket?.details?.error === "DeviceNotRegistered" ||
          ticket?.details?.error === "InvalidCredentials")
      ) {
        const token = messages[index]?.to;
        if (token) invalidTokens.push(token);
      }
    });

    if (invalidTokens.length > 0) {
      await supabase
        .from("push_tokens")
        .update({ is_active: false })
        .in("token", invalidTokens);
    }

    return new Response(
      JSON.stringify({
        success: true,
        notificationsSent: Math.max(0, tickets.length - invalidTokens.length),
        tokensFound: eligibleTokens.length,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 }
    );
  } catch (error: any) {
    console.error("Error in send-notification:", error?.message || error);
    return new Response(
      JSON.stringify({ error: error?.message || "Internal server error" }),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: error?.status || 400,
      }
    );
  }
});
