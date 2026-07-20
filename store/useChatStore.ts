import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { encryptMessage, decryptMessage, encryptWithKey, decryptWithKey, type EncryptedData } from '@/lib/crypto';
import { getPrivateKey, getPublicKeyFromServer, getSessionKey } from '@/lib/keyStorage';
import type { Chat, Message } from '@/types';

// Synchronously read the current user id from the auth store — avoids a
// network round-trip to supabase.auth.getUser() on the hot send/receive path.
const currentUserId = (): string | undefined => useAuthStore.getState().user?.id;

// How many messages to load per page when opening a chat / scrolling up.
const MESSAGE_PAGE_SIZE = 40;

// Map a raw DB row -> app Message, decrypting if needed. `keyCache` lets the
// caller reuse sender public keys across a batch instead of one fetch per row.
async function formatMessageRow(
  m: any,
  myUserId: string,
  keyCache?: Map<string, string | null>,
  myPrivateKey?: string | null,
): Promise<Message> {
  let text = m.content ?? m.text ?? '';

  if (m.is_encrypted && m.encryption_metadata) {
    try {
      const encryptedData: EncryptedData = JSON.parse(m.encryption_metadata);
      const priv = myPrivateKey ?? (await getPrivateKey(myUserId));
      let senderPub: string | null;
      if (keyCache && keyCache.has(m.sender_id)) {
        senderPub = keyCache.get(m.sender_id) ?? null;
      } else {
        senderPub = await getPublicKeyFromServer(m.sender_id);
        keyCache?.set(m.sender_id, senderPub);
      }
      text = priv && senderPub
        ? await decryptMessage(encryptedData, senderPub, priv)
        : '🔒 Не удалось расшифровать';
    } catch {
      text = '🔒 Ошибка расшифровки';
    }
  }

  return {
    id: m.id,
    chatId: m.chat_id,
    senderId: m.sender_id,
    text,
    createdAt: m.created_at,
    status: (m.status as Message['status']) || 'delivered',
    type: (m.type || 'text') as Message['type'],
    reactions: m.reactions || {},
    replyTo: m.metadata?.replyTo,
  };
}

interface ChatState {
  chats: Chat[];
  messagesByChat: Record<string, Message[]>;
  isRealtimeEnabled: boolean;
  setChats: (chats: Chat[]) => void;
  setMessages: (chatId: string, messages: Message[]) => void;
  addMessage: (chatId: string, message: Message) => void;
  updateMessage: (chatId: string, messageId: string, updates: Partial<Message>) => void;
  deleteMessage: (chatId: string, messageId: string) => void;
  addReaction: (chatId: string, messageId: string, emoji: string, userId: string) => void;
  removeReaction: (chatId: string, messageId: string, emoji: string, userId: string) => void;
  fetchChats: () => Promise<void>;
  fetchMessages: (chatId: string) => Promise<void>;
  loadOlderMessages: (chatId: string) => Promise<boolean>;
  sendMessage: (chatId: string, content: string, replyTo?: string) => Promise<void>;
  sendEncryptedMessage: (chatId: string, content: string) => Promise<void>;
  toggleReaction: (chatId: string, messageId: string, emoji: string) => Promise<void>;
  markChatRead: (chatId: string) => Promise<void>;
  bumpChatPreview: (chatId: string, text: string, senderId: string, createdAt: string, incUnread: boolean) => void;
  markOwnMessagesRead: (chatId: string, myUserId: string, upTo: string) => void;
  subscribeToMessages: () => void;
  unsubscribeFromMessages: () => void;
}

