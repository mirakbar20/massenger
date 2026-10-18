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
  acceptCall: (callId: string) => Promise<void>;
  rejectCall: (callId: string) => Promise<void>;
  endCall: (callId: string) => Promise<void>;
  fetchCallHistory: (chatId: string) => Promise<void>;
  subscribeToCalls: () => void;
  unsubscribeFromCalls: () => void;
}

let callsChannel: any = null;
// Guard against double-taps: a second startCall() while the first is still in
// flight reuses the same row instead of creating a duplicate call.
let pendingStartCall: Promise<string> | null = null;

export const useCallStore = create<CallState>()((set, get) => ({
  activeCall: null,
  incomingCalls: [],
  callHistory: [],
  isLoading: false,

  startCall: (chatId, type) => {
    if (pendingStartCall) return pendingStartCall;
    pendingStartCall = (async () => {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) throw new Error('Not authenticated');

    const roomName = `call-${Date.now()}`;

    const { data, error } = await supabase
      .from('calls')
      .insert({
        chat_id: chatId,
        caller_id: userData.user.id,
        type,
        status: 'ringing',
        room_name: roomName,
      })
      .select()
      .single();

    if (error) throw error;

    // Add caller as participant
    await supabase.from('call_participants').insert({
      call_id: data.id,
      user_id: userData.user.id,
      is_video_enabled: type === 'video',
    });

    const call: Call = {
      id: data.id,
      chatId: data.chat_id,
      callerId: data.caller_id,
      type: data.type,
      status: data.status,
      roomName: data.room_name,
      duration: 0,
      createdAt: data.created_at,
    };

    set({ activeCall: call });
    return data.id;
    })().finally(() => {
      pendingStartCall = null;
    });
    return pendingStartCall;
  },

  acceptCall: async (callId) => {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) throw new Error('Not authenticated');

    const { error } = await supabase
      .from('calls')
      .update({
        status: 'active',
        started_at: new Date().toISOString(),
      })
      .eq('id', callId);

    if (error) throw error;

    // Add participant
    await supabase.from('call_participants').insert({
      call_id: callId,
      user_id: userData.user.id,
    });

    // Update state
    const { incomingCalls } = get();
    const call = incomingCalls.find((c) => c.id === callId);
    if (call) {
      set({
        activeCall: { ...call, status: 'active', startedAt: new Date().toISOString() },
        incomingCalls: incomingCalls.filter((c) => c.id !== callId),
      });
    }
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

    const { error } = await supabase
      .from('calls')
      .update({
        status: 'ended',
        ended_at: new Date().toISOString(),
        duration,
      })
      .eq('id', callId);

    if (error) throw error;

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

      const calls: Call[] = (data || []).map((c) => ({
        id: c.id,
        chatId: c.chat_id,
        callerId: c.caller_id,
        type: c.type,
        status: c.status,
        roomName: c.room_name,
        startedAt: c.started_at,
        endedAt: c.ended_at,
        duration: c.duration || 0,
        createdAt: c.created_at,
      }));

      set({ callHistory: calls, isLoading: false });
    } catch (error) {
      console.error('[CallStore] Failed to fetch call history:', error);
      set({ isLoading: false });
    }
  },

  subscribeToCalls: () => {
    if (callsChannel) return;

    const user = useAuthStore.getState().user;
    // Note: getUser is async, but we can set up the subscription
    // and filter in the callback

    callsChannel = supabase
      .channel('calls')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'calls' },
        async (payload) => {
          const newCall = payload.new as any;

          // Check if this call is for the current user
          const { data: { user } } = await supabase.auth.getUser();
          if (!user) return;

          // If user is a participant in the chat, show as incoming
          const { data: participants } = await supabase
            .from('chat_participants')
            .select('user_id')
            .eq('chat_id', newCall.chat_id)
            .eq('user_id', user.id)
            .single();

          if (participants && newCall.caller_id !== user.id) {
            const incomingCall: Call = {
              id: newCall.id,
              chatId: newCall.chat_id,
              callerId: newCall.caller_id,
              type: newCall.type,
              status: 'ringing',
              roomName: newCall.room_name,
              duration: 0,
              createdAt: newCall.created_at,
            };

            set((state) => ({
              incomingCalls: [...state.incomingCalls, incomingCall],
            }));
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'calls' },
        (payload) => {
          const updatedCall = payload.new as any;

          // If call is no longer ringing, remove it from incoming calls
          if (updatedCall.status !== 'ringing') {
            set((state) => ({
              incomingCalls: state.incomingCalls.filter((c) => c.id !== updatedCall.id),
            }));
          }

          // Update active call if it's the same one
          set((state) => {
            if (state.activeCall && state.activeCall.id === updatedCall.id) {
              // If call status changed to ended/rejected, we might also want to set it to null
              if (updatedCall.status === 'ended' || updatedCall.status === 'rejected' || updatedCall.status === 'missed') {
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
  },

  unsubscribeFromCalls: () => {
    if (callsChannel) {
      supabase.removeChannel(callsChannel);
      callsChannel = null;
    }
  },
}));
