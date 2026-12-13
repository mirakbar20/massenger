import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { encryptMessage, decryptMessage, encryptWithKey, decryptWithKey, generateGroupKey, encryptGroupKeyForUser, decryptGroupKeyForUser, type EncryptedData } from '@/lib/crypto';
import { getPrivateKey, getPublicKeyFromServer, getSessionKey, saveSessionKey, saveSessionKeyToServer, getEncryptedSessionKey, addSessionKey, getSessionKeyHistory, saveSessionKeyMeta, getSessionKeyMeta } from '@/lib/keyStorage';
import { uploadChatMedia } from '@/lib/chatMedia';
import { isChatMediaUrl, registerChatMedia } from '@/lib/chatMediaUrl';
import {
  compareMessages,
  describeSupabaseError,
  isSchemaCompatibilityError,
  looksEncrypted,
  parseMessageRecord,
} from '@/lib/messageUtils';
import { canShowOnline, fetchPresence, getPresenceEntry } from '@/lib/presence';
import type { Chat, Message } from '@/types';

export interface PendingMutation {
  id: string;
  type: 'send_message' | 'send_encrypted' | 'send_media' | 'send_image' | 'send_gif' | 'send_chrono' | 'edit' | 'delete' | 'reaction_add' | 'reaction_remove';
  chatId: string;
  payload: Record<string, unknown>;
  timestamp: number;
  retries: number;
  /** Время (ms epoch), раньше которого повторять мутацию не нужно (backoff). */
  nextAttemptAt?: number;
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
  /** Локальное (оптимистичное) применение реакции без обращения к серверу. */
  applyReactionLocally: (chatId: string, messageId: string, emoji: string, userId: string, add: boolean) => void;
  /** Атомарная синхронизация реакции через RPC set_reaction. */
  syncReaction: (chatId: string, messageId: string, emoji: string, add: boolean) => Promise<boolean>;
  toggleMute: (chatId: string) => Promise<boolean>;
  /** Явная установка mute (в отличие от toggle не зависит от гонки двух тапов). */
  setChatMuted: (chatId: string, muted: boolean) => Promise<boolean>;
  /** Персональный закреп чата (chat_participants.is_pinned). */
  setChatPinned: (chatId: string, pinned: boolean) => Promise<boolean>;
  /** Персональный архив чата (chat_participants.is_archived). */
  setChatArchived: (chatId: string, archived: boolean) => Promise<boolean>;
  fetchChats: () => Promise<void>;
  /** Догружает один чат по id (deep link/уведомление), если его нет в списке. */
  ensureChat: (chatId: string) => Promise<boolean>;
  /** Обновляет online/lastSeen участников без перезагрузки списка чатов. */
  refreshPresence: () => Promise<void>;
  fetchMessages: (chatId: string) => Promise<void>;
  /** Подгрузка контекста вокруг найденного сообщения. */
  fetchMessageContext: (chatId: string, messageId: string) => Promise<Message[]>;
  /** Подгрузка более старых сообщений (пагинация вверх). */
  loadOlderMessages: (chatId: string) => Promise<void>;
  hasMoreByChat: Record<string, boolean>;
  olderLoadingByChat: Record<string, boolean>;
  /** Отметка прочтения: last_read_at на сервере + локальный счётчик. */
  markChatRead: (chatId: string) => Promise<void>;
  /** Проставляет read моим сообщениям до чужого read-cursor (read receipts). */
  markOwnMessagesRead: (chatId: string, myUserId: string, upTo: string) => void;
  /** Открытый на экране чат — чтобы не накручивать бейдж непрочитанных. */
  activeChatId: string | null;
  setActiveChat: (chatId: string | null) => void;
  sendMessage: (chatId: string, content: string, replyTo?: string, tempId?: string, fromQueue?: boolean, extraMetadata?: Record<string, unknown>, messageType?: Message['type']) => Promise<SendResult>;
  sendMediaMessage: (input: MediaMessageInput, tempId?: string, fromQueue?: boolean) => Promise<MediaSendResult>;
  /** Пересылка любого сообщения через общую optimistic/offline-очередь. */
  forwardMessage: (targetChatId: string, source: Message) => Promise<SendResult>;
  /** Отложенная «капсула времени»: та же очередь и идемпотентность, что у текста. */
  sendChronoMessage: (chatId: string, content: string, unlockAt: string, tempId?: string, fromQueue?: boolean) => Promise<SendResult>;
  retryMediaMessage: (chatId: string, messageId: string) => Promise<MediaSendResult>;
  /** Повтор отправки любого провалившегося сообщения (текст/шифрованное/медиа). */
  retryMessage: (chatId: string, messageId: string) => Promise<MediaSendResult>;
  editMessage: (chatId: string, messageId: string, text: string, opts?: { fromQueue?: boolean }) => Promise<{ ok: boolean; error?: string }>;
  deleteMessageForEveryone: (chatId: string, messageId: string, opts?: { fromQueue?: boolean }) => Promise<{ ok: boolean; error?: string }>;
  /** Серверный закреп сообщения в чате (chats.pinned_message_id). */
  pinMessage: (chatId: string, messageId: string | null) => Promise<{ ok: boolean; error?: string }>;
  sendEncryptedMessage: (chatId: string, content: string, replyTo?: string, tempId?: string, fromQueue?: boolean) => Promise<SendResult>;
  /** Перевыпуск группового ключа после смены состава. */
  rotateGroupKey: (chatId: string) => Promise<boolean>;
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
   * из чата и вернуться — текст должен сохраниться (как в other messenger apps).
   */
  drafts: Record<string, string>;
  setDraft: (chatId: string, text: string) => void;
}

export interface SendResult {
  status: 'sent' | 'queued' | 'failed';
  error?: string;
  messageId?: string;
}

// Keep a reference to the channel so we can unsubscribe
let messageChannel: any = null;
let isProcessingQueue = false;
let queueRetryTimer: ReturnType<typeof setTimeout> | null = null;
let realtimeReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let realtimeReconnectAttempts = 0;
/** Явная отписка: callback CLOSED не должен запускать переподключение. */
let isUnsubscribing = false;
let hasBeenSubscribedOnce = false;
/** Пока канал был разорван, могли потеряться события — нужен catch-up. */
let missedEventsWhileDisconnected = false;
/** Последний запрос реакции на сообщение — защита от гонки ответов RPC. */
const reactionRequestVersions = new Map<string, number>();

/**
 * Сколько раз повторяем одну мутацию очереди, прежде чем пометить сообщение
 * «Не отправлено». Дальше — только ручной повтор из пузыря сообщения.
 */
const MAX_QUEUE_ATTEMPTS = 5;
/** База экспоненциальной задержки между попытками: 5s, 10s, 20s, 40s, 80s (кап — 5 мин). */
const QUEUE_BASE_DELAY_MS = 5_000;
const QUEUE_MAX_DELAY_MS = 5 * 60_000;
const MESSAGE_PAGE_SIZE = 50;
/** Сколько последних сообщений на чат держим в AsyncStorage. */
const MAX_PERSISTED_MESSAGES_PER_CHAT = 120;
/** Limit parallel decrypt/format work so a page does not monopolize JS/CPU. */
const MESSAGE_FORMAT_CONCURRENCY = 4;
const DECRYPTED_TEXT_CACHE_MAX = 500;
const decryptedTextCache = new Map<string, string>();

function messageDecryptionCacheKey(record: any, currentUserId: string): string {
  const revision = record.updated_at || record.edited_at || record.created_at || '';
  const contentLength = (record.content || record.text || '').length;
  return `${currentUserId}:${record.id}:${revision}:${contentLength}`;
}

