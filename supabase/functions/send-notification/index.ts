// ============================================================
// Supabase Edge Function: Send Push Notification
// Deploy: supabase functions deploy send-notification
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
  messageText: string;
  type?: "message" | "call" | "system";
}

interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  data: Record<string, any>;
  sound?: string;
  badge?: number;
}

serve(async (req: Request) => {
  // Handle CORS preflight requests
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

    // Create Supabase client with service role key for admin access
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Get the authorization header
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      throw new Error("Missing authorization header");
    }

    // Verify the user
    const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: authError,
    } = await supabaseUser.auth.getUser();

    if (authError || !user) {
      throw new Error("Unauthorized");
    }

    // Parse request body
    const payload: PushPayload = await req.json();
    const { chatId, senderId, messageText, type = "message" } = payload;

    if (!chatId || !senderId || !messageText) {
      throw new Error("Missing required fields: chatId, senderId, messageText");
    }
    if (senderId !== user.id) {
      throw new Error("senderId must match the authenticated user");
    }

    const { data: senderMembership, error: membershipError } = await supabase
      .from("chat_participants")
      .select("user_id")
      .eq("chat_id", chatId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (membershipError || !senderMembership) {
      throw new Error("User is not a member of this chat");
    }

    // Get sender info
    const { data: senderProfile, error: senderError } = await supabase
      .from("profiles")
      .select("username, avatar_url")
      .eq("id", senderId)
      .single();

    if (senderError || !senderProfile) {
      throw new Error("Sender not found");
    }

    // Get chat participants (except sender)
    const { data: participants, error: participantsError } = await supabase
      .from("chat_participants")
      .select("user_id")
      .eq("chat_id", chatId)
      .neq("user_id", senderId);

    if (participantsError) {
      throw new Error("Failed to fetch participants");
    }

    if (!participants || participants.length === 0) {
      return new Response(
        JSON.stringify({ success: true, message: "No participants to notify" }),
        {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
          status: 200,
        }
      );
    }

    // Get push tokens for all participants
    const participantIds = participants.map((p) => p.user_id);
    const { data: tokens, error: tokensError } = await supabase
      .from("push_tokens")
      .select("token, platform, user_id")
      .in("user_id", participantIds)
      .eq("is_active", true);

    if (tokensError) {
      throw new Error("Failed to fetch push tokens");
    }

    if (!tokens || tokens.length === 0) {
      return new Response(
        JSON.stringify({ success: true, message: "No push tokens found" }),
        {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
          status: 200,
        }
      );
    }

    // Get chat name for notification
    const { data: chat } = await supabase
      .from("chats")
      .select("name, type")
      .eq("id", chatId)
      .single();

    const chatName = chat?.type === "group" ? chat.name : senderProfile.username;

    // Prepare Expo push messages
    const messages: ExpoPushMessage[] = tokens.map((token) => ({
      to: token.token,
      title: chatName || "New Message",
      body:
        type === "call"
          ? `${senderProfile.username} is calling you`
          : messageText.length > 100
          ? `${messageText.substring(0, 100)}...`
          : messageText,
      data: {
        chatId,
        senderId,
        type,
        senderName: senderProfile.username,
      },
      sound: "default",
    }));

    // Send push notifications via Expo Push API
    const abortController = new AbortController();
    const timeout = setTimeout(() => abortController.abort(), 10000);
    const expoResponse = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(messages),
      signal: abortController.signal,
    });
    clearTimeout(timeout);

    const expoResult = await expoResponse.json();

    // Check for errors
    if (expoResult.errors && expoResult.errors.length > 0) {
      console.error("Expo push errors:", expoResult.errors);

      // Deactivate invalid tokens
      for (const error of expoResult.errors) {
        if (error.message?.includes("InvalidCredentials") || 
            error.message?.includes("DeviceNotRegistered")) {
          const errorTokens = error.details?.tokens || [];
          if (errorTokens.length > 0) {
            await supabase
              .from("push_tokens")
              .update({ is_active: false })
              .in("token", errorTokens);
          }
        }
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        notificationsSent: messages.length,
        tokensFound: tokens.length,
      }),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      }
    );
  } catch (error) {
    console.error("Error in send-notification:", error);
    return new Response(
      JSON.stringify({ error: error.message || "Internal server error" }),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 400,
      }
    );
  }
});
