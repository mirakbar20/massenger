// ============================================================
// useCallStore — State management for calls
// ============================================================

import { create } from 'zustand';
import { supabase } from '@/lib/supabase';
import type { CallType } from '@/types';
import { useAuthStore } from './useAuthStore';

export interface Call {
  id: string;
  chatId: string;
  callerId: string;
  type: CallType;
  status: 'ringing' | 'active' | 'ended' | 'missed' | 'rejected';
  roomName?: string;
  startedAt?: string;
  endedAt?: string;
  duration: number;
  createdAt: string;
}

interface CallState {
  activeCall: Call | null;
  incomingCalls: Call[];
  callHistory: Call[];
  isLoading: boolean;

  // Actions
  startCall: (chatId: string, type: CallType) => Promise<string>;
  acceptCall: (callId: string) => Promise<Call | null>;
  rejectCall: (callId: string) => Promise<void>;
  endCall: (callId: string) => Promise<void>;
  fetchCallHistory: (chatId: string) => Promise<void>;
  subscribeToCalls: () => void;
  unsubscribeFromCalls: () => void;
}

function mapCallRow(row: any): Call {
  return {
    id: row.id,
    chatId: row.chat_id,
    callerId: row.caller_id,
    type: row.type,
    status: row.status,
    roomName: row.room_name,
    startedAt: row.started_at || undefined,
    endedAt: row.ended_at || undefined,
    duration: row.duration || 0,
    createdAt: row.created_at,
  };
}

let callsChannel: any = null;
// Guard against double-taps: a second startCall() while the first is still in
// flight reuses the same row instead of creating a duplicate call.
let pendingStartCall: Promise<string> | null = null;
// Ringing calls older than this are leftovers from a killed app / lost network.
// They must not reappear as ghost incoming calls after a restart.
const RINGING_CALL_TTL_MS = 90_000;

function isFreshRingingCall(createdAt: string | undefined): boolean {
  if (!createdAt) return false;
  const timestamp = Date.parse(createdAt);
  return Number.isFinite(timestamp) && timestamp >= Date.now() - RINGING_CALL_TTL_MS;
}