function rememberDecryptedText(key: string, text: string): void {
  decryptedTextCache.set(key, text);
  if (decryptedTextCache.size > DECRYPTED_TEXT_CACHE_MAX) {
    const oldest = decryptedTextCache.keys().next().value;
    if (oldest) decryptedTextCache.delete(oldest);
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workers = Array.from(
    { length: Math.min(Math.max(1, limit), items.length) },
    async () => {
      while (nextIndex < items.length) {
        const current = nextIndex;
        nextIndex += 1;
        results[current] = await mapper(items[current], current);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

function looksLikeNetworkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String((error as any)?.message || error || '');
  return /Failed to fetch|Network request failed|Network Error|timeout|timed out|connection|ECONN|ENOTFOUND|socket/i.test(message);
}

/**
 * Forwarding must never make the client read a local file or fetch an arbitrary
 * host. Uploadable attachments may only reference our own public/signed
 * chat-media objects.
 */
function isTrustedChatMediaUrl(uri: string): boolean {
  const baseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  if (!baseUrl) return false;
  try {
    const target = new URL(uri);
    const project = new URL(baseUrl);
    if (target.protocol !== 'https:' || target.hostname !== project.hostname) return false;
    if (target.port !== project.port) return false;
    return /^\/storage\/v1\/object\/(public|sign)\/chat-media\//.test(target.pathname);
  } catch {
    return false;
  }
}

/**
 * После успешного upsert приводит локальную optimistic-копию к серверной
 * строке. Если серверная строка уже была загружена (потерянный ответ/другое
 * устройство), временная копия удаляется — иначе в списке будет два пузыря
 * с одинаковым id.
 */
function reconcileSentMessage(chatId: string, tempId: string, serverId: string): void {
  const store = useChatStore.getState();
  const list = store.messagesByChat[chatId] || [];
  const duplicate = list.find(
    (m) => m.id !== tempId && (m.id === serverId || m.clientMessageId === tempId)
  );

  if (duplicate) {
    if (list.some((m) => m.id === tempId)) {
      store.deleteMessage(chatId, tempId);
    }
    store.updateMessage(chatId, duplicate.id, {
      status: 'delivered',
      clientMessageId: tempId,
    });
    return;
  }

  store.updateMessage(chatId, tempId, {
    id: serverId,
    status: 'delivered',
    clientMessageId: tempId,
  });
}

/**
 * Текущий пользователь для чат-операций.
 *
 * ВАЖНО: supabase.auth.getUser() ходит в сеть и при офлайне возвращает null.
 * Раньше из-за этого sendMessage терял сообщение («Нужно войти в аккаунт»)
 * вместо того, чтобы поставить его в очередь. Берём пользователя из уже
 * восстановленной локальной сессии, а getUser оставляем только как fallback.
 */
async function getChatUserId(): Promise<string | null> {
  // Dynamic import breaks the authStore <-> chatStore require cycle at module
  // load time. The module is cached after the first call.
  try {
    const { useAuthStore } = await import('@/store/useAuthStore');
    const cached = useAuthStore.getState().user?.id;
    if (cached) return cached;
  } catch {
    // Fall through to the local session.
  }

  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user?.id) return session.user.id;
  } catch {
    // Сеть недоступна — ниже вернём null.
  }

  try {
    const { data } = await supabase.auth.getUser();
    return data.user?.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Push-уведомление участникам. Deployed send-notification требует messageId
 * для type=message (иначе 400), поэтому передаём id сохранённой строки.
 * Ошибка push никогда не должна ломать отправку самого сообщения.
 */
async function notifyAboutMessage(
  chatId: string,
  senderId: string,
  messageText: string,
  messageId?: string,
): Promise<void> {
  if (!messageId) return;
  try {
    await supabase.functions.invoke('send-notification', {
      body: { chatId, senderId, messageText, type: 'message', messageId },
    });
  } catch (error) {
    if (__DEV__) console.warn('[PushNotification] Failed to send notification:', error);
  }
}

export interface MediaMessageInput {
  chatId: string;
  uri: string;
  fileName: string;
  mimeType?: string;
  type: Extract<Message['type'], 'image' | 'video' | 'sticker' | 'gif' | 'voice' | 'file'>;
  metadata?: Record<string, unknown>;
  text?: string;
  /** The URI already points to an immutable chat-media object; skip upload. */
  alreadyUploaded?: boolean;
  /** Active workspace for storage metering/quota (optional). */
  workspaceId?: string;
}

export type MediaSendResult = SendResult;

/** Контекст, необходимый, чтобы расшифровать исходящие сообщения без N+1. */
interface DecryptionContext {
  isGroup: boolean;
  /** Собеседник в DM: ключ ECDH выводится из его публичного ключа. */
  recipientId?: string;
  privateKey?: string | null;
  groupKey?: string | null;
  /** Кэш публичных ключей отправителей в пределах одной страницы истории. */
  publicKeys?: Map<string, string | null>;
}

async function createDecryptionContext(
  chat: Chat | undefined,
  chatId: string,
  currentUserId: string,
  encryptedPresent: boolean,
): Promise<DecryptionContext | undefined> {
  if (!encryptedPresent) return undefined;

  const privateKey = await getPrivateKey(currentUserId);
  if (chat?.isGroup) {
    return {
      isGroup: true,
      privateKey,
      groupKey: await getSessionKey(chatId, currentUserId),
      publicKeys: new Map(),
    };
  }

  let recipientId = chat?.participants.find((participant) => participant.id !== currentUserId)?.id;
  if (!recipientId) {
    // Deep link/warm start may not have filled chats[] yet. Resolve the DM
    // counterpart once per page instead of once per encrypted message.
    const { data: participants } = await supabase
      .from('chat_participants')
      .select('user_id')
      .eq('chat_id', chatId)
      .neq('user_id', currentUserId)
      .limit(1);
    recipientId = participants?.[0]?.user_id;
  }

  return {
    isGroup: false,
    recipientId,
    privateKey,
    publicKeys: new Map(),
  };
}

/** Единый конвертер строки messages → Message (с расшифровкой, если нужно). */
/**
 * Ensure a symmetric group key exists and is distributed (wrapped per member)
 * before the first encrypted group send. Returns null when a member has no
 * public key — group E2EE then fails closed instead of storing plaintext.
 */
async function distributeGroupKey(
  chat: Chat,
  senderId: string,
  groupKey: string,
  participants: { id: string; key: string | null }[],
  senderPrivateKey: string,
): Promise<boolean> {
  let distributed = true;
  for (const entry of participants) {
    try {
      const wrapped = await encryptGroupKeyForUser(groupKey, entry.key as string, senderPrivateKey);
      await saveSessionKeyToServer(
        chat.id,
        entry.id,
        JSON.stringify({ ...wrapped, senderId }),
      );
    } catch (error) {
      distributed = false;
      if (__DEV__) console.warn('[GroupE2EE] Failed to distribute key:', entry.id, error);
    }
  }
  return distributed;
}

async function ensureGroupSessionKey(chat: Chat, senderId: string, forceRotation = false): Promise<string | null> {
  const participants = chat.participants.filter((participant) => Boolean(participant.id));
  if (participants.length === 0) return null;
  const memberIds = participants.map((participant) => participant.id).sort();

  const existing = await getSessionKey(chat.id, senderId);
  const meta = await getSessionKeyMeta(chat.id, senderId);
  const membershipUnchanged = Boolean(meta) && meta!.join('|') === memberIds.join('|');

  // A legacy key has no member snapshot. Rotate once instead of trusting it:
  // otherwise a member removed before metadata existed could keep decrypting.
  if (existing && meta && membershipUnchanged && !forceRotation) {
    return existing;
  }

  const senderPrivateKey = await getPrivateKey(senderId);
  if (!senderPrivateKey) return null;

  const publicKeys = await Promise.all(
    participants.map(async (participant) => ({
      id: participant.id,
      key: await getPublicKeyFromServer(participant.id),
    })),
  );
  if (publicKeys.some((entry) => !entry.key)) return null;

  const groupKey = generateGroupKey();
  await addSessionKey(chat.id, senderId, groupKey);
  const distributed = await distributeGroupKey(chat, senderId, groupKey, publicKeys, senderPrivateKey);
  if (!distributed) return null;
  await saveSessionKeyMeta(chat.id, senderId, memberIds);
  return groupKey;
}
/** Unwrap a group key from the server for the current member (multi-device). */
async function unlockGroupSessionKey(
  chatId: string,
  currentUserId: string,
  privateKey: string | null,
): Promise<string | null> {
  if (!privateKey) return null;
  const raw = await getEncryptedSessionKey(chatId, currentUserId);
  if (!raw) return null;

  try {
    const wrapped = JSON.parse(raw) as EncryptedData & { senderId?: string };
    let senderIds: string[] = wrapped.senderId ? [wrapped.senderId] : [];
    if (!wrapped.senderId) {
      // Legacy rows do not carry the wrapping sender; try every participant.
      const { data } = await supabase
        .from('chat_participants')
        .select('user_id')
        .eq('chat_id', chatId)
        .neq('user_id', currentUserId);
      senderIds = (data || []).map((row: any) => row.user_id);
    }

    for (const senderId of senderIds) {
      if (!senderId) continue;
      const senderPublicKey = await getPublicKeyFromServer(senderId);
      if (!senderPublicKey) continue;
      try {
        const groupKey = await decryptGroupKeyForUser(wrapped, senderPublicKey, privateKey);
        if (groupKey) {
          await addSessionKey(chatId, currentUserId, groupKey);
          return groupKey;
        }
      } catch {
        // Wrong wrapping sender; try the next one.
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function formatMessageRecord(
  record: any,
  currentUserId: string,
  context?: DecryptionContext,
  options?: { decrypt?: boolean },
): Promise<Message> {
  const parsedMessage = parseMessageRecord(record);
  let text = parsedMessage.text;
  const encrypted = Boolean(record.is_encrypted || looksEncrypted(record.content || record.text || ''));
  const cacheKey = encrypted ? messageDecryptionCacheKey(record, currentUserId) : null;
  const cachedText = cacheKey ? decryptedTextCache.get(cacheKey) : undefined;
  let decryptionSucceeded = false;

  if (encrypted && cachedText !== undefined) {
    text = cachedText;
  } else if (encrypted && options?.decrypt === false) {
    text = '🔒 Зашифровано';
  } else if (encrypted) {
    try {
      const encryptedData: EncryptedData = JSON.parse(record.content || record.text);
      const privateKey = context?.privateKey !== undefined
        ? context.privateKey
        : await getPrivateKey(currentUserId);
      const senderId = record.sender_id || record.user_id;

      if (context?.isGroup) {
        // Групповой секретный чат использует симметричный ключ, выданный
        // каждому участнику. ECDH с одним участником здесь не подходит.
        let keys: string[] = [];
        if (context?.groupKey) keys = [context.groupKey];
        if (keys.length === 0) {
          keys = await getSessionKeyHistory(record.chat_id, currentUserId);
        }
        if (keys.length === 0) {
          const unlocked = await unlockGroupSessionKey(record.chat_id, currentUserId, privateKey);
          if (unlocked) keys = [unlocked];
        }

        let decrypted: string | null = null;
        for (const groupKey of keys) {
          try {
            decrypted = await decryptWithKey(encryptedData, groupKey);
            break;
          } catch {
            // Key rotated; try the previous one.
          }
        }
        if (context && !context.groupKey && keys[0]) context.groupKey = keys[0];
        decryptionSucceeded = Boolean(decrypted);
        text = decrypted || '🔒 Групповой ключ недоступен на этом устройстве';
      } else if (privateKey) {
        // Для собственного сообщения собеседник — получатель: именно его
        // публичный ключ участвовал в ECDH при отправке.
        let counterpartId = senderId === currentUserId ? context?.recipientId : senderId;
        if (senderId === currentUserId && !counterpartId) {
          // Deep link/warm start may not have filled chats[] yet. Cache the
          // resolved counterpart on the page context to avoid an N+1.
          const { data: participants } = await supabase
            .from('chat_participants')
            .select('user_id')
            .eq('chat_id', record.chat_id)
            .neq('user_id', currentUserId)
            .limit(1);
          counterpartId = participants?.[0]?.user_id;
          if (context && counterpartId) context.recipientId = counterpartId;
        }

        let counterpartPublicKey: string | null | undefined;
        if (counterpartId && context?.publicKeys?.has(counterpartId)) {
          counterpartPublicKey = context.publicKeys.get(counterpartId);
        } else {
          counterpartPublicKey = counterpartId
            ? await getPublicKeyFromServer(counterpartId)
            : null;
          if (counterpartId && context?.publicKeys) {
            context.publicKeys.set(counterpartId, counterpartPublicKey ?? null);
          }
        }

        if (counterpartPublicKey) {
          text = await decryptMessage(encryptedData, counterpartPublicKey, privateKey);
          decryptionSucceeded = Boolean(text);
        } else {
          text = '🔒 Не удалось расшифровать';
        }
      } else {
        text = '🔒 Не удалось расшифровать';
      }
    } catch {
      text = '🔒 Ошибка расшифровки';
    }
  }

  if (encrypted && decryptionSucceeded && cacheKey) {
    rememberDecryptedText(cacheKey, text);
  }

  return {
    id: record.id,
    chatId: record.chat_id,
    senderId: record.sender_id || record.user_id,
    text,
    createdAt: record.created_at,
    status: 'delivered',
    type: parsedMessage.type,
    replyTo: parsedMessage.metadata?.replyTo as string | undefined,
    reactions: record.reactions || undefined,
    metadata: parsedMessage.metadata,
    isLocked: record.is_locked || undefined,
    unlockAt: record.unlock_at || undefined,
    editedAt: record.edited_at || undefined,
    clientMessageId: record.client_message_id || undefined,
    isEncrypted: encrypted,
    decryptionPending:
      encrypted && options?.decrypt === false && cachedText === undefined && !decryptionSucceeded
        ? true
        : undefined,
  };
}

async function decryptEncryptedRows(
  rows: any[],
  currentUserId: string,
  context?: DecryptionContext,
): Promise<Message[]> {
  const encryptedRows = rows.filter(
    (record) => record.is_encrypted || looksEncrypted(record.content || record.text || ''),
  );
  if (encryptedRows.length === 0) return [];
  return mapWithConcurrency(
    encryptedRows,
    MESSAGE_FORMAT_CONCURRENCY,
    (record) => formatMessageRecord(record, currentUserId, context),
  );
}

/**
 * Paint encrypted placeholders first, then replace only their text as the
 * background decryptor finishes. New messages that arrive meanwhile are kept.
 */
function decryptRowsInBackground(
  chatId: string,
  rows: any[],
  currentUserId: string,
  context: DecryptionContext | undefined,
  set: (updater: (state: any) => any) => void,
): void {
  void decryptEncryptedRows(rows, currentUserId, context)
    .then((decrypted) => {
      if (decrypted.length === 0) return;
      const byId = new Map(decrypted.map((message) => [message.id, message]));
      set((state) => {
        const current = state.messagesByChat[chatId] || [];
        return {
          messagesByChat: {
            ...state.messagesByChat,
            [chatId]: current.map((message: Message) => byId.get(message.id) ?? message),
          },
        };
      });
    })
    .catch((error) => {
      if (__DEV__) console.warn('[Supabase] Background message decryption failed:', error);
    });
}

/**
 * Планирует обработку очереди с учётом backoff: таймер ставится на ближайшее
 * время nextAttemptAt среди оставшихся мутаций. Сама очередь при запуске
 * пропускает мутации, которым ещё рано повторяться.
 */
function scheduleQueueRetry(): void {
  if (queueRetryTimer) {
    clearTimeout(queueRetryTimer);
    queueRetryTimer = null;
  }
  const { pendingMutations, isOnline } = useChatStore.getState();
  if (!isOnline || pendingMutations.length === 0) return;

  const now = Date.now();
  const nextAt = Math.min(...pendingMutations.map((m) => m.nextAttemptAt ?? now));
  const delay = Math.max(nextAt - now, 500);

  queueRetryTimer = setTimeout(() => {
    queueRetryTimer = null;
    void useChatStore.getState().processQueue();
  }, delay);
}

/** Переподписка на Realtime с экспоненциальной задержкой после разрыва. */
function scheduleRealtimeReconnect(): void {
  if (realtimeReconnectTimer) return;
  realtimeReconnectAttempts += 1;
  const delay = Math.min(2_000 * 2 ** (realtimeReconnectAttempts - 1), 30_000);
  if (__DEV__) console.warn(`[Supabase Realtime] Reconnecting in ${delay}ms (attempt ${realtimeReconnectAttempts})`);
  realtimeReconnectTimer = setTimeout(() => {
    realtimeReconnectTimer = null;
    try {
      useChatStore.getState().subscribeToMessages();
    } catch (error) {
      if (__DEV__) console.warn('[Supabase Realtime] Reconnect failed:', error);
      scheduleRealtimeReconnect();
    }
  }, delay);
}

export const useChatStore = create<ChatState>()(
  persist(
    (set, get) => ({
      chats: [],
      messagesByChat: {},
      isRealtimeEnabled: false,
      activeChatId: null,
      pendingMutations: [],
      isOnline: true,
      isChatsLoading: false,
      chatLoadError: null,
      messagesLoadingByChat: {},
      messagesErrorByChat: {},
      hasMoreByChat: {},
      olderLoadingByChat: {},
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
      setActiveChat: (chatId) => set({ activeChatId: chatId }),
      setMessages: (chatId, messages) => 
        set((state) => ({ 
          messagesByChat: { ...state.messagesByChat, [chatId]: messages },
          messagesLoadingByChat: { ...state.messagesLoadingByChat, [chatId]: false },
          messagesErrorByChat: { ...state.messagesErrorByChat, [chatId]: null },
        })),
      addMessage: (chatId, message) =>
        set((state) => {
          const currentMessages = state.messagesByChat[chatId] || [];
          // Avoid duplicates by real id.
          if (currentMessages.some(m => m.id === message.id)) return state;

          // Idempotency: the server row may arrive while an optimistic copy
          // with the same client_message_id is still on screen. Reconcile them
          // instead of rendering two bubbles.
          const clientDuplicate = message.clientMessageId
            ? currentMessages.find(m => m.clientMessageId === message.clientMessageId)
            : undefined;
          if (clientDuplicate) {
            const reconciled = currentMessages
              .map(m => (m.id === clientDuplicate.id ? { ...m, ...message } : m))
              .sort(compareMessages);
            return {
              messagesByChat: { ...state.messagesByChat, [chatId]: reconciled },
              chats: state.chats.map(chat => chat.id === chatId
                ? { ...chat, lastMessage: message, updatedAt: message.createdAt }
                : chat),
            };
          }

          const currentChat = state.chats.find(chat => chat.id === chatId);
          const shouldUpdatePreview = !currentChat?.lastMessage ||
            new Date(message.createdAt).getTime() >= new Date(currentChat.lastMessage.createdAt).getTime();
          const nextMessages = [...currentMessages, message].sort(compareMessages);

          return {
            messagesByChat: {
              ...state.messagesByChat,
              [chatId]: nextMessages,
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
          const nextMessages = chatMessages.map(m => m.id === messageId ? { ...m, ...updates } : m);
          return {
            messagesByChat: {
              ...state.messagesByChat,
              [chatId]: nextMessages,
            },
            // Keep the chat-list preview in sync with edits, delivery status
            // and the temp-id → real-id transition.
            chats: state.chats.map(chat => {
              if (chat.id !== chatId || chat.lastMessage?.id !== messageId) return chat;
              return {
                ...chat,
                lastMessage: { ...chat.lastMessage, ...updates },
                updatedAt: (updates.createdAt as string | undefined) || chat.updatedAt,
              };
            }),
          };
        }),
      deleteMessage: (chatId, messageId) => set((state) => {
        const chatMessages = state.messagesByChat[chatId] || [];
        const nextMessages = chatMessages.filter(m => m.id !== messageId);
        return {
          messagesByChat: {
            ...state.messagesByChat,
            [chatId]: nextMessages,
          },
          chats: state.chats.map(chat => {
            if (chat.id !== chatId || chat.lastMessage?.id !== messageId) return chat;
            return {
              ...chat,
              lastMessage: nextMessages.length > 0 ? nextMessages[nextMessages.length - 1] : null,
            };
          }),
        };
      }),
      addReaction: (chatId, messageId, emoji, userId) => {
        get().applyReactionLocally(chatId, messageId, emoji, userId, true);
        void get().syncReaction(chatId, messageId, emoji, true);
      },
      removeReaction: (chatId, messageId, emoji, userId) => {
        get().applyReactionLocally(chatId, messageId, emoji, userId, false);
        void get().syncReaction(chatId, messageId, emoji, false);
      },
      applyReactionLocally: (chatId, messageId, emoji, userId, add) =>
        set((state) => {
          const chatMessages = state.messagesByChat[chatId] || [];
          const updatedMessages = chatMessages.map((msg) => {
            if (msg.id !== messageId) return msg;
            const currentReactions = msg.reactions || {};
            const usersForEmoji = currentReactions[emoji] || [];
            const has = usersForEmoji.includes(userId);
            if (add === has) return msg;
            const nextUsers = add
              ? [...usersForEmoji, userId]
              : usersForEmoji.filter((id) => id !== userId);
            const nextReactions = { ...currentReactions };
            if (nextUsers.length > 0) {
              nextReactions[emoji] = nextUsers;
            } else {
              delete nextReactions[emoji];
            }
            return { ...msg, reactions: nextReactions };
          });
          return { messagesByChat: { ...state.messagesByChat, [chatId]: updatedMessages } };
        }),
      syncReaction: async (chatId, messageId, emoji, add) => {
        // Сервер возвращает атомарное состояние — применяем его ко всем чатам,
        // где встречается это сообщение (например, в закреплённом превью).
        const applyServerState = (reactions: Record<string, string[]> | null) =>
          set((state) => {
            let touched = false;
            const nextByChat: Record<string, Message[]> = { ...state.messagesByChat };
            for (const [key, list] of Object.entries(state.messagesByChat)) {
              if (!list.some((m) => m.id === messageId)) continue;
              nextByChat[key] = list.map((m) =>
                m.id === messageId
                  ? {
                      ...m,
                      reactions:
                        reactions && Object.keys(reactions).length > 0 ? reactions : undefined,
                    }
                  : m
              );
              touched = true;
            }
            return touched ? { messagesByChat: nextByChat } : state;
          });

        try {
          const requestVersion = (reactionRequestVersions.get(messageId) || 0) + 1;
          reactionRequestVersions.set(messageId, requestVersion);

          const { data, error } = await supabase.rpc('set_reaction', {
            p_message_id: messageId,
            p_emoji: emoji,
            p_add: add,
          });
          if (error) throw error;
          // Пока запрос летел, пользователь мог поставить другую реакцию.
          // Применяем только ответ на самый свежий запрос.
          if (reactionRequestVersions.get(messageId) !== requestVersion) return true;
          applyServerState((data || {}) as Record<string, string[]>);
          return true;
        } catch (error) {
          if (__DEV__) console.warn('[ChatStore] Failed to sync reaction:', error);

          // Не ставим мутацию в очередь, если её и обрабатывает сама очередь:
          // иначе получится бесконечное дублирование.
          if (!isProcessingQueue && (!get().isOnline || looksLikeNetworkError(error))) {
            get().queueMutation({
              type: add ? 'reaction_add' : 'reaction_remove',
              chatId,
              payload: { messageId, emoji },
            });
            return false;
          }

          // Терминальная ошибка: подтягиваем серверное состояние, чтобы UI не врал.
          const { data, error: readError } = await supabase
            .from('messages')
            .select('reactions')
            .eq('id', messageId)
            .maybeSingle();
          if (!readError) {
            applyServerState((data?.reactions as Record<string, string[]>) || null);
          }
          return false;
        }
      },
      toggleMute: async (chatId) => {
        const current = get().chats.find((chat) => chat.id === chatId);
        if (!current) return false;
        return get().setChatMuted(chatId, !current.isMuted);
      },
      setChatMuted: async (chatId, muted) => {
        const current = get().chats.find((chat) => chat.id === chatId);
        if (!current) return false;
        if (current.isMuted === muted) return true;

        set((state) => ({
          chats: state.chats.map((chat) => chat.id === chatId
            ? { ...chat, isMuted: muted }
            : chat),
        }));

        try {
          const userId = await getChatUserId();
          if (!userId) throw new Error('Нет активной сессии');
          const { error } = await supabase
            .from('chat_participants')
            .update({ is_muted: muted })
            .eq('chat_id', chatId)
            .eq('user_id', userId);
          if (error) throw error;
          return true;
        } catch (error) {
          if (isSchemaCompatibilityError(error)) {
            // Старый стенд без колонки: mute остаётся локальным до миграции.
            if (__DEV__) console.warn('[ChatStore] is_muted column missing; mute kept locally');
            return true;
          }
          set((state) => ({
            chats: state.chats.map((chat) => chat.id === chatId
              ? { ...chat, isMuted: current.isMuted }
              : chat),
          }));
          if (__DEV__) console.warn('[ChatStore] Failed to update mute preference:', error);
          return false;
        }
      },
      setChatPinned: async (chatId, pinned) => {
        const current = get().chats.find((chat) => chat.id === chatId);
        if (!current) return false;
        if (current.isPinned === pinned) return true;

        set((state) => ({
          chats: state.chats.map((chat) => chat.id === chatId
            ? { ...chat, isPinned: pinned }
            : chat),
        }));

        try {
          const userId = await getChatUserId();
          if (!userId) throw new Error('Нет активной сессии');
          const { error } = await supabase
            .from('chat_participants')
            .update({ is_pinned: pinned })
            .eq('chat_id', chatId)
            .eq('user_id', userId);
          if (error) throw error;
          return true;
        } catch (error) {
          if (isSchemaCompatibilityError(error)) {
            if (__DEV__) console.warn('[ChatStore] is_pinned column missing; pin kept locally');
            return true;
          }
          set((state) => ({
            chats: state.chats.map((chat) => chat.id === chatId
              ? { ...chat, isPinned: current.isPinned }
              : chat),
          }));
          if (__DEV__) console.warn('[ChatStore] Failed to persist pin:', error);
          return false;
        }
      },
      setChatArchived: async (chatId, archived) => {
        const current = get().chats.find((chat) => chat.id === chatId);
        if (!current) return false;
        if (current.isArchived === archived) return true;

        set((state) => ({
          chats: state.chats.map((chat) => chat.id === chatId
            ? { ...chat, isArchived: archived }
            : chat),
        }));

        try {
          const userId = await getChatUserId();
          if (!userId) throw new Error('Нет активной сессии');
          const { error } = await supabase
            .from('chat_participants')
            .update({ is_archived: archived })
            .eq('chat_id', chatId)
            .eq('user_id', userId);
          if (error) throw error;
          return true;
        } catch (error) {
          if (isSchemaCompatibilityError(error)) {
            if (__DEV__) console.warn('[ChatStore] is_archived column missing; archive kept locally');
            return true;
          }
          set((state) => ({
            chats: state.chats.map((chat) => chat.id === chatId
              ? { ...chat, isArchived: current.isArchived }
              : chat),
          }));
          if (__DEV__) console.warn('[ChatStore] Failed to persist archive:', error);
          return false;
        }
      },
      fetchChats: async () => {
        set({ isChatsLoading: true, chatLoadError: null });
        try {
          const userId = await getChatUserId();
          if (!userId) {
            set({ isChatsLoading: false });
            return;
          }
          const user = { id: userId };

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
                is_pinned,
                is_archived,
                profile:profiles(
                  id,
                  username,
                  full_name,
                  avatar_url,
                  is_premium,
                  is_bot,
                  privacy_settings
                )
              )
            `)
            .in('id', myChatIds);

          // Keep chat loading compatible with deployments that have not yet
          // applied the personal mute-preferences migration.
          if (chatResult.error?.message && /is_muted|is_pinned|is_archived/.test(chatResult.error.message)) {
            chatResult = await supabase
              .from('chats')
              .select(`
                *,
                participants:chat_participants(
                  profile:profiles(
                    id,
                    username,
                    full_name,
                    avatar_url,
                    is_premium,
                    is_bot,
                    privacy_settings
                  )
                )
              `)
              .in('id', myChatIds);
          }

          const { data, error } = chatResult;

          if (error) throw error;

          if (data) {
            let latestMessagesResult = await supabase
              .from('messages')
              .select('id, chat_id, sender_id, content, type, status, created_at, metadata, is_locked, unlock_at')
              .in('chat_id', myChatIds)
              .is('deleted_at', null)
              .order('created_at', { ascending: false })
              .limit(Math.max(100, myChatIds.length * 20));

            // Совместимость со старыми стендами без deleted_at.
            if (latestMessagesResult.error?.message?.includes('deleted_at')) {
              latestMessagesResult = await supabase
                .from('messages')
                .select('id, chat_id, sender_id, content, type, status, created_at, metadata, is_locked, unlock_at')
                .in('chat_id', myChatIds)
                .order('created_at', { ascending: false })
                .limit(Math.max(100, myChatIds.length * 20));
            }

            const { data: latestMessages, error: latestMessagesError } = latestMessagesResult;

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
            // Channels can have many subscribers; their member list is not
            // shown with presence, so skip the extra presence RPC entirely.
            const presenceIds = data.flatMap((chat: any) =>
              chat.type === 'channel'
                ? []
                : (chat.participants || [])
                  .filter((p: any) => p.profile?.id && p.profile.id !== user.id)
                  .map((p: any) => p.profile.id)
            );
            const presence = await fetchPresence(presenceIds);

            const formattedChats: Chat[] = data.map((chat: any) => {
              const myParticipant = (chat.participants || []).find((p: any) => p.profile?.id === user.id);
              const participants = (chat.participants || [])
                .filter((p: any) => chat.type !== 'dm' || p.profile?.id !== user.id)
                .map((p: any) => {
                  const presenceEntry = getPresenceEntry(p.profile, presence);
                  return {
                    id: p.profile?.id || '',
                    name: p.profile?.full_name || p.profile?.username || 'Unknown',
                    username: p.profile?.username || '',
                    avatar: p.profile?.avatar_url,
                    isOnline: canShowOnline(p.profile, presence),
                    lastSeen: presenceEntry?.canSee ? presenceEntry.lastSeen || undefined : undefined,
                    presenceVisible: presenceEntry?.canSee === true,
                    isPremium: p.profile?.is_premium === true,
                    role: p.role,
                  };
                });

              // For DM chats, show only the other person. A DM with no other
              // participant is the per-user Saved Messages chat.
              const isSaved = chat.type === 'dm' && participants.length === 0;
              const displayName = chat.type !== 'dm'
                ? chat.name
                : isSaved
                  ? 'Избранное'
                  : participants[0]?.name || chat.name || 'Избранное';

              // Server-backed personal preferences. Older deployments without
              // the columns keep the previous in-memory value instead of
              // silently resetting a user's pin/archive.
              const hasServerPinned = myParticipant != null && 'is_pinned' in myParticipant;
              const hasServerArchived = myParticipant != null && 'is_archived' in myParticipant;
              const previous = previousChats.get(chat.id);

              return {
                id: chat.id,
                participants,
                isGroup: chat.type !== 'dm',
                isChannel: chat.type === 'channel',
                groupName: chat.name,
                groupAvatar: chat.avatar_url,
                groupDescription: chat.description || undefined,
                onlyAdminsCanSend: chat.settings?.onlyAdminsCanSend === true,
                username: chat.type === 'dm' ? participants[0]?.username : chat.username,
                displayName,
                isSaved,
                lastMessage: latestByChat.get(chat.id) || null,
                unreadCount: previous?.unreadCount || 0,
                isPinned: hasServerPinned
                  ? myParticipant.is_pinned === true
                  : previous?.isPinned || false,
                isArchived: hasServerArchived
                  ? myParticipant.is_archived === true
                  : previous?.isArchived || false,
                isMuted: myParticipant?.is_muted === true || previous?.isMuted || false,
                isEncrypted: chat.is_encrypted || false,
                wallpaper: previous?.wallpaper,
                pinnedMessageId: chat.pinned_message_id ?? null,
                createdAt: chat.created_at,
                updatedAt: chat.updated_at,
              };
            });

            // Deduplicate DM chats - keep only the most recently active one per
            // participant. Сортировка важна: PostgREST не гарантирует порядок,
            // а раньше «первым» мог оказаться старый пустой дубликат.
            const activityAt = (chat: Chat) => {
              const stamp = chat.lastMessage?.createdAt || chat.updatedAt || chat.createdAt;
              const time = new Date(stamp).getTime();
              return Number.isFinite(time) ? time : 0;
            };
            formattedChats.sort((a, b) => activityAt(b) - activityAt(a));
            const seen = new Set<string>();
            const deduped = formattedChats.filter(chat => {
              if (chat.isGroup) return true;
              const key = chat.participants.map(p => p.id).sort().join('-');
              if (seen.has(key)) return false;
              seen.add(key);
              return true;
            });

            // Непрочитанные считает сервер по last_read_at (RPC из миграции).
            // Если функции ещё нет, остаются прежние локальные значения.
            let unreadByChat: Map<string, number> | null = null;
            const unreadResult = await supabase.rpc('get_chat_unread_counts');
            if (!unreadResult.error && Array.isArray(unreadResult.data)) {
              unreadByChat = new Map(
                (unreadResult.data as Array<{ chat_id: string; unread_count: number }>).map((row) => [
                  row.chat_id,
                  Number(row.unread_count) || 0,
                ])
              );
            }
            const withUnread = unreadByChat
              ? deduped.map((chat) => ({
                  ...chat,
                  unreadCount: Math.max(0, unreadByChat!.get(chat.id) ?? 0),
                }))
              : deduped;

            set({ chats: withUnread, isChatsLoading: false, chatLoadError: null });
          }
        } catch (error) {
          if (__DEV__) console.warn('[Supabase] Failed to fetch chats:', error);
          set({
            isChatsLoading: false,
            chatLoadError: describeSupabaseError(error, 'Не удалось загрузить список чатов.'),
          });
        }
      },
      ensureChat: async (chatId) => {
        if (!chatId) return false;
        if (get().chats.some((chat) => chat.id === chatId)) return true;

        try {
          const userId = await getChatUserId();
          if (!userId) return false;
          const user = { id: userId };

          let chatResult = await supabase
            .from('chats')
            .select(`
              *,
              participants:chat_participants(
                role,
                is_muted,
                is_pinned,
                is_archived,
                profile:profiles(
                  id,
                  username,
                  full_name,
                  avatar_url,
                  is_premium,
                  is_bot,
                  privacy_settings
                )
              )
            `)
            .eq('id', chatId)
            .maybeSingle();

          if (chatResult.error?.message && /is_muted|is_pinned|is_archived/.test(chatResult.error.message)) {
            chatResult = await supabase
              .from('chats')
              .select(`
                *,
                participants:chat_participants(
                  role,
                  profile:profiles(
                    id,
                    username,
                    full_name,
                    avatar_url,
                    is_premium,
                    is_bot,
                    privacy_settings
                  )
                )
              `)
              .eq('id', chatId)
              .maybeSingle();
          }

          const { data, error } = chatResult;
          if (error) throw error;
          if (!data) return false;

          const myParticipant = (data.participants || []).find((p: any) => p.profile?.id === user.id);
          if (!myParticipant) return false;

          const presenceIds = data.type === 'channel'
            ? []
            : (data.participants || [])
              .filter((p: any) => p.profile?.id && p.profile.id !== user.id)
              .map((p: any) => p.profile.id);
          const presence = await fetchPresence(presenceIds);

          const participants = (data.participants || [])
            .filter((p: any) => data.type !== 'dm' || p.profile?.id !== user.id)
            .map((p: any) => {
              const presenceEntry = getPresenceEntry(p.profile, presence);
              return {
                id: p.profile?.id || '',
                name: p.profile?.full_name || p.profile?.username || 'Unknown',
                username: p.profile?.username || '',
                avatar: p.profile?.avatar_url,
                isOnline: canShowOnline(p.profile, presence),
                lastSeen: presenceEntry?.canSee ? presenceEntry.lastSeen || undefined : undefined,
                presenceVisible: presenceEntry?.canSee === true,
                isPremium: p.profile?.is_premium === true,
                role: p.role,
              };
            });

          const isSaved = data.type === 'dm' && participants.length === 0;
          const displayName = data.type !== 'dm'
            ? data.name
            : isSaved
              ? 'Избранное'
              : participants[0]?.name || data.name || 'Избранное';

          const hasServerPinned = myParticipant != null && 'is_pinned' in myParticipant;
          const hasServerArchived = myParticipant != null && 'is_archived' in myParticipant;
          const chat: Chat = {
            id: data.id,
            participants,
            isGroup: data.type !== 'dm',
            isChannel: data.type === 'channel',
            groupName: data.name,
            groupAvatar: data.avatar_url,
            groupDescription: data.description || undefined,
            onlyAdminsCanSend: data.settings?.onlyAdminsCanSend === true,
            username: data.type === 'dm' ? participants[0]?.username : data.username,
            displayName,
            isSaved,
            lastMessage: null,
            unreadCount: 0,
            isPinned: hasServerPinned ? myParticipant.is_pinned === true : false,
            isArchived: hasServerArchived ? myParticipant.is_archived === true : false,
            isMuted: myParticipant?.is_muted === true,
            isEncrypted: data.is_encrypted || false,
            pinnedMessageId: data.pinned_message_id ?? null,
            createdAt: data.created_at,
            updatedAt: data.updated_at || data.created_at,
          };

          set((state) => ({
            chats: state.chats.some((item) => item.id === chat.id)
              ? state.chats
              : [chat, ...state.chats],
          }));
          return true;
        } catch (error) {
          if (__DEV__) console.warn('[Supabase] Failed to load chat by id:', error);
          return false;
        }
      },
      refreshPresence: async () => {
        const currentChats = get().chats;
        const ids = Array.from(
          new Set(
            currentChats.flatMap((chat) =>
              chat.isChannel
                ? []
                : (chat.participants || [])
                  .map((participant) => participant.id)
                  .filter(Boolean)
            )
          )
        );
        if (ids.length === 0) return;

        const presence = await fetchPresence(ids);
        set((state) => ({
          chats: state.chats.map((chat) => ({
            ...chat,
            participants: chat.participants.map((participant) => {
              const entry = presence.get(participant.id);
              return {
                ...participant,
                isOnline: entry?.canSee === true && entry.status === 'online',
                lastSeen: entry?.canSee ? entry.lastSeen || undefined : undefined,
                presenceVisible: entry?.canSee === true,
              };
            }),
          })),
        }));
      },
      fetchMessages: async (chatId) => {
        set((state) => ({
          messagesLoadingByChat: { ...state.messagesLoadingByChat, [chatId]: true },
          messagesErrorByChat: { ...state.messagesErrorByChat, [chatId]: null },
        }));
        try {
          const userId = await getChatUserId();
          if (!userId) {
            set((state) => ({
              messagesLoadingByChat: { ...state.messagesLoadingByChat, [chatId]: false },
            }));
            return;
          }

          // Загружаем только последнюю страницу переписки; более старые
          // сообщения подтягиваются вверх через loadOlderMessages.
          let { data, error } = await supabase
            .from('messages')
            .select('*, sender:profiles!sender_id(id, username, avatar_url)')
            .eq('chat_id', chatId)
            .is('deleted_at', null)
            .order('created_at', { ascending: false })
            .limit(MESSAGE_PAGE_SIZE);

          // Older projects may not have the sender relationship in the
          // PostgREST schema cache. The message itself is still usable.
          if (error && isSchemaCompatibilityError(error)) {
            ({ data, error } = await supabase
              .from('messages')
              .select('*')
              .eq('chat_id', chatId)
              .order('created_at', { ascending: false })
              .limit(MESSAGE_PAGE_SIZE));
          }

          if (error) throw error;

          const rows = (data || []).filter((m: any) => !m.deleted_at).slice().reverse();
          const chatForDecryption = get().chats.find((chat) => chat.id === chatId);
          const encryptedPresent = rows.some(
            (m: any) => m.is_encrypted || looksEncrypted(m.content || m.text || ''),
          );
          const decryptionContext = await createDecryptionContext(
            chatForDecryption,
            chatId,
            userId,
            encryptedPresent,
          );
          const formatted = await mapWithConcurrency(
            rows,
            MESSAGE_FORMAT_CONCURRENCY,
            (m: any) => formatMessageRecord(m, userId, decryptionContext, { decrypt: false }),
          );
          // Не затираем локальные сообщения, которых ещё нет на сервере
          // (pending/failed + уже подгруженные старые страницы истории).
          const serverIds = new Set(formatted.map((m) => m.id));
          const serverClientIds = new Set(
            formatted.map((m) => m.clientMessageId).filter((id): id is string => Boolean(id))
          );
          const oldestServerTime = formatted.length > 0
            ? new Date(formatted[0].createdAt).getTime()
            : Number.POSITIVE_INFINITY;

          set((state) => {
            const local = state.messagesByChat[chatId] || [];
            const preserved = local.filter((m) => {
              if (serverIds.has(m.id)) return false;
              if (m.clientMessageId && serverClientIds.has(m.clientMessageId)) return false;
              if (m.status === 'pending' || m.status === 'failed') return true;
              return new Date(m.createdAt).getTime() < oldestServerTime;
            });
            const merged = [...preserved, ...formatted].sort(compareMessages);
            return {
              messagesByChat: { ...state.messagesByChat, [chatId]: merged },
              messagesLoadingByChat: { ...state.messagesLoadingByChat, [chatId]: false },
              messagesErrorByChat: { ...state.messagesErrorByChat, [chatId]: null },
            };
          });
          set((state) => ({
            hasMoreByChat: { ...state.hasMoreByChat, [chatId]: rows.length === MESSAGE_PAGE_SIZE },
          }));
          decryptRowsInBackground(chatId, rows, userId, decryptionContext, set);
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
      fetchMessageContext: async (chatId, messageId) => {
        const userId = await getChatUserId();
        if (!userId) return [];
        try {
          const { data, error } = await supabase.rpc('get_message_context', {
            p_message_id: messageId,
            p_before: 20,
            p_after: 20,
          });
          if (error) throw error;
          const rows = data || [];
          const chat = get().chats.find((item) => item.id === chatId);
          const encryptedPresent = rows.some(
            (m: any) => m.is_encrypted || looksEncrypted(m.content || m.text || ''),
          );
          const decryptionContext = await createDecryptionContext(
            chat,
            chatId,
            userId,
            encryptedPresent,
          );
          const formatted = await mapWithConcurrency(
            rows,
            MESSAGE_FORMAT_CONCURRENCY,
            (m: any) => formatMessageRecord(m, userId, decryptionContext, { decrypt: false }),
          );
          set((state) => {
            const existing = state.messagesByChat[chatId] || [];
            const byId = new Map(existing.map((message) => [message.id, message]));
            for (const message of formatted) byId.set(message.id, message);
            return {
              messagesByChat: {
                ...state.messagesByChat,
                [chatId]: Array.from(byId.values()).sort(compareMessages),
              },
            };
          });
          decryptRowsInBackground(chatId, rows, userId, decryptionContext, set);
          return formatted;
        } catch (error) {
          if (__DEV__) console.warn('[ChatStore] Failed to load message context:', error);
          return [];
        }
      },
      loadOlderMessages: async (chatId) => {
        const currentState = get();
        if (currentState.olderLoadingByChat[chatId] || currentState.messagesLoadingByChat[chatId]) return;
        if (!currentState.hasMoreByChat[chatId]) return;
        const existing = currentState.messagesByChat[chatId] || [];
        const oldest = existing[0]?.createdAt;
        if (!oldest) return;

        set((state) => ({
          olderLoadingByChat: { ...state.olderLoadingByChat, [chatId]: true },
        }));
        try {
          const userId = await getChatUserId();
          if (!userId) return;

          let { data, error } = await supabase
            .from('messages')
            .select('*, sender:profiles!sender_id(id, username, avatar_url)')
            .eq('chat_id', chatId)
            .is('deleted_at', null)
            .lt('created_at', oldest)
            .order('created_at', { ascending: false })
            .limit(MESSAGE_PAGE_SIZE);

          if (error && isSchemaCompatibilityError(error)) {
            ({ data, error } = await supabase
              .from('messages')
              .select('*')
              .eq('chat_id', chatId)
              .lt('created_at', oldest)
              .order('created_at', { ascending: false })
              .limit(MESSAGE_PAGE_SIZE));
          }

          if (error) throw error;

          const rows = (data || []).filter((m: any) => !m.deleted_at).slice().reverse();
          const chatForDecryption = get().chats.find((chat) => chat.id === chatId);
          const encryptedPresent = rows.some(
            (m: any) => m.is_encrypted || looksEncrypted(m.content || m.text || ''),
          );
          const decryptionContext = await createDecryptionContext(
            chatForDecryption,
            chatId,
            userId,
            encryptedPresent,
          );
          const formatted = await mapWithConcurrency(
            rows,
            MESSAGE_FORMAT_CONCURRENCY,
            (m: any) => formatMessageRecord(m, userId, decryptionContext, { decrypt: false }),
          );

          set((state) => {
            const list = state.messagesByChat[chatId] || [];
            const known = new Set(list.map((m) => m.id));
            const prepend = formatted.filter((m) => !known.has(m.id));
            return {
              messagesByChat: { ...state.messagesByChat, [chatId]: [...prepend, ...list] },
              hasMoreByChat: { ...state.hasMoreByChat, [chatId]: rows.length === MESSAGE_PAGE_SIZE },
            };
          });
          decryptRowsInBackground(chatId, rows, userId, decryptionContext, set);
        } catch (error) {
          if (__DEV__) console.warn(`[Supabase] Failed to load older messages for ${chatId}:`, error);
        } finally {
          set((state) => ({
            olderLoadingByChat: { ...state.olderLoadingByChat, [chatId]: false },
          }));
        }
      },
      sendMessage: async (chatId, content, replyTo, existingTempId, fromQueue = false, extraMetadata, messageType): Promise<SendResult> => {
        const senderId = await getChatUserId();
        if (!senderId) return { status: 'failed', error: 'Нужно войти в аккаунт.' };

        // Sanitize and limit message length
        const sanitized = content.trim().slice(0, 4000);
        if (!sanitized) return { status: 'failed', error: 'Пустое сообщение.' };

        const tempId = existingTempId || `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const retryInput = { kind: 'text' as const, content: sanitized, replyTo, extraMetadata, messageType };
        const outgoingMetadata = {
          ...(extraMetadata || {}),
          ...(replyTo ? { replyTo } : {}),
        };
        const tempMessage: Message = {
          id: tempId,
          chatId,
          senderId,
          text: sanitized,
          createdAt: new Date().toISOString(),
          status: 'pending',
          type: messageType || 'text',
          replyTo,
          metadata: Object.keys(outgoingMetadata).length > 0 ? outgoingMetadata : undefined,
          clientMessageId: tempId,
        };

        // Optimistic UI update. Queue retries reuse the original temp message.
        if (!get().messagesByChat[chatId]?.some(message => message.id === tempId)) {
          get().addMessage(chatId, tempMessage);
        }

        const queueForRetry = (error: unknown): SendResult => {
          const existing = get().messagesByChat[chatId]?.find((message) => message.id === tempId);
          get().updateMessage(chatId, tempId, {
            status: 'pending',
            metadata: { ...(existing?.metadata || {}), __retryInput: retryInput },
          });
          get().queueMutation({
            type: 'send_message',
            chatId,
            payload: { tempId, content: sanitized, replyTo, extraMetadata, messageType },
          });
          return {
            status: 'queued',
            error: describeSupabaseError(error, 'Нет сети — сообщение отправится автоматически.'),
          };
        };

        const markFailed = (error: unknown): SendResult => {
          const existing = get().messagesByChat[chatId]?.find((message) => message.id === tempId);
          const sendError = describeSupabaseError(error, 'Не удалось отправить сообщение.');
          get().updateMessage(chatId, tempId, {
            status: 'failed',
            metadata: { ...(existing?.metadata || {}), __retryInput: retryInput, sendError },
          });
          return { status: 'failed', error: sendError };
        };

        try {
          const insertBody = {
            chat_id: chatId,
            sender_id: senderId,
            client_message_id: tempId,
            content: sanitized,
            type: messageType || 'text',
            metadata: Object.keys(outgoingMetadata).length > 0 ? outgoingMetadata : null,
          };
          const { data, error } = await supabase
            .from('messages')
            .upsert(insertBody, { onConflict: 'sender_id,client_message_id' })
            .select()
            .single();

          if (error) throw error;

          // Replace temp ID with real database ID (reconcile lost-response retries).
          if (data) {
            reconcileSentMessage(chatId, tempId, data.id);
            get().updateMessage(chatId, data.id, {
              status: 'delivered',
              metadata: Object.keys(outgoingMetadata).length > 0 ? outgoingMetadata : undefined,
            });
          }

          // Push участникам (не влияет на успех отправки).
          await notifyAboutMessage(chatId, senderId, sanitized, data?.id);

          return { status: 'sent', messageId: data?.id };
        } catch (error) {
          const networkFailure = !get().isOnline || looksLikeNetworkError(error);
          if (networkFailure) {
            if (fromQueue) throw error;
            return queueForRetry(error);
          }
          // Постоянная ошибка: не крутим очередь вхолостую, показываем
          // пользователю статус «не отправлено» с кнопкой повтора.
          if (__DEV__) console.error('[Supabase] Failed to send message:', error);
          return markFailed(error);
        }
      },
      sendMediaMessage: async (input, existingTempId, fromQueue = false): Promise<MediaSendResult> => {
        const senderId = await getChatUserId();
        if (!senderId) return { status: 'failed', error: 'Нужно войти в аккаунт.' };

        const tempId = existingTempId || `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const metadata = input.metadata || {};
        const localMetadata = existingTempId
          ? metadata
          : {
              ...metadata,
              __retryInput: {
                kind: 'media',
                ...input,
                metadata,
              },
            };
        const tempMessage: Message = {
          id: tempId,
          chatId: input.chatId,
          senderId,
          text: input.text || input.uri,
          createdAt: new Date().toISOString(),
          status: 'pending',
          type: input.type,
          metadata: localMetadata,
          clientMessageId: tempId,
        };

        if (!get().messagesByChat[input.chatId]?.some(message => message.id === tempId)) {
          get().addMessage(input.chatId, tempMessage);
        }

        const isNetworkError = (error: unknown) => {
          const message = error instanceof Error ? error.message : String(error || '');
          return !get().isOnline || /Failed to fetch|Network request failed|timeout|Network Error/i.test(message);
        };

        try {
          // Giphy already gives us a CDN URL, and a sticker saved from a
          // received message keeps its public URL. Re-uploading either makes
          // sending depend on Storage and can mangle the original MIME type.
          const isRemoteMedia =
            input.alreadyUploaded === true ||
            ((input.type === 'gif' || input.type === 'sticker') && /^https?:\/\//i.test(input.uri));
          const upload = isRemoteMedia
            ? { success: true, url: input.uri }
            : await uploadChatMedia(input.uri, input.fileName, input.mimeType, input.chatId);
          if (!upload.success || !upload.url) {
            throw new Error(upload.error || 'Не удалось загрузить вложение.');
          }

          // The bucket is private: grant chat members access to this object
          // before the message becomes visible to them.
          if (!isRemoteMedia && isChatMediaUrl(upload.url)) {
            const registered = await registerChatMedia(upload.url, input.chatId);
            if (!registered) {
              throw new Error('Не удалось открыть вложение участникам чата. Повторите отправку.');
            }
          }

          const insertBody: Record<string, unknown> = {
            chat_id: input.chatId,
            sender_id: senderId,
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
                sender_id: senderId,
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
                  user_id: senderId,
                  text: legacyMediaPayload,
                })
                .select()
                .single());
            }
          }
          if (error) throw error;

          if (data) {
            reconcileSentMessage(input.chatId, tempId, data.id);
            get().updateMessage(input.chatId, data.id, {
              text: upload.url,
              status: 'delivered',
              metadata,
            });
            await notifyAboutMessage(
              input.chatId,
              senderId,
              input.text || 'Вложение',
              data.id,
            );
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
                kind: 'media',
                ...input,
                metadata,
              },
              sendError: describeSupabaseError(error, 'Не удалось отправить вложение.'),
            },
          });
          // Из очереди постоянную ошибку не повторяем: она не исчезнет от
          // повторной попытки, а вложение лежит в статусе «не отправлено»
          // с кнопкой ручного повтора.
          return {
            status: 'failed',
            error: describeSupabaseError(error, 'Не удалось отправить вложение.'),
          };
        }
      },
      forwardMessage: async (targetChatId, source): Promise<SendResult> => {
        if (source.isEncrypted) {
          return {
            status: 'failed',
            error: 'Сообщения из секретного чата нельзя пересылать.',
          };
        }

        const targetChat = get().chats.find((chat) => chat.id === targetChatId);
        if (targetChat?.isEncrypted) {
          if (source.type !== 'text') {
            return {
              status: 'failed',
              error: 'В секретный чат можно переслать только текст.',
            };
          }
          return get().sendEncryptedMessage(targetChatId, source.text);
        }

        const forwardedMetadata: Record<string, unknown> = {
          ...(source.metadata || {}),
          forwardedFrom: source.senderId,
          forwardedFromMessageId: source.id,
        };

        if (source.type === 'text' || !source.text) {
          return get().sendMessage(targetChatId, source.text, undefined, undefined, false, forwardedMetadata);
        }

        const mediaTypes: Message['type'][] = ['image', 'video', 'sticker', 'gif', 'voice', 'file'];
        if (!mediaTypes.includes(source.type)) {
          return get().sendMessage(
            targetChatId,
            source.text,
            undefined,
            undefined,
            false,
            forwardedMetadata,
            source.type,
          );
        }

        if (!/^https:\/\//i.test(source.text)) {
          return {
            status: 'failed',
            error: 'Вложение содержит недопустимую ссылку и не может быть переслано.',
          };
        }

        // Giphy/sticker URLs are rendered directly. Other attachment types must
        // stay on our own chat-media origin; never read local files or internal
        // hosts supplied through message content.
        const isReferenceOnly = source.type === 'gif' || source.type === 'sticker';
        if (!isReferenceOnly && !isTrustedChatMediaUrl(source.text)) {
          return {
            status: 'failed',
            error: 'Можно пересылать только вложения этого мессенджера.',
          };
        }

        // Forwarding keeps the object by reference; the target chat also needs
        // an access mapping for the private bucket.
        if (!isReferenceOnly && isChatMediaUrl(source.text)) {
          const registered = await registerChatMedia(source.text, targetChatId);
          if (!registered) {
            return {
              status: 'failed',
              error: 'Не удалось открыть вложение в целевом чате.',
            };
          }
        }

        const rawName = source.metadata?.fileName || source.metadata?.name;
        const fileName = typeof rawName === 'string' && rawName.trim()
          ? rawName
          : `forwarded-${source.id}`;

        return get().sendMediaMessage({
          chatId: targetChatId,
          uri: source.text,
          fileName,
          mimeType: typeof source.metadata?.mimeType === 'string' ? source.metadata.mimeType : undefined,
          type: source.type as Extract<Message['type'], 'image' | 'video' | 'sticker' | 'gif' | 'voice' | 'file'>,
          metadata: forwardedMetadata,
          text: source.text,
          alreadyUploaded: !isReferenceOnly,
        });
      },
      sendChronoMessage: async (chatId, content, unlockAt, existingTempId, fromQueue = false): Promise<SendResult> => {
        const senderId = await getChatUserId();
        if (!senderId) return { status: 'failed', error: 'Нужно войти в аккаунт.' };

        const sanitized = content.trim().slice(0, 4000);
        if (!sanitized) return { status: 'failed', error: 'Пустое сообщение.' };

        const tempId = existingTempId || `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const retryInput = { kind: 'chrono' as const, content: sanitized, unlockAt };
        const tempMessage: Message = {
          id: tempId,
          chatId,
          senderId,
          text: sanitized,
          createdAt: new Date().toISOString(),
          status: 'pending',
          type: 'text',
          isLocked: true,
          unlockAt,
          clientMessageId: tempId,
        };

        if (!get().messagesByChat[chatId]?.some((message) => message.id === tempId)) {
          get().addMessage(chatId, tempMessage);
        }

        const queueForRetry = (error: unknown): SendResult => {
          const existing = get().messagesByChat[chatId]?.find((message) => message.id === tempId);
          get().updateMessage(chatId, tempId, {
            status: 'pending',
            metadata: { ...(existing?.metadata || {}), __retryInput: retryInput },
          });
          get().queueMutation({
            type: 'send_chrono',
            chatId,
            payload: { tempId, content: sanitized, unlockAt },
          });
          return {
            status: 'queued',
            error: describeSupabaseError(error, 'Нет сети — капсула отправится автоматически.'),
          };
        };

        const markFailed = (error: unknown): SendResult => {
          const existing = get().messagesByChat[chatId]?.find((message) => message.id === tempId);
          const sendError = describeSupabaseError(error, 'Не удалось сохранить капсулу времени.');
          get().updateMessage(chatId, tempId, {
            status: 'failed',
            isLocked: false,
            unlockAt: undefined,
            metadata: { ...(existing?.metadata || {}), __retryInput: retryInput, sendError },
          });
          return { status: 'failed', error: sendError };
        };

        try {
          const { data, error } = await supabase
            .from('messages')
            .upsert(
              {
                chat_id: chatId,
                sender_id: senderId,
                client_message_id: tempId,
                content: sanitized,
                type: 'text',
                status: 'sent',
                unlock_at: unlockAt,
                is_locked: true,
              },
              { onConflict: 'sender_id,client_message_id' },
            )
            .select()
            .single();
          if (error) throw error;

          if (data) {
            reconcileSentMessage(chatId, tempId, data.id);
            get().updateMessage(chatId, data.id, {
              status: 'delivered',
              isLocked: true,
              unlockAt,
            });
            return { status: 'sent', messageId: data.id };
          }
          throw new Error('Сервер не вернул сохранённую капсулу.');
        } catch (error) {
          const networkFailure = !get().isOnline || looksLikeNetworkError(error);
          if (networkFailure) {
            if (fromQueue) throw error;
            return queueForRetry(error);
          }
          if (__DEV__) console.error('[Supabase] Failed to send chrono message:', error);
          return markFailed(error);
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
      retryMessage: async (chatId, messageId): Promise<MediaSendResult> => {
        const message = get().messagesByChat[chatId]?.find((item) => item.id === messageId);
        const retryInput = message?.metadata?.__retryInput;
        if (!message || !retryInput || typeof retryInput !== 'object') {
          return { status: 'failed', error: 'Для этого сообщения больше нет данных для повтора.' };
        }

        get().updateMessage(chatId, messageId, {
          status: 'pending',
          metadata: { ...(message.metadata || {}), sendError: undefined },
        });

        if (retryInput.kind === 'text') {
          return get().sendMessage(
            chatId,
            String(retryInput.content ?? ''),
            retryInput.replyTo as string | undefined,
            messageId,
            false,
            retryInput.extraMetadata as Record<string, unknown> | undefined,
            retryInput.messageType as Message['type'] | undefined,
          );
        }
        if (retryInput.kind === 'encrypted') {
          return get().sendEncryptedMessage(chatId, String(retryInput.content ?? ''), retryInput.replyTo as string | undefined, messageId);
        }
        if (retryInput.kind === 'chrono') {
          return get().sendChronoMessage(
            chatId,
            String(retryInput.content ?? ''),
            String(retryInput.unlockAt ?? ''),
            messageId,
          );
        }
        return get().sendMediaMessage(retryInput as MediaMessageInput, messageId);
      },
      editMessage: async (chatId, messageId, text, opts) => {
        const trimmed = text.trim().slice(0, 4000);
        if (!trimmed) return { ok: false, error: 'Пустое сообщение.' };

        const message = get().messagesByChat[chatId]?.find((item) => item.id === messageId);
        if (!message) return { ok: false, error: 'Сообщение не найдено.' };

        const previousText = message.text;
        const editedAt = new Date().toISOString();
        get().updateMessage(chatId, messageId, { text: trimmed, editedAt });

        try {
          const { error } = await supabase
            .from('messages')
            .update({ content: trimmed, edited_at: editedAt })
            .eq('id', messageId);
          if (error) throw error;
          return { ok: true };
        } catch (error) {
          if (!opts?.fromQueue && (!get().isOnline || looksLikeNetworkError(error))) {
            get().queueMutation({ type: 'edit', chatId, payload: { messageId, text: trimmed } });
            return { ok: true };
          }
          if (!opts?.fromQueue) {
            get().updateMessage(chatId, messageId, { text: previousText });
          }
          return { ok: false, error: describeSupabaseError(error, 'Не удалось изменить сообщение.') };
        }
      },
      deleteMessageForEveryone: async (chatId, messageId, opts) => {
        const message = get().messagesByChat[chatId]?.find((item) => item.id === messageId);
        // Из очереди удаляем даже если локальная копия уже убрана: повтор
        // офлайн-удаления не должен зависеть от наличия пузыря в памяти.
        if (!message && !opts?.fromQueue) return { ok: false, error: 'Сообщение не найдено.' };

        if (message) get().deleteMessage(chatId, messageId);
        try {
          const { error } = await supabase.from('messages').delete().eq('id', messageId);
          if (error) throw error;
          return { ok: true };
        } catch (error) {
          if (!opts?.fromQueue && (!get().isOnline || looksLikeNetworkError(error))) {
            get().queueMutation({ type: 'delete', chatId, payload: { messageId } });
            return { ok: true };
          }
          if (!opts?.fromQueue && message) {
            // Возвращаем сообщение в список, чтобы UI не расходился с сервером.
            get().addMessage(chatId, message);
          }
          return { ok: false, error: describeSupabaseError(error, 'Не удалось удалить сообщение.') };
        }
      },
      pinMessage: async (chatId, messageId) => {
        const previous = get().chats.find((chat) => chat.id === chatId)?.pinnedMessageId ?? null;
        set((state) => ({
          chats: state.chats.map((chat) => chat.id === chatId ? { ...chat, pinnedMessageId: messageId } : chat),
        }));
        try {
          const { error } = await supabase
            .from('chats')
            .update({ pinned_message_id: messageId })
            .eq('id', chatId);
          if (error) throw error;
          return { ok: true };
        } catch (error) {
          set((state) => ({
            chats: state.chats.map((chat) => chat.id === chatId ? { ...chat, pinnedMessageId: previous } : chat),
          }));
          return { ok: false, error: describeSupabaseError(error, 'Не удалось закрепить сообщение.') };
        }
      },
      markChatRead: async (chatId) => {
        set((state) => ({
          chats: state.chats.map((chat) => chat.id === chatId && chat.unreadCount !== 0
            ? { ...chat, unreadCount: 0 }
            : chat),
        }));
        try {
          const { error } = await supabase.rpc('mark_chat_read', { _chat_id: chatId });
          if (error && !/PGRST202|42883|schema cache/i.test(error.message || '')) throw error;
        } catch (error) {
          // Прочтение восстановится при следующем fetchChats; не шумим алертом.
          if (__DEV__) console.warn('[ChatStore] Failed to mark chat read:', error);
        }
      },
      markOwnMessagesRead: (chatId, myUserId, upTo) => {
        if (!upTo) return;
        set((state) => {
          const list = state.messagesByChat[chatId] || [];
          let changed = false;
          const updated = list.map((message) => {
            if (
              message.senderId === myUserId &&
              message.status !== 'read' &&
              message.createdAt <= upTo
            ) {
              changed = true;
              return { ...message, status: 'read' as const };
            }
            return message;
          });
          return changed
            ? { messagesByChat: { ...state.messagesByChat, [chatId]: updated } }
            : state;
        });
      },
      rotateGroupKey: async (chatId) => {
        const chat = get().chats.find((item) => item.id === chatId);
        if (!chat?.isGroup) return false;
        const senderId = await getChatUserId();
        if (!senderId) return false;
        const key = await ensureGroupSessionKey(chat, senderId, true);
        return Boolean(key);
      },
      sendEncryptedMessage: async (chatId, content, replyTo, existingTempId, fromQueue = false): Promise<SendResult> => {
        const senderId = await getChatUserId();
        if (!senderId) return { status: 'failed', error: 'Нужно войти в аккаунт.' };

        const tempId = existingTempId || `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const retryInput = { kind: 'encrypted' as const, content, replyTo };
        const tempMessage: Message = {
          id: tempId,
          chatId,
          senderId,
          text: content,
          createdAt: new Date().toISOString(),
          status: 'pending',
          type: 'text',
          replyTo,
          clientMessageId: tempId,
          isEncrypted: true,
        };

        // Optimistic UI update — sender sees their own plaintext immediately.
        // Queue retries reuse the original temp message to prevent duplicates.
        if (!get().messagesByChat[chatId]?.some(message => message.id === tempId)) {
          get().addMessage(chatId, tempMessage);
        }

        const queueForRetry = (error: unknown): SendResult => {
          const existing = get().messagesByChat[chatId]?.find((message) => message.id === tempId);
          get().updateMessage(chatId, tempId, {
            status: 'pending',
            metadata: { ...(existing?.metadata || {}), __retryInput: retryInput },
          });
          get().queueMutation({
            type: 'send_encrypted',
            chatId,
            payload: { tempId, content, replyTo },
          });
          return {
            status: 'queued',
            error: describeSupabaseError(error, 'Нет сети — сообщение отправится автоматически.'),
          };
        };

        const markFailed = (error: unknown): SendResult => {
          const existing = get().messagesByChat[chatId]?.find((message) => message.id === tempId);
          const sendError = describeSupabaseError(error, 'Не удалось отправить сообщение.');
          get().updateMessage(chatId, tempId, {
            status: 'failed',
            metadata: { ...(existing?.metadata || {}), __retryInput: retryInput, sendError },
          });
          return { status: 'failed', error: sendError };
        };

        try {
          const chat = get().chats.find(c => c.id === chatId);
          if (!chat) throw new Error('Chat not found');

          let encrypted: EncryptedData;
          if (chat.isGroup) {
            // Групповое шифрование — симметричный ключ чата. Шифровать только
            // на первого участника (как раньше) нельзя: остальные не прочтут.
            const groupKey = await ensureGroupSessionKey(chat, senderId);
            if (!groupKey) {
              throw new Error('Не удалось настроить групповой ключ: у одного из участников нет публичного ключа.');
            }
            encrypted = await encryptWithKey(content, groupKey);
          } else {
            const recipient = chat.participants.find(p => p.id !== senderId);
            if (!recipient) throw new Error('Recipient not found');

            const privateKey = await getPrivateKey(senderId);
            if (!privateKey) throw new Error('Private key not found');

            const recipientPublicKey = await getPublicKeyFromServer(recipient.id);
            if (!recipientPublicKey) throw new Error('Recipient public key not found');

            encrypted = await encryptMessage(content, recipientPublicKey, privateKey);
          }

          const insertBody = {
            chat_id: chatId,
            sender_id: senderId,
            client_message_id: tempId,
            content: JSON.stringify(encrypted),
            is_encrypted: true,
            metadata: replyTo ? { replyTo } : null,
          };

          const { data, error } = await supabase
            .from('messages')
            .upsert(insertBody, { onConflict: 'sender_id,client_message_id' })
            .select()
            .single();

          if (error) throw error;

          // Replace temp ID with real database ID (keep plaintext visible to sender)
          if (data) {
            reconcileSentMessage(chatId, tempId, data.id);
            get().updateMessage(chatId, data.id, {
              status: 'delivered',
              metadata: replyTo ? { replyTo } : undefined,
            });
            await notifyAboutMessage(chatId, senderId, content, data.id);
          }

          return { status: 'sent', messageId: data?.id };
        } catch (error) {
          const networkFailure = !get().isOnline || looksLikeNetworkError(error);
          if (networkFailure) {
            if (fromQueue) throw error;
            return queueForRetry(error);
          }
          if (__DEV__) console.error('[Supabase] Failed to send encrypted message:', error);
          return markFailed(error);
        }
      },
      subscribeToMessages: () => {
        if (get().isRealtimeEnabled && messageChannel) return;

        isUnsubscribing = false;

        // Пересоздание канала (первый запуск или после разрыва) — старый сносим.
        if (messageChannel) {
          const staleChannel = messageChannel;
          messageChannel = null;
          void supabase.removeChannel(staleChannel);
        }

        const channel = supabase
          .channel('public:messages')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'messages' },
            async (payload) => {
              const currentUserId = await getChatUserId();
              if (!currentUserId) return;

              if (payload.eventType === 'INSERT') {
                const newMessage = payload.new as any;
                const chatMessages = get().messagesByChat[newMessage.chat_id] || [];

                // Своё же сообщение уже показано оптимистично: в очереди оно
                // лежит под client_message_id, менять ничего не нужно.
                if (
                  newMessage.client_message_id &&
                  chatMessages.some((m) => m.id === newMessage.client_message_id)
                ) {
                  return;
                }
                // Дубликат уже применённого события.
                if (chatMessages.some((m) => m.id === newMessage.id)) return;

                const chatForDecryption = get().chats.find((chat) => chat.id === newMessage.chat_id);
                const decryptionContext = await createDecryptionContext(
                  chatForDecryption,
                  newMessage.chat_id,
                  currentUserId,
                  Boolean(
                    newMessage.is_encrypted ||
                    looksEncrypted(newMessage.content || newMessage.text || ''),
                  ),
                );
                const formattedMessage = await formatMessageRecord(newMessage, currentUserId, decryptionContext);
                get().addMessage(newMessage.chat_id, formattedMessage);

                // Бейдж непрочитанных: чужое сообщение в чате, который сейчас
                // не открыт. В открытом чате прочтение отметит экран.
                if (
                  newMessage.sender_id !== currentUserId &&
                  newMessage.chat_id !== get().activeChatId
                ) {
                  set((state) => ({
                    chats: state.chats.map((chat) =>
                      chat.id === newMessage.chat_id
                        ? { ...chat, unreadCount: (chat.unreadCount || 0) + 1 }
                        : chat
                    ),
                  }));
                }
              } else if (payload.eventType === 'UPDATE') {
                const updated = payload.new as any;
                const chatId = updated.chat_id;
                const chatMessages = get().messagesByChat[chatId] || [];
                const existing = chatMessages.find((m) => m.id === updated.id);
                if (!existing) return;

                // Мягкое удаление (messages.deleted_at).
                if (updated.deleted_at) {
                  get().deleteMessage(chatId, updated.id);
                  return;
                }

                const parsed = parseMessageRecord(updated);
                const updates: Partial<Message> = {};
                // Шифрованный контент не трогаем — его расшифровка идёт своим путём.
                if (typeof updated.content === 'string' && !looksEncrypted(updated.content)) {
                  updates.text = parsed.text;
                }
                if ('reactions' in updated) updates.reactions = updated.reactions || undefined;
                if ('metadata' in updated) {
                  updates.metadata = parsed.metadata;
                  updates.replyTo = parsed.metadata?.replyTo as string | undefined;
                }
                if (updated.edited_at) updates.editedAt = updated.edited_at;
                if (updated.is_locked !== undefined) updates.isLocked = updated.is_locked || undefined;
                if (updated.unlock_at !== undefined) updates.unlockAt = updated.unlock_at || undefined;
                get().updateMessage(chatId, updated.id, updates);
              } else if (payload.eventType === 'DELETE') {
                const oldMessage = payload.old as any;
                if (!oldMessage?.id) return;
                // Supabase Realtime отдаёт в old только PK даже при
                // REPLICA IDENTITY FULL, поэтому chat_id приходится искать
                // по уже загруженным сообщениям.
                if (oldMessage.chat_id) {
                  get().deleteMessage(oldMessage.chat_id, oldMessage.id);
                  return;
                }
                for (const [chatId, msgs] of Object.entries(get().messagesByChat)) {
                  if (msgs.some(m => m.id === oldMessage.id)) {
                    get().deleteMessage(chatId, oldMessage.id);
                    break;
                  }
                }
              }
            }
          )
          .subscribe((status: string) => {
            if (status === 'SUBSCRIBED') {
              if (__DEV__) console.log('[Supabase Realtime] Subscribed to messages');
              realtimeReconnectAttempts = 0;
              set({ isRealtimeEnabled: true });

              // После разрыва часть событий могла потеряться: подтягиваем
              // список чатов и открытую переписку (catch-up).
              const needsCatchUp = hasBeenSubscribedOnce && missedEventsWhileDisconnected;
              hasBeenSubscribedOnce = true;
              missedEventsWhileDisconnected = false;
              if (needsCatchUp) {
                void get().fetchChats();
                const activeChatId = get().activeChatId;
                if (activeChatId) void get().fetchMessages(activeChatId);
              }
            } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
              // Отписка вручную или старый канал после пересоздания не должны
              // воскрешать подписку.
              if (isUnsubscribing || messageChannel !== channel) return;
              if (__DEV__) console.warn(`[Supabase Realtime] Channel ${status}`);
              missedEventsWhileDisconnected = true;
              set({ isRealtimeEnabled: false });
              scheduleRealtimeReconnect();
            }
          });

        messageChannel = channel;
      },
      unsubscribeFromMessages: () => {
        isUnsubscribing = true;
        if (realtimeReconnectTimer) {
          clearTimeout(realtimeReconnectTimer);
          realtimeReconnectTimer = null;
        }
        if (messageChannel) {
          const channel = messageChannel;
          messageChannel = null;
          set({ isRealtimeEnabled: false });
          void Promise.resolve(supabase.removeChannel(channel)).finally(() => {
            isUnsubscribing = false;
          });
          if (__DEV__) console.log('[Supabase Realtime] Unsubscribed from messages');
        } else {
          isUnsubscribing = false;
        }
      },
      // Offline queue
      setOnlineStatus: (online: boolean) => {
        const wasOffline = !get().isOnline;
        set({ isOnline: online });
        if (online && wasOffline) {
          // Came back online - process queue
          void get().processQueue();
        } else if (online) {
          // Сеть мигала — таймеры backoff могли «застыть», обновляем.
          scheduleQueueRetry();
        }
      },
      queueMutation: (mutation) => {
        // Двойной тап «Повторить» не должен ставить одну и ту же мутацию
        // дважды (иначе вложение загрузится/отправится повторно).
        const duplicate = get().pendingMutations.some(
          (m) =>
            m.type === mutation.type &&
            m.chatId === mutation.chatId &&
            JSON.stringify(m.payload) === JSON.stringify(mutation.payload)
        );
        if (duplicate) return;

        const id = `mut-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const newMutation: PendingMutation = {
          ...mutation,
          id,
          timestamp: Date.now(),
          retries: 0,
          nextAttemptAt: Date.now() + 1_000,
        };
        set((state) => ({
          pendingMutations: [...state.pendingMutations, newMutation],
        }));
        // Update optimistic message status to pending
              if (mutation.type === 'send_message' || mutation.type === 'send_encrypted' || mutation.type === 'send_media' || mutation.type === 'send_image' || mutation.type === 'send_gif' || mutation.type === 'send_chrono') {
          get().updateMessage(mutation.chatId, mutation.payload.tempId as string, { status: 'pending' });
        }
        scheduleQueueRetry();
      },
      processQueue: async () => {
        const { pendingMutations, isOnline } = get();
        if (!isOnline || pendingMutations.length === 0 || isProcessingQueue) return;

        isProcessingQueue = true;

        try {
          // На старте приложения сессия может ещё восстанавливаться. Без этой
          // проверки getUser() вернёт null, попытки сгорят, а мутации будут
          // удалены как «неудачные».
          const { data: { session } } = await supabase.auth.getSession();
          if (!session) return;

          const mutations = [...pendingMutations].sort((a, b) => a.timestamp - b.timestamp);

          for (const mutation of mutations) {
            // Ещё не время повторять (backoff) или мутацию уже обработали.
            if (mutation.nextAttemptAt && mutation.nextAttemptAt > Date.now()) continue;
            if (!get().pendingMutations.some((m) => m.id === mutation.id)) continue;

            if (mutation.retries >= MAX_QUEUE_ATTEMPTS) {
              // Больше попыток не будет: показываем пользователю явную ошибку.
        if (mutation.type === 'send_message' || mutation.type === 'send_encrypted' || mutation.type === 'send_media' || mutation.type === 'send_image' || mutation.type === 'send_gif' || mutation.type === 'send_chrono') {
                const tempId = mutation.payload.tempId as string;
                const message = get().messagesByChat[mutation.chatId]?.find((m) => m.id === tempId);
                get().updateMessage(mutation.chatId, tempId, {
                  status: 'failed',
                  metadata: {
                    ...(message?.metadata || {}),
                    sendError: 'Не удалось отправить после нескольких попыток. Нажмите «Повторить».',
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
                case 'send_message': {
                  const result = await get().sendMessage(
                    mutation.chatId,
                    mutation.payload.content as string,
                    mutation.payload.replyTo as string | undefined,
                    mutation.payload.tempId as string,
                    true,
                    mutation.payload.extraMetadata as Record<string, unknown> | undefined,
                    mutation.payload.messageType as Message['type'] | undefined,
                  );
                  if (result.status !== 'sent') {
                    throw new Error(result.error || 'Message send failed');
                  }
                  success = true;
                  break;
                }
                case 'send_encrypted': {
                  const result = await get().sendEncryptedMessage(
                    mutation.chatId,
                    mutation.payload.content as string,
                    mutation.payload.replyTo as string | undefined,
                    mutation.payload.tempId as string,
                    true,
                  );
                  if (result.status !== 'sent') {
                    throw new Error(result.error || 'Encrypted send failed');
                  }
                  success = true;
                  break;
                }
                case 'send_media':
                case 'send_image':
                case 'send_gif': {
                  const input = (mutation.payload.input ?? mutation.payload.message) as MediaMessageInput | undefined;
                  if (input) {
                    const result = await get().sendMediaMessage(
                      input,
                      mutation.payload.tempId as string,
                      true,
                    );
                    if (result.status !== 'sent') {
                      throw new Error(result.error || 'Attachment send failed');
                    }
                  } else if (__DEV__) {
                    console.warn('[ChatStore] Queue mutation without attachment payload:', mutation.id);
                  }
                  success = true;
                  break;
                }
                case 'send_chrono': {
                  const result = await get().sendChronoMessage(
                    mutation.chatId,
                    mutation.payload.content as string,
                    mutation.payload.unlockAt as string,
                    mutation.payload.tempId as string,
                    true,
                  );
                  if (result.status !== 'sent') {
                    throw new Error(result.error || 'Chrono send failed');
                  }
                  success = true;
                  break;
                }
                case 'edit': {
                  const editResult = await get().editMessage(
                    mutation.chatId,
                    mutation.payload.messageId as string,
                    mutation.payload.text as string,
                    { fromQueue: true },
                  );
                  if (!editResult.ok) throw new Error(editResult.error || 'Edit failed');
                  success = true;
                  break;
                }
                case 'delete': {
                  const deleteResult = await get().deleteMessageForEveryone(
                    mutation.chatId,
                    mutation.payload.messageId as string,
                    { fromQueue: true },
                  );
                  if (!deleteResult.ok) throw new Error(deleteResult.error || 'Delete failed');
                  success = true;
                  break;
                }
                case 'reaction_add':
                  success = await get().syncReaction(
                    mutation.chatId,
                    mutation.payload.messageId as string,
                    mutation.payload.emoji as string,
                    true,
                  );
                  if (!success) throw new Error('Reaction sync failed');
                  break;
                case 'reaction_remove':
                  success = await get().syncReaction(
                    mutation.chatId,
                    mutation.payload.messageId as string,
                    mutation.payload.emoji as string,
                    false,
                  );
                  if (!success) throw new Error('Reaction sync failed');
                  break;
                default:
                  if (__DEV__) console.warn('[ChatStore] Unknown queue mutation type, dropping:', (mutation as PendingMutation).type);
                  success = true;
                  break;
              }

              if (success) {
                set((state) => ({
                  pendingMutations: state.pendingMutations.filter(m => m.id !== mutation.id),
                }));
              }
            } catch (error) {
              // Increment retry count with exponential backoff
              const delay = Math.min(QUEUE_BASE_DELAY_MS * 2 ** mutation.retries, QUEUE_MAX_DELAY_MS);
              if (__DEV__) console.warn(`[ChatStore] Queue mutation ${mutation.type} failed (attempt ${mutation.retries + 1}):`, error);
              set((state) => ({
                pendingMutations: state.pendingMutations.map(m =>
                  m.id === mutation.id
                    ? { ...m, retries: m.retries + 1, nextAttemptAt: Date.now() + delay }
                    : m
                ),
              }));
            }
          }
        } finally {
          isProcessingQueue = false;
          scheduleQueueRetry();
        }
      },
    }),
    {
      name: 'chat-storage',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        chats: state.chats,
        messagesByChat: Object.fromEntries(
          Object.entries(state.messagesByChat).map(([chatId, messages]) => [
            chatId,
            messages.slice(-MAX_PERSISTED_MESSAGES_PER_CHAT),
          ]),
        ),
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
          hasMoreByChat: {},
          olderLoadingByChat: {},
          activeChatId: null,
          isRealtimeEnabled: false,
        };
      },
    }
  )
);
