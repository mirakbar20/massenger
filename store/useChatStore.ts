import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { encryptMessage, decryptMessage, encryptWithKey, decryptWithKey, type EncryptedData } from '@/lib/crypto';
import { getPrivateKey, getPublicKeyFromServer, getSessionKey } from '@/lib/keyStorage';
import { uploadChatMedia } from '@/lib/chatMedia';
import type { Chat, Message } from '@/types';

export interface PendingMutation {
  id: string;
  type: 'send_message' | 'send_encrypted' | 'send_media' | 'send_image' | 'send_gif' | 'edit' | 'delete' | 'reaction_add' | 'reaction_remove';
  chatId: string;
  payload: Record<string, unknown>;
  timestamp: number;
  retries: number;
}

interface ChatState {
  chats: Chat[];
  messagesByChat: Record<string, Message[]>;
  isRealtimeEnabled: boolean;
  pendingMutations: PendingMutation[];
  setChats: (chats: Chat[]) => void;
  setMessages: (chatId: string, messages: Message[]) => void;
  addMessage: (chatId: string, message: Message) => void;
  updateMessage: (chatId: string, messageId: string, updates: Partial<Message>) => void;
  deleteMessage: (chatId: string, messageId: string) => void;
  addReaction: (chatId: string, messageId: string, emoji: string, userId: string) => void;
  removeReaction: (chatId: string, messageId: string, emoji: string, userId: string) => void;
  toggleMute: (chatId: string) => Promise<boolean>;
  fetchChats: () => Promise<void>;
  fetchMessages: (chatId: string) => Promise<void>;
  sendMessage: (chatId: string, content: string, replyTo?: string, tempId?: string, fromQueue?: boolean) => Promise<void>;
  sendMediaMessage: (input: MediaMessageInput, tempId?: string, fromQueue?: boolean) => Promise<MediaSendResult>;
  retryMediaMessage: (chatId: string, messageId: string) => Promise<MediaSendResult>;
  sendEncryptedMessage: (chatId: string, content: string, replyTo?: string, tempId?: string, fromQueue?: boolean) => Promise<void>;
  subscribeToMessages: () => void;
  unsubscribeFromMessages: () => void;
  queueMutation: (mutation: Omit<PendingMutation, 'id' | 'timestamp' | 'retries'>) => void;
  processQueue: () => Promise<void>;
  setOnlineStatus: (online: boolean) => void;
  isOnline: boolean;
  isChatsLoading: boolean;
  chatLoadError: string | null;
  messagesLoadingByChat: Record<string, boolean>;
  messagesErrorByChat: Record<string, string | null>;
  /**
   * Черновики: незавершённый текст по каждому чату. Пользователь может выйти
   * из чата и вернуться — текст должен сохраниться (как в Telegram/WhatsApp).
   */
  drafts: Record<string, string>;
  setDraft: (chatId: string, text: string) => void;
}

// Keep a reference to the channel so we can unsubscribe
let messageChannel: any = null;
let isProcessingQueue = false;

export interface MediaMessageInput {
  chatId: string;
  uri: string;
  fileName: string;
  mimeType?: string;
  type: Extract<Message['type'], 'image' | 'video' | 'sticker' | 'gif' | 'voice' | 'file'>;
  metadata?: Record<string, unknown>;
  text?: string;
}

export interface MediaSendResult {
  status: 'sent' | 'queued' | 'failed';
  error?: string;
  messageId?: string;
}

// Detect encrypted payload by content shape (works even without is_encrypted column)
function looksEncrypted(content: string): boolean {
  try {
    const parsed = JSON.parse(content);
    return !!(
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.ciphertext === 'string' &&
      typeof parsed.iv === 'string' &&
      typeof parsed.salt === 'string'
    );
  } catch {
    return false;
  }
}

function isSchemaCompatibilityError(error: any): boolean {
  const message = String(error?.message || error?.details || error?.hint || error || '');
  return /schema cache|schema is invalid|incompatible|could not find|column .* does not exist|unknown column|PGRST204|PGRST205|42P01|42703|42P10|relationship .* not found|invalid input syntax/i.test(message);
}