export const useCallStore = create<CallState>()((set, get) => ({
  activeCall: null,
  incomingCalls: [],
  callHistory: [],
  isLoading: false,

  startCall: (chatId, type) => {
    if (pendingStartCall) return pendingStartCall;
    pendingStartCall = (async () => {
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user ?? (await supabase.auth.getUser()).data.user;
    if (!user) throw new Error('Not authenticated');

    // Don't start a second call while this chat already has a live one. Stale
    // ringing rows are ignored so a crashed old call cannot block the chat.
    const { data: existingCalls, error: existingError } = await supabase
      .from('calls')
      .select('id, status, created_at')
      .eq('chat_id', chatId)
      .in('status', ['ringing', 'active'])
      .order('created_at', { ascending: false })
      .limit(5);

    if (existingError) throw existingError;

    const blockingCall = (existingCalls || []).find(
      (call) =>
        call.status === 'active' ||
        (call.status === 'ringing' && isFreshRingingCall(call.created_at))
    );
    if (blockingCall) {
      throw new Error(
        blockingCall.status === 'active'
          ? 'В этом чате уже идёт звонок.'
          : 'В этом чате уже есть входящий звонок.'
      );
    }

    const roomName = `call-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    const { data, error } = await supabase
      .from('calls')
      .insert({
        chat_id: chatId,
        caller_id: user.id,
        type,
        status: 'ringing',
        room_name: roomName,
      })
      .select()
      .single();

    if (error) throw error;

    // Add caller as participant (idempotent for retries).
    const { error: participantError } = await supabase
      .from('call_participants')
      .upsert(
        {
          call_id: data.id,
          user_id: user.id,
          is_video_enabled: type === 'video',
        },
        { onConflict: 'call_id,user_id' }
      );
    if (participantError && __DEV__) {
      console.warn('[CallStore] Failed to add caller participant:', participantError.message);
    }

    const call = mapCallRow(data);
    set({ activeCall: call });

    // Tell the other participants about the call. Push is best-effort: a
    // failure must not prevent the caller from entering the room.
    void supabase.functions
      .invoke('send-notification', {
        body: {
          chatId,
          senderId: user.id,
          messageText: type === 'video' ? 'Входящий видеозвонок' : 'Входящий звонок',
          type: 'call',
          callId: data.id,
        },
      })
      .then(({ error: pushError }) => {
        if (pushError && __DEV__) {
          console.warn('[CallStore] Call push failed:', pushError.message);
        }
      })
      .catch((pushError) => {
        if (__DEV__) console.warn('[CallStore] Call push failed:', pushError);
      });

    return data.id;
    })().finally(() => {
      pendingStartCall = null;
    });
    return pendingStartCall;
  },

  acceptCall: async (callId) => {
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user ?? (await supabase.auth.getUser()).data.user;
    if (!user) throw new Error('Not authenticated');

    const { data: currentCall, error: currentError } = await supabase
      .from('calls')
      .select('*')
      .eq('id', callId)
      .maybeSingle();

    if (currentError) throw currentError;
    if (!currentCall) throw new Error('Звонок не найден.');
    if (currentCall.status !== 'ringing' && currentCall.status !== 'active') {
      throw new Error('Звонок уже завершён.');
    }

    let callRow = currentCall;
    if (currentCall.status === 'ringing') {
      const { data: updated, error: updateError } = await supabase
        .from('calls')
        .update({
          status: 'active',
          started_at: new Date().toISOString(),
        })
        .eq('id', callId)
        .eq('status', 'ringing')
        .select()
        .maybeSingle();

      if (updateError) throw updateError;
      if (!updated) {
        // The caller cancelled between our read and update.
        throw new Error('Звонок уже завершён.');
      }
      callRow = updated;
    }

    // Add participant (primary key call_id+user_id makes this retry-safe).
    const { error: participantError } = await supabase
      .from('call_participants')
      .upsert(
        {
          call_id: callId,
          user_id: user.id,
        },
        { onConflict: 'call_id,user_id' }
      );
    if (participantError) throw participantError;

    const call = mapCallRow(callRow);
    set((state) => ({
      activeCall: call,
      incomingCalls: state.incomingCalls.filter((c) => c.id !== callId),
    }));
    return call;
  },

  rejectCall: async (callId) => {
    const { error } = await supabase
      .from('calls')
      .update({ status: 'rejected', ended_at: new Date().toISOString() })
      .eq('id', callId);

    if (error) throw error;

    set((state) => ({
      incomingCalls: state.incomingCalls.filter((c) => c.id !== callId),
    }));
  },

  endCall: async (callId) => {
    const { activeCall } = get();
    if (!activeCall || activeCall.id !== callId) return;

    const startedAt = activeCall.startedAt ? new Date(activeCall.startedAt) : new Date();
    const duration = Math.floor((Date.now() - startedAt.getTime()) / 1000);
    // A call that was never accepted is "missed", not "ended".
    const finalStatus = activeCall.status === 'ringing' ? 'missed' : 'ended';

    const endedAt = new Date().toISOString();
    const { error } = await supabase
      .from('calls')
      .update({
        status: finalStatus,
        ended_at: endedAt,
        duration,
      })
      .eq('id', callId);

    if (error) throw error;

    // Close the participant row too, so call history does not show a user as
    // still being in a room that has already ended.
    const userId = useAuthStore.getState().user?.id;
    if (userId) {
      const { error: participantError } = await supabase
        .from('call_participants')
        .update({ left_at: endedAt })
        .eq('call_id', callId)
        .eq('user_id', userId)
        .is('left_at', null);
      if (participantError && __DEV__) {
        console.warn('[CallStore] Could not close call participant:', participantError.message);
      }
    }

    set({ activeCall: null });
  },

  fetchCallHistory: async (chatId) => {
    set({ isLoading: true });

    try {
      const { data, error } = await supabase
        .from('calls')
        .select('*')
        .eq('chat_id', chatId)
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) throw error;

      const calls: Call[] = (data || []).map(mapCallRow);

      set({ callHistory: calls, isLoading: false });
    } catch (error) {
      console.error('[CallStore] Failed to fetch call history:', error);
      set({ isLoading: false });
    }
  },

  subscribeToCalls: () => {
    if (callsChannel) return;

    const currentUserId = useAuthStore.getState().user?.id;

    const loadRingingCalls = async () => {
      const userId = useAuthStore.getState().user?.id;
      if (!userId) return;

      const { data: memberships } = await supabase
        .from('chat_participants')
        .select('chat_id')
        .eq('user_id', userId);
      const chatIds = (memberships || []).map((m) => m.chat_id);
      if (chatIds.length === 0) return;

      const { data: ringing, error } = await supabase
        .from('calls')
        .select('*')
        .in('chat_id', chatIds)
        .eq('status', 'ringing')
        .neq('caller_id', userId)
        .gte('created_at', new Date(Date.now() - RINGING_CALL_TTL_MS).toISOString())
        .order('created_at', { ascending: false })
        .limit(10);

      if (error || !ringing?.length) return;

      set((state) => {
        const byId = new Map(state.incomingCalls.map((call) => [call.id, call]));
        for (const row of ringing) byId.set(row.id, mapCallRow(row));
        return { incomingCalls: [...byId.values()] };
      });
    };

    callsChannel = supabase
      .channel('calls')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'calls' },
        async (payload) => {
          const newCall = payload.new as any;
          const userId = useAuthStore.getState().user?.id;
          if (!userId || newCall.caller_id === userId) return;

          // If the user is a participant in the chat, show as incoming.
          const { data: membership } = await supabase
            .from('chat_participants')
            .select('user_id')
            .eq('chat_id', newCall.chat_id)
            .eq('user_id', userId)
            .maybeSingle();

          if (!membership) return;

          const incomingCall = mapCallRow(newCall);
          set((state) => {
            if (state.incomingCalls.some((call) => call.id === incomingCall.id)) return state;
            return { incomingCalls: [...state.incomingCalls, incomingCall] };
          });
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'calls' },
        (payload) => {
          const updatedCall = payload.new as any;

          // If call is no longer ringing, remove it from incoming calls.
          if (updatedCall.status !== 'ringing') {
            set((state) => ({
              incomingCalls: state.incomingCalls.filter((c) => c.id !== updatedCall.id),
            }));
          }

          // Update active call if it's the same one
          set((state) => {
            if (state.activeCall && state.activeCall.id === updatedCall.id) {
              if (
                updatedCall.status === 'ended' ||
                updatedCall.status === 'rejected' ||
                updatedCall.status === 'missed'
              ) {
                return { activeCall: null };
              }
              return {
                activeCall: {
                  ...state.activeCall,
                  status: updatedCall.status,
                  endedAt: updatedCall.ended_at,
                  duration: updatedCall.duration || 0,
                },
              };
            }
            return state;
          });
        }
      )
      .subscribe();

    // Realtime only delivers events created after subscribing. Catch any call
    // that started while the app was closed or the socket was reconnecting.
    if (currentUserId) void loadRingingCalls();
  },

  unsubscribeFromCalls: () => {
    if (callsChannel) {
      supabase.removeChannel(callsChannel);
      callsChannel = null;
    }
  },
}));
