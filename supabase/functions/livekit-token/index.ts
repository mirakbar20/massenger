import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { AccessToken } from 'https://esm.sh/livekit-server-sdk@1.2.4';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    status,
  });

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  try {
    const authHeader = req.headers.get('Authorization');
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!authHeader || !supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
      return json({ error: 'Unauthorized' }, 401);
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser();

    if (authError || !user) {
      return json({ error: 'Unauthorized' }, 401);
    }

    const apiKey = Deno.env.get('LIVEKIT_API_KEY');
    const apiSecret = Deno.env.get('LIVEKIT_API_SECRET');
    if (!apiKey || !apiSecret) {
      return json({ error: 'LiveKit API keys are not configured on the server' }, 500);
    }

    const body = await req.json().catch(() => ({}));

    // Diagnostic mode: proves that the function and LiveKit secrets are
    // configured without creating a joinable room or leaking a token.
    if (body?.healthcheck === true) {
      return json({ ok: true, livekitConfigured: true });
    }

    const roomName = typeof body?.roomName === 'string' ? body.roomName.trim() : '';
    const accessCode = typeof body?.accessCode === 'string' ? body.accessCode.trim() : '';

    if (!roomName || roomName.length > 128 || !/^[a-zA-Z0-9_-]+$/.test(roomName)) {
      return json({ error: 'Invalid roomName' }, 400);
    }
    if (accessCode.length > 128) {
      return json({ error: 'Invalid access code' }, 400);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Resolve the room against a real call or an active voice room. A token is
    // never issued for an arbitrary room name. Calls and voice rooms live in
    // separate namespaces (`call-…` vs `room-…`), so a call row cannot be
    // pointed at a private voice room to bypass its access code.
    let roomType: 'call' | 'voice' | null = null;
    let callId: string | null = null;

    if (roomName.startsWith('call-')) {
      const { data: call, error: callError } = await admin
        .from('calls')
        .select('id, chat_id, status, room_name')
        .eq('room_name', roomName)
        .in('status', ['ringing', 'active'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (callError) {
        console.error('[livekit-token] call lookup failed:', callError.message);
        return json({ error: 'Failed to verify room access' }, 500);
      }
      if (!call) {
        return json({ error: 'Call is not active or does not exist' }, 403);
      }

      const { data: membership, error: membershipError } = await admin
        .from('chat_participants')
        .select('user_id')
        .eq('chat_id', call.chat_id)
        .eq('user_id', user.id)
        .maybeSingle();

      if (membershipError) {
        console.error('[livekit-token] membership lookup failed:', membershipError.message);
        return json({ error: 'Failed to verify room access' }, 500);
      }
      if (!membership) {
        return json({ error: 'You are not a member of this call' }, 403);
      }

      roomType = 'call';
      callId = call.id;
    } else if (roomName.startsWith('room-')) {
      const { data: voiceRoom, error: voiceError } = await admin
        .from('voice_rooms')
        .select('id, is_active, is_private, access_code, creator_id, created_by_id')
        .eq('id', roomName)
        .eq('is_active', true)
        .maybeSingle();

      if (voiceError) {
        console.error('[livekit-token] voice room lookup failed:', voiceError.message);
        return json({ error: 'Failed to verify room access' }, 500);
      }
      if (!voiceRoom) {
        return json({ error: 'Room is not active or does not exist' }, 403);
      }

      const isCreator =
        voiceRoom.creator_id === user.id || voiceRoom.created_by_id === user.id;
      const codeMatches =
        typeof voiceRoom.access_code === 'string' &&
        voiceRoom.access_code.length > 0 &&
        accessCode === voiceRoom.access_code;

      if (voiceRoom.is_private && !isCreator && !codeMatches) {
        return json({ error: 'Invalid room access code' }, 403);
      }

      roomType = 'voice';
    } else {
      return json({ error: 'Invalid roomName' }, 400);
    }

    // Never trust a client-supplied display name: take it from the profile.
    const { data: profile } = await admin
      .from('profiles')
      .select('full_name, username')
      .eq('id', user.id)
      .maybeSingle();
    const displayName = String(profile?.full_name || profile?.username || 'User').slice(0, 80);

    const at = new AccessToken(apiKey, apiSecret, {
      identity: user.id,
      name: displayName,
      metadata: JSON.stringify({ roomType, callId }),
    });

    at.addGrant({
      roomJoin: true,
      room: roomName,
      canPublish: true,
      canSubscribe: true,
    });

    const token = await at.toJwt();

    return json({ token, roomName, roomType, callId });
  } catch (error: any) {
    console.error('Error generating LiveKit token:', error?.message || error);
    return json({ error: 'Internal server error' }, 500);
  }
});
