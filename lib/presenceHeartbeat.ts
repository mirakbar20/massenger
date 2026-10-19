// ============================================================
// presenceHeartbeat — keep the server-side presence fresh
// ============================================================
// Clients cannot write profiles.status/last_seen directly. These RPCs are the
// only way to mark the current account online/offline.

import { supabase } from './supabase';
import { getCurrentSessionId } from './sessionRegistry';

export async function sendPresenceHeartbeat(): Promise<void> {
  const sessionId = await getCurrentSessionId();
  const { error } = await supabase.rpc('presence_heartbeat', {
    _session_id: sessionId,
  });
  if (error) throw error;
}

export async function markPresenceOffline(): Promise<void> {
  const sessionId = await getCurrentSessionId();
  if (!sessionId) return;

  const { error } = await supabase.rpc('mark_presence_offline', {
    _session_id: sessionId,
  });
  if (error) throw error;
}
