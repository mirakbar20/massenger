import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { encryptMessage, decryptMessage, encryptWithKey, decryptWithKey, type EncryptedData } from '@/lib/crypto';
import { getPrivateKey, getPublicKeyFromServer, getSessionKey } from '@/lib/keyStorage';
import type { Chat, Message } from '@/types';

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
  sendMessage: (chatId: string, content: string, replyTo?: string) => Promise<void>;
  sendEncryptedMessage: (chatId: string, content: string) => Promise<void>;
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
          
          return {
            messagesByChat: {
              ...state.messagesByChat,
              [chatId]: [...currentMessages, message],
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

              return {
                id: chat.id,
                participants,
                isGroup: chat.type === 'group',
                groupName: chat.name,
                groupAvatar: chat.avatar_url,
                username: participants[0]?.username,
                displayName,
                lastMessage: null,
                unreadCount: 0,
                isPinned: false,
                isMuted: false,
                isEncrypted: chat.is_encrypted || false,
                createdAt: chat.created_at,
                updatedAt: chat.updated_at,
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

            set({ chats: deduped });
          }
        } catch (error) {
          if (__DEV__) console.warn('[Supabase] Failed to fetch chats:', error);
        }
      },
      fetchMessages: async (chatId) => {
        try {
          const { data: userData } = await supabase.auth.getUser();
          if (!userData.user) return;

          const { data, error } = await supabase
            .from('messages')
            .select('*, sender:user_id(id, username, avatar_url)')
            .eq('chat_id', chatId)
            .order('created_at', { ascending: true });

          if (error) throw error;

          if (data) {
            const formatted: Message[] = await Promise.all(
              data.map(async (m: any) => {
                let text = m.content || m.text || '';

                // Decrypt if encrypted
                if (m.is_encrypted && m.encryption_metadata) {
                  try {
                    const encryptedData: EncryptedData = JSON.parse(m.encryption_metadata);
                    const privateKey = await getPrivateKey(userData.user!.id);
                    const senderPublicKey = await getPublicKeyFromServer(m.user_id);

                    if (privateKey && senderPublicKey) {
                      text = await decryptMessage(encryptedData, senderPublicKey, privateKey);
                    } else {
                      text = '🔒 Не удалось расшифровать';
                    }
                  } catch (e) {
                    text = '🔒 Ошибка расшифровки';
                  }
                }

                return {
                  id: m.id,
                  chatId: m.chat_id,
                  senderId: m.user_id,
                  text,
                  createdAt: m.created_at,
                  status: 'delivered' as const,
                  type: (m.type || 'text') as Message['type'],
                  replyTo: m.metadata?.replyTo
                };
              })
            );
            get().setMessages(chatId, formatted);
          }
        } catch (error) {
          if (__DEV__) console.warn(`[Supabase] Failed to fetch messages for ${chatId}:`, error);
        }
      },
      sendMessage: async (chatId, content, replyTo) => {
        const { data: userData } = await supabase.auth.getUser();
        if (!userData.user) return;

        // Sanitize and limit message length
        const sanitized = content.trim().slice(0, 4000);
        if (!sanitized) return;

        const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const tempMessage: Message = {
          id: tempId,
          chatId,
          senderId: userData.user.id,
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
              sender_id: userData.user.id,
              content: sanitized,
              metadata: replyTo ? { replyTo } : null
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

          // Send push notification to other participants
          try {
            await supabase.functions.invoke('send-notification', {
              body: {
                chatId,
                senderId: userData.user.id,
                messageText: content,
                type: 'message',
              },
            });
          } catch (notifError) {
            // Don't fail the message send if notification fails
            if (__DEV__) console.warn('[PushNotification] Failed to send notification:', notifError);
          }
        } catch (error) {
          // Rollback optimistic message on failure
          get().deleteMessage(chatId, tempId);
          if (__DEV__) console.error('[Supabase] Failed to send message:', error);
        }
      },
      sendEncryptedMessage: async (chatId, content) => {
        const { data: userData } = await supabase.auth.getUser();
        if (!userData.user) return;

        const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const tempMessage: Message = {
          id: tempId,
          chatId,
          senderId: userData.user.id,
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

          const recipient = chat.participants.find(p => p.id !== userData.user!.id);
          if (!recipient) throw new Error('Recipient not found');

          // Get private key
          const privateKey = await getPrivateKey(userData.user.id);
          if (!privateKey) throw new Error('Private key not found');

          // Get recipient's public key
          const recipientPublicKey = await getPublicKeyFromServer(recipient.id);
          if (!recipientPublicKey) throw new Error('Recipient public key not found');

          // Encrypt the message
          const encrypted = await encryptMessage(content, recipientPublicKey, privateKey);

          // Store encrypted data
          const { data, error } = await supabase
            .from('messages')
            .insert({
              chat_id: chatId,
              sender_id: userData.user.id,
              content: JSON.stringify(encrypted),
              is_encrypted: true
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
      subscribeToMessages: () => {
        if (get().isRealtimeEnabled) return;
        
        messageChannel = supabase
          .channel('public:messages')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'messages' },
            async (payload) => {
              const newMessage = payload.new as any;
              const currentUser = (await supabase.auth.getUser()).data.user;
              
              // Skip messages from current user (already added optimistically)
              if (currentUser && newMessage.sender_id === currentUser.id) return;
              
              if (payload.eventType === 'INSERT') {
                const formattedMessage: Message = {
                  id: newMessage.id,
                  chatId: newMessage.chat_id,
                  senderId: newMessage.sender_id,
                  text: newMessage.content,
                  createdAt: newMessage.created_at,
                  status: 'delivered',
                  type: 'text',
                  replyTo: newMessage.metadata?.replyTo
                };
                
                get().addMessage(newMessage.chat_id, formattedMessage);
              } else if (payload.eventType === 'UPDATE') {
                const chatMessages = get().messagesByChat[newMessage.chat_id] || [];
                const existing = chatMessages.find(m => m.id === newMessage.id);
                if (existing) {
                  get().updateMessage(newMessage.chat_id, newMessage.id, {
                    text: newMessage.content,
                    status: 'delivered',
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
      partialize: (state) => ({ chats: state.chats, messagesByChat: state.messagesByChat }),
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