function parseMessageRecord(record: any): {
  text: string;
  type: Message['type'];
  metadata?: Record<string, unknown>;
} {
  const rawText = String(record?.content ?? record?.text ?? '');
  const storedType = (record?.type || 'text') as Message['type'];
  const storedMetadata = record?.metadata || undefined;

  // Legacy installations only have messages.text. Preserve attachment
  // semantics there as a small JSON envelope until the schema migration runs.
  if (storedType === 'text' && rawText.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawText);
      if (parsed?.__chatpayMedia === true && typeof parsed.url === 'string') {
        return {
          text: parsed.url,
          type: (parsed.type || 'file') as Message['type'],
          metadata: parsed.metadata || storedMetadata,
        };
      }
    } catch {
      // Plain text and encrypted JSON continue through the normal path.
    }
  }

  return {
    text: rawText,
    type: storedType,
    metadata: storedMetadata,
  };
}

function describeSupabaseError(error: any, fallback: string): string {
  const message = String(error?.message || error?.details || error?.hint || '').trim();
  if (!message) return fallback;
  if (/bucket not found/i.test(message)) {
    return 'В Supabase не создан Storage bucket chat-media. Примените миграцию чата.';
  }
  if (/row-level security|unauthorized|accessdenied|forbidden/i.test(message)) {
    return 'Supabase отклонил операцию по RLS/правам. Проверьте авторизацию и политики проекта.';
  }
  if (isSchemaCompatibilityError(error)) {
    return 'Схема Supabase не обновлена: нужны колонки messages.sender_id/content/type/metadata. Примените миграцию чата.';
  }
  return message.length > 220 ? `${message.slice(0, 217)}...` : message;
}

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => ({
      chats: [],
      messagesByChat: {},
      isRealtimeEnabled: false,
      pendingMutations: [],
      isOnline: true,
      isChatsLoading: false,
      chatLoadError: null,
      messagesLoadingByChat: {},
      messagesErrorByChat: {},
      drafts: {},
      setDraft: (chatId, text) =>
        set((state) => {
          const next = text.trim() ? text : '';
          if ((state.drafts[chatId] ?? '') === next) return state;
          const drafts = { ...state.drafts };
          if (next) {
            drafts[chatId] = next;
          } else {
            delete drafts[chatId];
          }
          return { drafts };
        }),
      setChats: (chats) => set({ chats }),
      setMessages: (chatId, messages) => 
        set((state) => ({ 
          messagesByChat: { ...state.messagesByChat, [chatId]: messages },
          messagesLoadingByChat: { ...state.messagesLoadingByChat, [chatId]: false },
          messagesErrorByChat: { ...state.messagesErrorByChat, [chatId]: null },
        })),
      addMessage: (chatId, message) =>
        set((state) => {
          const currentMessages = state.messagesByChat[chatId] || [];
          // Avoid duplicates
          if (currentMessages.some(m => m.id === message.id)) return state;

          const currentChat = state.chats.find(chat => chat.id === chatId);
          const shouldUpdatePreview = !currentChat?.lastMessage ||
            new Date(message.createdAt).getTime() >= new Date(currentChat.lastMessage.createdAt).getTime();
          
          return {
            messagesByChat: {
              ...state.messagesByChat,
              [chatId]: [...currentMessages, message],
            },
            chats: shouldUpdatePreview
              ? state.chats.map(chat => chat.id === chatId
                ? { ...chat, lastMessage: message, updatedAt: message.createdAt }
                : chat)
              : state.chats,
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
      addReaction: (chatId, messageId, emoji, userId) => {
        set((state) => {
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
        });
        // Persist to DB (best-effort)
        supabase.from('messages').select('reactions').eq('id', messageId).single()
          .then(({ data }) => {
            if (!data) return;
            const current = (data.reactions || {}) as Record<string, string[]>;
            const users = current[emoji] || [];
            if (!users.includes(userId)) {
              current[emoji] = [...users, userId];
              supabase.from('messages').update({ reactions: current }).eq('id', messageId).then();
            }
          });
      },
      removeReaction: (chatId, messageId, emoji, userId) => {
        set((state) => {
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
        });
        // Persist to DB (best-effort)
        supabase.from('messages').select('reactions').eq('id', messageId).single()
          .then(({ data }) => {
            if (!data) return;
            const current = JSON.parse(JSON.stringify(data.reactions || {})) as Record<string, string[]>;
            const users = (current[emoji] || []).filter((id: string) => id !== userId);
            if (users.length > 0) {
              current[emoji] = users;
            } else {
              delete current[emoji];
            }
            supabase.from('messages').update({ reactions: current }).eq('id', messageId).then();
          });
      },
      toggleMute: async (chatId) => {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return false;

        const current = get().chats.find((chat) => chat.id === chatId);
        if (!current) return false;
        const nextMuted = !current.isMuted;

        set((state) => ({
          chats: state.chats.map((chat) => chat.id === chatId
            ? { ...chat, isMuted: nextMuted }
            : chat),
        }));

        const { error } = await supabase
          .from('chat_participants')
          .update({ is_muted: nextMuted })
          .eq('chat_id', chatId)
          .eq('user_id', user.id);

        if (error) {
          set((state) => ({
            chats: state.chats.map((chat) => chat.id === chatId
              ? { ...chat, isMuted: !nextMuted }
              : chat),
          }));
          if (__DEV__) console.warn('[ChatStore] Failed to update mute preference:', error.message);
          return false;
        }
        return true;
      },
      fetchChats: async () => {
        set({ isChatsLoading: true, chatLoadError: null });
        try {
          const { data: { user } } = await supabase.auth.getUser();
          if (!user) {
            set({ isChatsLoading: false });
            return;
          }

          // First get chat IDs where current user is a participant
          const { data: myParticipations, error: partError } = await supabase
            .from('chat_participants')
            .select('chat_id')
            .eq('user_id', user.id);

          // A failed request is an error, not an empty inbox: without this the
          // screen shows "Пока нет чатов" and gives the user no way to retry.
          if (partError) {
            set({
              chats: [],
              isChatsLoading: false,
              chatLoadError: describeSupabaseError(partError, 'Не удалось загрузить список чатов.'),
            });
            return;
          }

          if (!myParticipations || myParticipations.length === 0) {
            set({ chats: [], isChatsLoading: false, chatLoadError: null });
            return;
          }

          const myChatIds = myParticipations.map((p: any) => p.chat_id);

          let chatResult = await supabase
            .from('chats')
            .select(`
              *,
              participants:chat_participants(
                role,
                is_muted,
                profile:profiles(*)
              )
            `)
            .in('id', myChatIds);

          // Keep chat loading compatible with deployments that have not yet
          // applied the personal mute-preferences migration.
          if (chatResult.error?.message?.includes('is_muted')) {
            chatResult = await supabase
              .from('chats')
              .select(`
                *,
                participants:chat_participants(
                  profile:profiles(*)
                )
              `)
              .in('id', myChatIds);
          }

          const { data, error } = chatResult;

          if (error) throw error;

          if (data) {
            const { data: latestMessages, error: latestMessagesError } = await supabase
              .from('messages')
              .select('id, chat_id, sender_id, content, type, status, created_at, metadata, is_locked, unlock_at')
              .in('chat_id', myChatIds)
              .order('created_at', { ascending: false })
              .limit(Math.max(100, myChatIds.length * 20));

            if (latestMessagesError) {
              if (__DEV__) console.warn('[Supabase] Failed to fetch chat previews:', latestMessagesError);
            }

            const latestByChat = new Map<string, Message>();
            (latestMessages || []).forEach((message: any) => {
              if (latestByChat.has(message.chat_id)) return;
              const parsedMessage = parseMessageRecord(message);
              latestByChat.set(message.chat_id, {
                id: message.id,
                chatId: message.chat_id,
                senderId: message.sender_id || message.user_id,
                text: looksEncrypted(message.content || '') ? '🔒 Зашифрованное сообщение' : parsedMessage.text,
                type: parsedMessage.type,
                status: (message.status || 'sent') as Message['status'],
                createdAt: message.created_at,
                replyTo: parsedMessage.metadata?.replyTo as string | undefined,
                metadata: parsedMessage.metadata,
                isLocked: message.is_locked || undefined,
                unlockAt: message.unlock_at || undefined,
              });
            });

            const previousChats = new Map(get().chats.map(existingChat => [existingChat.id, existingChat]));
            const formattedChats: Chat[] = data.map((chat: any) => {
              const myParticipant = (chat.participants || []).find((p: any) => p.profile?.id === user.id);
              const participants = (chat.participants || [])
                .filter((p: any) => chat.type === 'group' || p.profile?.id !== user.id)
                .map((p: any) => ({
                  id: p.profile?.id || '',
                  name: p.profile?.full_name || p.profile?.username || 'Unknown',
                  username: p.profile?.username || '',
                  avatar: p.profile?.avatar_url,
                  isOnline: p.profile?.status === 'online',
                  role: p.role,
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
                groupDescription: chat.description || undefined,
                onlyAdminsCanSend: chat.settings?.onlyAdminsCanSend === true,
                username: chat.type === 'group' ? chat.username : participants[0]?.username,
                displayName,
                lastMessage: latestByChat.get(chat.id) || null,
                unreadCount: previousChats.get(chat.id)?.unreadCount || 0,
                isPinned: previousChats.get(chat.id)?.isPinned || false,
                isMuted: myParticipant?.is_muted === true || previousChats.get(chat.id)?.isMuted || false,
                isEncrypted: chat.is_encrypted || false,
                wallpaper: previousChats.get(chat.id)?.wallpaper,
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

            set({ chats: deduped, isChatsLoading: false, chatLoadError: null });
          }
        } catch (error) {
          if (__DEV__) console.warn('[Supabase] Failed to fetch chats:', error);
          set({
            isChatsLoading: false,
            chatLoadError: describeSupabaseError(error, 'Не удалось загрузить список чатов.'),
          });
        }
      },
      fetchMessages: async (chatId) => {
        set((state) => ({
          messagesLoadingByChat: { ...state.messagesLoadingByChat, [chatId]: true },
          messagesErrorByChat: { ...state.messagesErrorByChat, [chatId]: null },
        }));
        try {
          const { data: userData } = await supabase.auth.getUser();
          if (!userData.user) {
            set((state) => ({
              messagesLoadingByChat: { ...state.messagesLoadingByChat, [chatId]: false },
            }));
            return;
          }

          let { data, error } = await supabase
            .from('messages')
            .select('*, sender:profiles!sender_id(id, username, avatar_url)')
            .eq('chat_id', chatId)
            .order('created_at', { ascending: true });

          // Older projects may not have the sender relationship in the
          // PostgREST schema cache. The message itself is still usable.
          if (error && isSchemaCompatibilityError(error)) {
            ({ data, error } = await supabase
              .from('messages')
              .select('*')
              .eq('chat_id', chatId)
              .order('created_at', { ascending: true }));
          }

          if (error) throw error;

          if (data) {
            const formatted: Message[] = await Promise.all(
              data.map(async (m: any) => {
                const parsedMessage = parseMessageRecord(m);
                let text = parsedMessage.text;

                // Decrypt if encrypted (flag column may be absent — fall back to content shape)
                if (m.is_encrypted || looksEncrypted(m.content || '')) {
                  try {
                    const encryptedData: EncryptedData = JSON.parse(m.content);
                    const privateKey = await getPrivateKey(userData.user!.id);
                    const senderPublicKey = await getPublicKeyFromServer(m.sender_id);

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
                  senderId: m.sender_id || m.user_id,
                  text,
                  createdAt: m.created_at,
                  status: 'delivered' as const,
                  type: parsedMessage.type,
                  replyTo: parsedMessage.metadata?.replyTo as string | undefined,
                  reactions: m.reactions || undefined,
                  metadata: parsedMessage.metadata,
                  isLocked: m.is_locked || undefined,
                  unlockAt: m.unlock_at || undefined,
                };
              })
            );
            get().setMessages(chatId, formatted);
          } else {
            set((state) => ({
              messagesLoadingByChat: { ...state.messagesLoadingByChat, [chatId]: false },
            }));
          }
        } catch (error) {
          if (__DEV__) console.warn(`[Supabase] Failed to fetch messages for ${chatId}:`, error);
          set((state) => ({
            messagesLoadingByChat: { ...state.messagesLoadingByChat, [chatId]: false },
            messagesErrorByChat: {
              ...state.messagesErrorByChat,
              [chatId]: describeSupabaseError(error, 'Не удалось загрузить сообщения.'),
            },
          }));
        }
      },
      sendMessage: async (chatId, content, replyTo, existingTempId, fromQueue = false) => {
        const { data: userData } = await supabase.auth.getUser();
        if (!userData.user) return;

        // Sanitize and limit message length
        const sanitized = content.trim().slice(0, 4000);
        if (!sanitized) return;

        const tempId = existingTempId || `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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

        // Optimistic UI update. Queue retries reuse the original temp message.
        if (!get().messagesByChat[chatId]?.some(message => message.id === tempId)) {
          get().addMessage(chatId, tempMessage);
        }

        try {
          const insertBody = {
            chat_id: chatId,
            sender_id: userData.user.id,
            client_message_id: tempId,
            content: sanitized,
            metadata: replyTo ? { replyTo } : null,
          };
          let { data, error } = await supabase
            .from('messages')
            .upsert(insertBody, { onConflict: 'sender_id,client_message_id' })
            .select()
            .single();

          // Keep a short compatibility path for deployments that have not
          // applied the idempotency migration yet. Once production is on the
          // canonical schema this branch becomes unused and can be removed.
          if (error && isSchemaCompatibilityError(error)) {
            const legacyBody = { ...insertBody };
            delete (legacyBody as Record<string, unknown>).client_message_id;
            ({ data, error } = await supabase
              .from('messages')
              .insert(legacyBody)
              .select()
              .single());

            // Very old deployments use user_id/text instead of sender_id/content.
            if (error && isSchemaCompatibilityError(error)) {
              ({ data, error } = await supabase
                .from('messages')
                .insert({
                  chat_id: chatId,
                  user_id: userData.user.id,
                  text: sanitized,
                })
                .select()
                .single());
            }
          }

        if (error) {
          // If offline, queue mutation
          if (error.message?.includes('Failed to fetch') || error.message?.includes('Network request failed') || !get().isOnline) {
            if (fromQueue) throw error;
            get().queueMutation({
              type: 'send_message',
              chatId,
              payload: { tempId, content: sanitized, replyTo },
            });
            return;
          }
          throw error;
        }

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
} catch (error: any) {
          const isNetworkError =
            !get().isOnline ||
            (typeof error?.message === 'string' &&
              (error.message.includes('Failed to fetch') ||
                error.message.includes('Network request failed') ||
                error.message.includes('timeout')));

          if (isNetworkError) {
            // Offline — queue the mutation; sender keeps their plaintext message
            if (fromQueue) throw error;
            get().queueMutation({
              type: 'send_message',
              chatId,
              payload: { tempId, content: sanitized, replyTo },
            });
            return;
          }

          // Rollback optimistic message on failure
          get().deleteMessage(chatId, tempId);
          if (__DEV__) console.error('[Supabase] Failed to send message:', error);
          if (fromQueue) throw error;
        }
      },
      sendMediaMessage: async (input, existingTempId, fromQueue = false): Promise<MediaSendResult> => {
        const { data: userData } = await supabase.auth.getUser();
        if (!userData.user) return { status: 'failed', error: 'Not authenticated' };

        const tempId = existingTempId || `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const metadata = input.metadata || {};
        const localMetadata = existingTempId
          ? metadata
          : {
              ...metadata,
              __retryInput: {
                ...input,
                metadata,
              },
            };
        const tempMessage: Message = {
          id: tempId,
          chatId: input.chatId,
          senderId: userData.user.id,
          text: input.text || input.uri,
          createdAt: new Date().toISOString(),
          status: 'pending',
          type: input.type,
          metadata: localMetadata,
        };

        if (!get().messagesByChat[input.chatId]?.some(message => message.id === tempId)) {
          get().addMessage(input.chatId, tempMessage);
        }

        const isNetworkError = (error: unknown) => {
          const message = error instanceof Error ? error.message : String(error || '');
          return !get().isOnline || /Failed to fetch|Network request failed|timeout|Network Error/i.test(message);
        };

        try {
          // Giphy already gives us a CDN URL. Uploading it again through
          // Supabase makes GIF sending depend on Storage and also breaks on
          // devices where the CDN response is not readable as a local file.
          const isRemoteGif = input.type === 'gif' && /^https?:\/\//i.test(input.uri);
          const upload = isRemoteGif
            ? { success: true, url: input.uri }
            : await uploadChatMedia(input.uri, input.fileName, input.mimeType);
          if (!upload.success || !upload.url) {
            throw new Error(upload.error || 'Не удалось загрузить вложение.');
          }

          const insertBody: Record<string, unknown> = {
            chat_id: input.chatId,
            sender_id: userData.user.id,
            client_message_id: tempId,
            content: upload.url,
            type: input.type,
            metadata,
          };

          let { data, error } = await supabase
            .from('messages')
            .upsert(insertBody, { onConflict: 'sender_id,client_message_id' })
            .select()
            .single();

          if (error && isSchemaCompatibilityError(error)) {
            delete insertBody.client_message_id;
            ({ data, error } = await supabase
              .from('messages')
              .insert(insertBody)
              .select()
              .single());

            // If only the rich attachment columns are missing, preserve the
            // URL in the canonical content column and let the renderer fall
            // back to a plain attachment message after migration.
            if (error && isSchemaCompatibilityError(error)) {
              const reducedBody: Record<string, unknown> = {
                chat_id: input.chatId,
                sender_id: userData.user.id,
                content: upload.url,
              };
              ({ data, error } = await supabase
                .from('messages')
                .insert(reducedBody)
                .select()
                .single());
            }

            // Last compatibility path for the original user_id/text schema.
            if (error && isSchemaCompatibilityError(error)) {
              const legacyMediaPayload = JSON.stringify({
                __chatpayMedia: true,
                url: upload.url,
                type: input.type,
                metadata,
              });
              ({ data, error } = await supabase
                .from('messages')
                .insert({
                  chat_id: input.chatId,
                  user_id: userData.user.id,
                  text: legacyMediaPayload,
                })
                .select()
                .single());
            }
          }
          if (error) throw error;

          if (data) {
            get().updateMessage(input.chatId, tempId, {
              id: data.id,
              text: upload.url,
              status: 'delivered',
              metadata,
            });
            return { status: 'sent', messageId: data.id };
          }

          throw new Error('Сервер не вернул отправленное сообщение.');
        } catch (error) {
          if (isNetworkError(error)) {
            if (fromQueue) throw error;
            get().queueMutation({
              type: 'send_media',
              chatId: input.chatId,
              payload: { tempId, input },
            });
            get().updateMessage(input.chatId, tempId, { status: 'pending' });
            return { status: 'queued', error: error instanceof Error ? error.message : String(error) };
          }

          get().updateMessage(input.chatId, tempId, {
            status: 'failed',
            metadata: {
              ...metadata,
              __retryInput: {
                ...input,
                metadata,
              },
              sendError: describeSupabaseError(error, 'Не удалось отправить вложение.'),
            },
          });
          if (fromQueue) throw error;
          return {
            status: 'failed',
            error: describeSupabaseError(error, 'Не удалось отправить вложение.'),
          };
        }
      },
      retryMediaMessage: async (chatId, messageId): Promise<MediaSendResult> => {
        const message = get().messagesByChat[chatId]?.find((item) => item.id === messageId);
        const retryInput = message?.metadata?.__retryInput;
        if (!retryInput || typeof retryInput !== 'object') {
          return { status: 'failed', error: 'Для этого вложения больше нет локального файла.' };
        }
        return get().sendMediaMessage(retryInput as MediaMessageInput, messageId);
      },
      sendEncryptedMessage: async (chatId, content, replyTo, existingTempId, fromQueue = false) => {
        const { data: userData } = await supabase.auth.getUser();
        if (!userData.user) return;

        const tempId = existingTempId || `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const tempMessage: Message = {
          id: tempId,
          chatId,
          senderId: userData.user.id,
          text: content,
          createdAt: new Date().toISOString(),
          status: 'sent',
          type: 'text',
          replyTo
        };

        // Optimistic UI update — sender sees their own plaintext immediately.
        // Queue retries reuse the original temp message to prevent duplicates.
        if (!get().messagesByChat[chatId]?.some(message => message.id === tempId)) {
          get().addMessage(chatId, tempMessage);
        }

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

          // Store encrypted data (is_encrypted column may not exist yet — retry without it)
          const insertBody: Record<string, unknown> = {
            chat_id: chatId,
            sender_id: userData.user.id,
            client_message_id: tempId,
            content: JSON.stringify(encrypted),
            is_encrypted: true,
            metadata: replyTo ? { replyTo } : null,
          };

          let { data, error } = await supabase
            .from('messages')
            .upsert(insertBody, { onConflict: 'sender_id,client_message_id' })
            .select()
            .single();

          if (error && /is_encrypted|client_message_id|PGRST204|42P10/i.test(error.message || '')) {
            delete insertBody.is_encrypted;
            delete insertBody.client_message_id;
            ({ data, error } = await supabase
              .from('messages')
              .insert(insertBody)
              .select()
              .single());
          }

          if (error) throw error;

          // Replace temp ID with real database ID (keep plaintext visible to sender)
          if (data) {
            get().updateMessage(chatId, tempId, {
              id: data.id,
              status: 'delivered',
            });
          }
        } catch (error) {
          const isNetworkError =
            !get().isOnline ||
            (typeof (error as any)?.message === 'string' &&
              ((error as any).message.includes('Failed to fetch') ||
                (error as any).message.includes('Network request failed') ||
                (error as any).message.includes('timeout')));

          if (isNetworkError) {
            if (fromQueue) throw error;
            get().queueMutation({
              type: 'send_encrypted',
              chatId,
              payload: { tempId, content, replyTo },
            });
            return;
          }

          // Rollback optimistic message on a permanent failure
          get().deleteMessage(chatId, tempId);
          if (__DEV__) console.error('[Supabase] Failed to send encrypted message:', error);
          if (fromQueue) throw error;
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
              const senderId = newMessage.sender_id || newMessage.user_id;
              
              // Skip messages from current user (already added optimistically)
              if (!currentUser || senderId === currentUser.id) return;
              
              if (payload.eventType === 'INSERT') {
                const parsedMessage = parseMessageRecord(newMessage);
                let text = parsedMessage.text;
                // Decrypt if encrypted (flag column may be absent — fall back to content shape)
                if (newMessage.is_encrypted || looksEncrypted(newMessage.content || newMessage.text || '')) {
                  try {
                    const encryptedData: EncryptedData = JSON.parse(newMessage.content || newMessage.text);
                    const privateKey = await getPrivateKey(currentUser.id);
                    const senderPublicKey = await getPublicKeyFromServer(senderId);
                    if (privateKey && senderPublicKey) {
                      text = await decryptMessage(encryptedData, senderPublicKey, privateKey);
                    } else {
                      text = '🔒 Не удалось расшифровать';
                    }
                  } catch {
                    text = '🔒 Ошибка расшифровки';
                  }
                }

                const formattedMessage: Message = {
                  id: newMessage.id,
                  chatId: newMessage.chat_id,
                  senderId,
                  text,
                  createdAt: newMessage.created_at,
                  status: 'delivered',
                  type: parsedMessage.type,
                  replyTo: parsedMessage.metadata?.replyTo as string | undefined,
                  reactions: newMessage.reactions || undefined,
                  metadata: parsedMessage.metadata,
                  isLocked: newMessage.is_locked || undefined,
                  unlockAt: newMessage.unlock_at || undefined,
                };
                
                get().addMessage(newMessage.chat_id, formattedMessage);
              } else if (payload.eventType === 'UPDATE') {
                const chatMessages = get().messagesByChat[newMessage.chat_id] || [];
                const existing = chatMessages.find(m => m.id === newMessage.id);
                if (existing) {
                  get().updateMessage(newMessage.chat_id, newMessage.id, {
                    text: newMessage.content !== undefined || newMessage.text !== undefined
                      ? parseMessageRecord(newMessage).text
                      : existing.text,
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
      },
      // Offline queue
      setOnlineStatus: (online: boolean) => {
        const wasOffline = !get().isOnline;
        set({ isOnline: online });
        if (wasOffline && online) {
          // Came back online - process queue
          get().processQueue();
        }
      },
      queueMutation: (mutation) => {
        const id = `mut-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const newMutation: PendingMutation = {
          ...mutation,
          id,
          timestamp: Date.now(),
          retries: 0,
        };
        set((state) => ({
          pendingMutations: [...state.pendingMutations, newMutation],
        }));
        // Update optimistic message status to pending
        if (mutation.type === 'send_message' || mutation.type === 'send_encrypted' || mutation.type === 'send_media' || mutation.type === 'send_image' || mutation.type === 'send_gif') {
          get().updateMessage(mutation.chatId, mutation.payload.tempId as string, { status: 'pending' });
        }
      },
      processQueue: async () => {
        const { pendingMutations, isOnline } = get();
        if (!isOnline || pendingMutations.length === 0 || isProcessingQueue) return;

        isProcessingQueue = true;

        try {
          const mutations = [...pendingMutations].sort((a, b) => a.timestamp - b.timestamp);

          for (const mutation of mutations) {
          if (mutation.retries > 5) {
            // Max retries exceeded - mark as failed
            if (mutation.type === 'send_message' || mutation.type === 'send_encrypted' || mutation.type === 'send_media' || mutation.type === 'send_image' || mutation.type === 'send_gif') {
              get().updateMessage(mutation.chatId, mutation.payload.tempId as string, {
                status: 'failed',
                metadata: {
                  ...(get().messagesByChat[mutation.chatId]?.find((message) => message.id === mutation.payload.tempId)?.metadata || {}),
                  sendError: 'Не удалось отправить после нескольких попыток.',
                },
              });
            }
            set((state) => ({
              pendingMutations: state.pendingMutations.filter(m => m.id !== mutation.id),
            }));
            continue;
          }

          try {
            let success = false;

            switch (mutation.type) {
              case 'send_message':
                await get().sendMessage(
                  mutation.chatId,
                  mutation.payload.content as string,
                  mutation.payload.replyTo as string | undefined,
                  mutation.payload.tempId as string,
                  true,
                );
                success = true;
                break;
              case 'send_encrypted':
                await get().sendEncryptedMessage(
                  mutation.chatId,
                  mutation.payload.content as string,
                  mutation.payload.replyTo as string | undefined,
                  mutation.payload.tempId as string,
                  true,
                );
                success = true;
                break;
              case 'send_media':
                await get().sendMediaMessage(
                  mutation.payload.input as MediaMessageInput,
                  mutation.payload.tempId as string,
                  true,
                );
                success = true;
                break;
              case 'send_image':
                // Image sending handled differently - would need the upload URL
                // For now, skip if offline
                break;
              case 'reaction_add':
                // Reaction already optimistic
                success = true;
                break;
              case 'reaction_remove':
                success = true;
                break;
            }

            if (success) {
              set((state) => ({
                pendingMutations: state.pendingMutations.filter(m => m.id !== mutation.id),
              }));
            }
          } catch (error) {
            // Increment retry count
            set((state) => ({
              pendingMutations: state.pendingMutations.map(m =>
                m.id === mutation.id ? { ...m, retries: m.retries + 1 } : m
              ),
            }));
          }
          }
        } finally {
          isProcessingQueue = false;
        }
      },
    }),
    {
      name: 'chat-storage',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        chats: state.chats,
        messagesByChat: state.messagesByChat,
        pendingMutations: state.pendingMutations,
        isOnline: state.isOnline,
        drafts: state.drafts,
      }),
      merge: (persistedState, currentState) => {
        const persisted = persistedState as Partial<ChatState> | undefined;
        return {
          ...currentState,
          chats: Array.isArray(persisted?.chats) ? persisted.chats : [],
          messagesByChat: persisted?.messagesByChat || {},
          pendingMutations: persisted?.pendingMutations || [],
          isOnline: persisted?.isOnline ?? true,
          drafts: persisted?.drafts || {},
          isRealtimeEnabled: false,
        };
      },
    }
  )
);
