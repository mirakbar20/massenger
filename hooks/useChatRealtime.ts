// ============================================================
// useChatRealtime — per-chat presence, typing and read receipts
// ------------------------------------------------------------
// One Supabase Realtime channel per open chat that provides:
//   * othersOnline — is the other participant currently in this chat
//   * othersTyping — live "печатает…" via broadcast
//   * notifyTyping — throttled typing broadcast to call on keystroke
//   * read receipts — marks my own messages read as the other side's
//     read cursor (chat_participants.last_read_at) advances
// ============================================================

import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { useChatStore } from '@/store/useChatStore';

export function useChatRealtime(chatId?: string) {
  const [othersOnline, setOthersOnline] = useState(false);
  const [othersTyping, setOthersTyping] = useState(false);

  const channelRef = useRef<any>(null);
  const typingTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSent = useRef(0);

  const uid = useAuthStore((s) => s.user?.id);

  // Apply the other participant's read cursor to my messages.
  const applyOthersRead = useCallback(
    (upTo?: string | null) => {
      if (!chatId || !uid || !upTo) return;
      useChatStore.getState().markOwnMessagesRead(chatId, uid, upTo);
    },
    [chatId, uid],
  );

  useEffect(() => {
    if (!chatId || !uid) return;

    // Seed read receipts with the current cursor.
    (async () => {
      try {
        const { data } = await supabase.rpc('get_others_last_read', { _chat_id: chatId });
        applyOthersRead(data as any);
      } catch {}
    })();

    const channel = supabase.channel(`chat:${chatId}`, {
      config: { presence: { key: uid } },
    });
    channelRef.current = channel;

    channel
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState();
        const others = Object.keys(state).filter((k) => k !== uid);
        setOthersOnline(others.length > 0);
      })
      .on('broadcast', { event: 'typing' }, (msg: any) => {
        if (msg?.payload?.userId && msg.payload.userId !== uid) {
          setOthersTyping(true);
          if (typingTimeout.current) clearTimeout(typingTimeout.current);
          typingTimeout.current = setTimeout(() => setOthersTyping(false), 3000);
        }
      })
      // The other side moving their read cursor -> mark my messages read.
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'chat_participants', filter: `chat_id=eq.${chatId}` },
        (payload: any) => {
          const row = payload.new;
          if (row && row.user_id !== uid) applyOthersRead(row.last_read_at);
        },
      )
      .subscribe(async (status: string) => {
        if (status === 'SUBSCRIBED') {
          try {
            await channel.track({ online_at: new Date().toISOString() });
          } catch {}
        }
      });

    return () => {
      if (typingTimeout.current) clearTimeout(typingTimeout.current);
      supabase.removeChannel(channel);
      channelRef.current = null;
      setOthersOnline(false);
      setOthersTyping(false);
    };
  }, [chatId, uid, applyOthersRead]);

  // Throttled: broadcast at most once per second while typing.
  const notifyTyping = useCallback(() => {
    const now = Date.now();
    if (now - lastTypingSent.current < 1000) return;
    lastTypingSent.current = now;
    channelRef.current?.send({
      type: 'broadcast',
      event: 'typing',
      payload: { userId: uid },
    });
  }, [uid]);

  return { othersOnline, othersTyping, notifyTyping };
}