// Keep a reference to the channel so we can unsubscribe
let messageChannel: any = null;

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => ({
      chats: [],
      messagesByChat: {},
      isRealtimeEnabled: false,
      setChats: (chats) => set({ chats }),
      setMessages: (chatId, messages) => 
        set((state) => ({ 
          messagesByChat: { ...state.messagesByChat, [chatId]: messages } 
        })),
      addMessage: (chatId, message) =>
        set((state) => {
          const currentMessages = state.messagesByChat[chatId] || [];
          // Avoid duplicates
          if (currentMessages.some(m => m.id === message.id)) return state;

          // Cap the in-memory window so a long-lived session can't grow the
          // array without bound (older history is refetched via pagination).
          const next = [...currentMessages, message];
          const capped = next.length > 400 ? next.slice(next.length - 400) : next;

          return {
            messagesByChat: {
              ...state.messagesByChat,
              [chatId]: capped,
            },
          };
        }),
      updateMessage: (chatId, messageId, updates) =>
        set((state) => {
          const chatMessages = state.messagesByChat[chatId] || [];
          return {
            messagesByChat: {
              ...state.messagesByChat,
              [chatId]: chatMessages.map(m => m.id === messageId ? { ...m, ...updates } : m)
            }
          };
        }),
      deleteMessage: (chatId, messageId) => set((state) => {
        const chatMessages = state.messagesByChat[chatId] || [];
        return {
          messagesByChat: {
            ...state.messagesByChat,
            [chatId]: chatMessages.filter(m => m.id !== messageId),
          }
        };
      }),
      addReaction: (chatId, messageId, emoji, userId) => set((state) => {
        const chatMessages = state.messagesByChat[chatId] || [];
        const updatedMessages = chatMessages.map(msg => {
          if (msg.id === messageId) {
            const currentReactions = msg.reactions || {};
            const usersForEmoji = currentReactions[emoji] || [];
            if (!usersForEmoji.includes(userId)) {
              return {
                ...msg,
                reactions: {
                  ...currentReactions,
                  [emoji]: [...usersForEmoji, userId],
                }
              };
            }
          }
          return msg;
        });
        return { messagesByChat: { ...state.messagesByChat, [chatId]: updatedMessages } };
      }),
      removeReaction: (chatId, messageId, emoji, userId) => set((state) => {
        const chatMessages = state.messagesByChat[chatId] || [];
        const updatedMessages = chatMessages.map(msg => {
          if (msg.id === messageId) {
            const currentReactions = msg.reactions || {};
            const usersForEmoji = currentReactions[emoji] || [];
            if (usersForEmoji.includes(userId)) {
              const newUsers = usersForEmoji.filter(id => id !== userId);
              const newReactions = { ...currentReactions };
              if (newUsers.length > 0) {
                newReactions[emoji] = newUsers;
              } else {
                delete newReactions[emoji];
              }
              return { ...msg, reactions: newReactions };
            }
          }
          return msg;
        });
        return { messagesByChat: { ...state.messagesByChat, [chatId]: updatedMessages } };
      }),
      fetchChats: async () => {
        try {
          const { data: { user } } = await supabase.auth.getUser();
          if (!user) return;

          // First get chat IDs where current user is a participant
          const { data: myParticipations, error: partError } = await supabase
            .from('chat_participants')
            .select('chat_id')
            .eq('user_id', user.id);

          if (partError || !myParticipations || myParticipations.length === 0) {
            set({ chats: [] });
            return;
          }

          const myChatIds = myParticipations.map((p: any) => p.chat_id);

          const { data, error } = await supabase
            .from('chats')
            .select(`
              *,
              participants:chat_participants(
                profile:profiles(*)
              )
            `)
            .in('id', myChatIds);

          if (error) throw error;

          if (data) {
            // Unread counts for all my chats in a single round-trip.
            const unreadByChat: Record<string, number> = {};
            try {
              const { data: unreads } = await supabase.rpc('get_chat_unreads');
              (unreads || []).forEach((r: any) => {
                unreadByChat[r.chat_id] = Number(r.unread) || 0;
              });
            } catch {
              // RPC may not exist yet (migration not applied) — degrade to 0.
            }

            const formattedChats: Chat[] = data.map((chat: any) => {
              const participants = (chat.participants || [])
                .filter((p: any) => p.profile?.id !== user.id)
                .map((p: any) => ({
                  id: p.profile?.id || '',
                  name: p.profile?.full_name || p.profile?.username || 'Unknown',
                  username: p.profile?.username || '',
                  avatar: p.profile?.avatar_url,
                  isOnline: p.profile?.status === 'online',
                }));

              // For DM chats, show only the other person
              const displayName = chat.type === 'group'
                ? chat.name
                : participants[0]?.name || 'Unknown';

              // Last-message preview from the denormalized columns (populated
              // by the trg_on_message_insert trigger).
              const lastMessage: Message | null = chat.last_message_at
                ? {
                    id: `last-${chat.id}`,
                    chatId: chat.id,
                    senderId: chat.last_message_sender_id || '',
                    text: chat.last_message_text || '',
                    createdAt: chat.last_message_at,
                    status: 'delivered',
                    type: 'text',
                  }
                : null;

              return {
                id: chat.id,
                participants,
                isGroup: chat.type === 'group',
                groupName: chat.name,
                groupAvatar: chat.avatar_url,
                username: participants[0]?.username,
                displayName,
                lastMessage,
                unreadCount: unreadByChat[chat.id] || 0,
                isPinned: false,
                isMuted: false,
                isEncrypted: chat.is_encrypted || false,
                createdAt: chat.created_at,
                updatedAt: chat.last_message_at || chat.updated_at,
              };
            });

            // Deduplicate DM chats - keep only the newest one per participant
            const seen = new Set<string>();
            const deduped = formattedChats.filter(chat => {
              if (chat.isGroup) return true;
              const key = chat.participants.map(p => p.id).sort().join('-');
              if (seen.has(key)) return false;
              seen.add(key);
              return true;
            });

            // Most recently active chats first.
            deduped.sort((a, b) => {
              const ta = a.lastMessage?.createdAt || a.updatedAt || '';
              const tb = b.lastMessage?.createdAt || b.updatedAt || '';
              return tb.localeCompare(ta);
            });

            set({ chats: deduped });
          }
        } catch (error) {
          if (__DEV__) console.warn('[Supabase] Failed to fetch chats:', error);
        }
      },
      fetchMessages: async (chatId) => {
        try {
          const uid = currentUserId();
          if (!uid) return;

          // Load the most recent page (newest-first), then reverse to the
          // ascending order the UI expects. Prevents loading thousands of
          // rows into memory on chat open.
          const { data, error } = await supabase
            .from('messages')
            .select('*')
            .eq('chat_id', chatId)
            .order('created_at', { ascending: false })
            .limit(MESSAGE_PAGE_SIZE);

          if (error) throw error;
          if (!data) return;

          const keyCache = new Map<string, string | null>();
          const myPrivateKey = data.some((m: any) => m.is_encrypted)
            ? await getPrivateKey(uid)
            : null;

          const rows = [...data].reverse(); // ascending (oldest -> newest)
          const formatted = await Promise.all(
            rows.map((m: any) => formatMessageRow(m, uid, keyCache, myPrivateKey)),
          );
          get().setMessages(chatId, formatted);
        } catch (error) {
          if (__DEV__) console.warn(`[Supabase] Failed to fetch messages for ${chatId}:`, error);
        }
      },
      // Prepend an older page of messages (infinite scroll). Returns false
      // when there is nothing more to load.
      loadOlderMessages: async (chatId) => {
        try {
          const uid = currentUserId();
          if (!uid) return false;
          const existing = get().messagesByChat[chatId] || [];
          const oldest = existing.find((m) => !m.id.startsWith('temp-'));
          if (!oldest) return false;

          const { data, error } = await supabase
            .from('messages')
            .select('*')
            .eq('chat_id', chatId)
            .lt('created_at', oldest.createdAt)
            .order('created_at', { ascending: false })
            .limit(MESSAGE_PAGE_SIZE);

          if (error) throw error;
          if (!data || data.length === 0) return false;

          const keyCache = new Map<string, string | null>();
          const myPrivateKey = data.some((m: any) => m.is_encrypted)
            ? await getPrivateKey(uid)
            : null;
          const older = await Promise.all(
            [...data].reverse().map((m: any) => formatMessageRow(m, uid, keyCache, myPrivateKey)),
          );

          const current = get().messagesByChat[chatId] || [];
          const seen = new Set(current.map((m) => m.id));
          const merged = [...older.filter((m) => !seen.has(m.id)), ...current];
          get().setMessages(chatId, merged);
          return data.length === MESSAGE_PAGE_SIZE;
        } catch (error) {
          if (__DEV__) console.warn(`[Supabase] Failed to load older messages for ${chatId}:`, error);
          return false;
        }
      },
      sendMessage: async (chatId, content, replyTo) => {
        const uid = currentUserId();
        if (!uid) return;

        // Sanitize and limit message length
        const sanitized = content.trim().slice(0, 4000);
        if (!sanitized) return;

        const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const tempMessage: Message = {
          id: tempId,
          chatId,
          senderId: uid,
          text: sanitized,
          createdAt: new Date().toISOString(),
          status: 'sent',
          type: 'text',
          replyTo
        };

        // Optimistic UI update
        get().addMessage(chatId, tempMessage);

        try {
          const { data, error } = await supabase
            .from('messages')
            .insert({
              chat_id: chatId,
              sender_id: uid,
              content: sanitized,
              type: 'text',
              metadata: replyTo ? { replyTo } : {},
            })
            .select()
            .single();

          if (error) throw error;

          // Replace temp ID with real database ID
          if (data) {
            get().updateMessage(chatId, tempId, {
              id: data.id,
              status: 'delivered',
            });
          }
          // Update my chat list preview (no unread bump for my own message).
          get().bumpChatPreview(chatId, sanitized, uid, new Date().toISOString(), false);
        } catch (error) {
          // Rollback optimistic message on failure
          get().deleteMessage(chatId, tempId);
          if (__DEV__) console.error('[Supabase] Failed to send message:', error);
          return;
        }

        // Fire-and-forget push notification (never blocks/affects the send)
        supabase.functions
          .invoke('send-notification', {
            body: { chatId, senderId: uid, messageText: sanitized, type: 'message' },
          })
          .catch((notifError) => {
            if (__DEV__) console.warn('[PushNotification] Failed to send notification:', notifError);
          });
      },
      sendEncryptedMessage: async (chatId, content) => {
        const uid = currentUserId();
        if (!uid) return;

        const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const tempMessage: Message = {
          id: tempId,
          chatId,
          senderId: uid,
          text: '🔒 Зашифрованное сообщение',
          createdAt: new Date().toISOString(),
          status: 'sent',
          type: 'text'
        };

        // Optimistic UI update
        get().addMessage(chatId, tempMessage);

        try {
          // Find the other participant
          const chat = get().chats.find(c => c.id === chatId);
          if (!chat) throw new Error('Chat not found');

          const recipient = chat.participants.find(p => p.id !== uid);
          if (!recipient) throw new Error('Recipient not found');

          // Get private key
          const privateKey = await getPrivateKey(uid);
          if (!privateKey) throw new Error('Private key not found');

          // Get recipient's public key
          const recipientPublicKey = await getPublicKeyFromServer(recipient.id);
          if (!recipientPublicKey) throw new Error('Recipient public key not found');

          // Encrypt the message
          const encrypted = await encryptMessage(content, recipientPublicKey, privateKey);

          // Store encrypted data. The plaintext preview is what non-recipients
          // (and the chat-list denormalizer) see; keep it generic.
          const { data, error } = await supabase
            .from('messages')
            .insert({
              chat_id: chatId,
              sender_id: uid,
              content: '🔒 Зашифрованное сообщение',
              type: 'text',
              is_encrypted: true,
              encryption_metadata: JSON.stringify(encrypted),
            })
            .select()
            .single();

          if (error) throw error;

          // Replace temp ID with real database ID
          if (data) {
            get().updateMessage(chatId, tempId, {
              id: data.id,
              status: 'delivered',
            });
          }
        } catch (error) {
          // Rollback optimistic message on failure
          get().deleteMessage(chatId, tempId);
          if (__DEV__) console.error('[Supabase] Failed to send encrypted message:', error);
        }
      },
      // Toggle a reaction via the SECURITY DEFINER RPC so any chat member can
      // react (not just the message sender). Optimistic locally; the realtime
      // UPDATE keeps every client in sync.
      toggleReaction: async (chatId, messageId, emoji) => {
        const uid = currentUserId();
        if (!uid) return;

        const chatMessages = get().messagesByChat[chatId] || [];
        const target = chatMessages.find((m) => m.id === messageId);
        const already = target?.reactions?.[emoji]?.includes(uid);
        if (already) {
          get().removeReaction(chatId, messageId, emoji, uid);
        } else {
          get().addReaction(chatId, messageId, emoji, uid);
        }

        try {
          const { error } = await supabase.rpc('toggle_reaction', {
            _message_id: messageId,
            _emoji: emoji,
          });
          if (error) throw error;
        } catch (error) {
          // Roll back on failure
          if (already) get().addReaction(chatId, messageId, emoji, uid);
          else get().removeReaction(chatId, messageId, emoji, uid);
          if (__DEV__) console.warn('[Supabase] toggleReaction failed:', error);
        }
      },
      // Move the read cursor for unread badges / read receipts, and clear the
      // local unread badge immediately.
      markChatRead: async (chatId) => {
        set((state) => ({
          chats: state.chats.map((c) =>
            c.id === chatId && c.unreadCount ? { ...c, unreadCount: 0 } : c,
          ),
        }));
        try {
          await supabase.rpc('mark_chat_read', { _chat_id: chatId });
        } catch (error) {
          if (__DEV__) console.warn('[Supabase] markChatRead failed:', error);
        }
      },
      // Update a chat's last-message preview, bump it to the top of the list,
      // and optionally increment its unread badge (for live incoming messages).
      bumpChatPreview: (chatId, text, senderId, createdAt, incUnread) =>
        set((state) => {
          const idx = state.chats.findIndex((c) => c.id === chatId);
          if (idx === -1) return state;
          const chat = state.chats[idx];
          const updated: Chat = {
            ...chat,
            lastMessage: {
              id: `last-${chatId}`,
              chatId,
              senderId,
              text,
              createdAt,
              status: 'delivered',
              type: 'text',
            },
            unreadCount: incUnread ? (chat.unreadCount || 0) + 1 : chat.unreadCount,
            updatedAt: createdAt,
          };
          const rest = state.chats.filter((c) => c.id !== chatId);
          return { chats: [updated, ...rest] };
        }),
      // Mark my own messages up to `upTo` as read (double check) — driven by
      // the other participant's advancing read cursor.
      markOwnMessagesRead: (chatId, myUserId, upTo) =>
        set((state) => {
          const msgs = state.messagesByChat[chatId] || [];
          let changed = false;
          const updated = msgs.map((m) => {
            if (m.senderId === myUserId && m.status !== 'read' && m.createdAt <= upTo) {
              changed = true;
              return { ...m, status: 'read' as const };
            }
            return m;
          });
          return changed
            ? { messagesByChat: { ...state.messagesByChat, [chatId]: updated } }
            : state;
        }),
      subscribeToMessages: () => {
        if (get().isRealtimeEnabled) return;
        
        // Note: RLS (messages_select_member) scopes which rows this channel
        // actually delivers, so each client only receives events for chats it
        // belongs to — no manual chat_id filter needed.
        messageChannel = supabase
          .channel('public:messages')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'messages' },
            (payload) => {
              const newMessage = payload.new as any;
              const uid = currentUserId();

              if (payload.eventType === 'INSERT') {
                // Skip own messages (already added optimistically)
                if (uid && newMessage.sender_id === uid) return;

                const formattedMessage: Message = {
                  id: newMessage.id,
                  chatId: newMessage.chat_id,
                  senderId: newMessage.sender_id,
                  text: newMessage.content,
                  createdAt: newMessage.created_at,
                  status: 'delivered',
                  type: (newMessage.type || 'text') as Message['type'],
                  reactions: newMessage.reactions || {},
                  replyTo: newMessage.metadata?.replyTo,
                };

                get().addMessage(newMessage.chat_id, formattedMessage);
                // Keep the chat list live: preview + badge + move to top.
                get().bumpChatPreview(
                  newMessage.chat_id,
                  newMessage.content || '',
                  newMessage.sender_id,
                  newMessage.created_at,
                  true,
                );
              } else if (payload.eventType === 'UPDATE') {
                const chatMessages = get().messagesByChat[newMessage.chat_id] || [];
                const existing = chatMessages.find(m => m.id === newMessage.id);
                if (existing) {
                  // Reactions/edits/status can all arrive as UPDATE events.
                  get().updateMessage(newMessage.chat_id, newMessage.id, {
                    text: newMessage.is_encrypted ? existing.text : newMessage.content,
                    status: (newMessage.status as Message['status']) || 'delivered',
                    reactions: newMessage.reactions || {},
                  });
                }
              } else if (payload.eventType === 'DELETE') {
                const oldMessage = payload.old as any;
                // Find which chat this message belonged to
                for (const [chatId, msgs] of Object.entries(get().messagesByChat)) {
                  if (msgs.some(m => m.id === oldMessage.id)) {
                    get().deleteMessage(chatId, oldMessage.id);
                    break;
                  }
                }
              }
            }
          )
          .subscribe((status) => {
            if (status === 'SUBSCRIBED') {
              if (__DEV__) console.log('[Supabase Realtime] Subscribed to messages');
              set({ isRealtimeEnabled: true });
            }
          });
      },
      unsubscribeFromMessages: () => {
        if (messageChannel) {
          supabase.removeChannel(messageChannel);
          messageChannel = null;
          set({ isRealtimeEnabled: false });
          if (__DEV__) console.log('[Supabase Realtime] Unsubscribed from messages');
        }
      }
    }),
    {
      name: 'chat-storage',
      storage: createJSONStorage(() => AsyncStorage),
      // Only persist the last N messages per chat. Persisting the entire
      // history serialized megabytes to AsyncStorage on every new message
      // (a major lag source); the rest is refetched on open via fetchMessages.
      partialize: (state) => ({
        chats: state.chats,
        messagesByChat: Object.fromEntries(
          Object.entries(state.messagesByChat).map(([cid, msgs]) => [
            cid,
            msgs.slice(-30),
          ]),
        ),
      }),
      merge: (persistedState, currentState) => {
        const persisted = persistedState as Partial<ChatState> | undefined;
        return {
          ...currentState,
          chats: Array.isArray(persisted?.chats) ? persisted.chats : [],
          messagesByChat: persisted?.messagesByChat || {},
          isRealtimeEnabled: false,
        };
      },
    }
  )
);
