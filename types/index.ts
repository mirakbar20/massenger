// ============================================================
// Messenger App — Core Types
// ============================================================

export type ThemeMode = 'light' | 'dark';

// --- User ---
export type UserRole = 'member' | 'admin' | 'owner';

export interface User {
  id: string;
  name: string;
  username: string;
  email?: string;
  avatar?: string;
  phone?: string;
  birthday?: string;
  isOnline: boolean;
  lastSeen?: string;
  /** Whether the current viewer may render this user's presence at all. */
  presenceVisible?: boolean;
  isPremium?: boolean;
  isBot?: boolean;
  coverUrl?: string;
  bio?: string;
  publicKey?: string; // E2E encryption public key
  role?: UserRole; // Group chat role
  richStatus?: {
    text: string;
    icon: string;
    expiresAt?: string;
  };
  privacySettings?: {
    lastSeen: 'all' | 'contacts' | 'none';
    groupInvites: 'all' | 'contacts' | 'none';
    whoCanMessage?: 'all' | 'contacts' | 'none';
    whoCanCall?: 'all' | 'contacts' | 'none';
    readReceipts: boolean;
  };
}

// --- Message ---
export type MessageStatus = 'sent' | 'delivered' | 'read' | 'pending' | 'failed';
export type MessageType = 'text' | 'image' | 'video' | 'sticker' | 'gif' | 'voice' | 'file' | 'poll' | 'link' | 'task' | 'meeting' | 'code';

export interface Message {
  id: string;
  chatId: string;
  senderId: string;
  text: string;
  type: MessageType;
  status: MessageStatus;
  createdAt: string;
  replyTo?: string;
  expiresIn?: number;
  metadata?: any; // For poll options or link preview data
  // SuperApp features
  parentId?: string; // Thread parent
  isViewOnce?: boolean;
  threadCount?: number;
  inlineKeyboard?: InlineKeyboardButton[][]; // Array of rows
  
  // Chrono-messages
  unlockAt?: string;
  isLocked?: boolean;
  
  // Advanced Features
  reactions?: Record<string, string[]>; // { '👍': ['user_id_1', 'user_id_2'] }
  translatedText?: string;
  /** Client-generated idempotency key (messages.client_message_id). */
  clientMessageId?: string;
  /** Время последнего редактирования (messages.edited_at). */
  editedAt?: string;
  /** Серверный флаг messages.is_encrypted для текущего пузыря. */
  isEncrypted?: boolean;
  /** Текст ещё не расшифрован; UI показывает безопасный placeholder. */
  decryptionPending?: boolean;
}

// --- Bots & AI ---
export interface InlineKeyboardButton {
  text: string;
  callbackData?: string;
  url?: string;
}

export interface BotCommand {
  id: string;
  botId: string;
  command: string;
  description: string;
  response: string;
  createdAt: string;
}

export interface Bot {
  id: string;
  name: string;
  username: string;
  description?: string;
  token?: string;
  webhookUrl?: string;
  avatarUrl?: string;
  creatorId: string;
  createdAt: string;
  commands?: BotCommand[];
}

// --- Chat ---
export interface Chat {
  id: string;
  participants: User[];
  lastMessage: Message | null;
  unreadCount: number;
  isGroup: boolean;
  /** chats.type = 'channel' (broadcast channel with admin-only posting). */
  isChannel?: boolean;
  groupName?: string;
  groupAvatar?: string;
  groupDescription?: string;
  onlyAdminsCanSend?: boolean;
  username?: string;
  displayName?: string;
  isPinned: boolean;
  isArchived?: boolean;
  isMuted: boolean;
  isSaved?: boolean;
  isSecret?: boolean;
  isEncrypted?: boolean;
  wallpaper?: string;
  /** Серверный закреп сообщения (chats.pinned_message_id). */
  pinnedMessageId?: string | null;
  createdAt: string;
  updatedAt: string;
}

// --- Call ---
export type CallType = 'voice' | 'video';
export type CallStatus = 'incoming' | 'outgoing' | 'missed';

export interface Call {
  id: string;
  caller: User;
  receiver: User;
  type: CallType;
  status: CallStatus;
  duration?: number; // seconds
  createdAt: string;
}

// --- Navigation ---
export type TabName = 'chats' | 'calls' | 'profile';

// --- SuperApp Features ---

// Workspace-style Servers
export interface ServerChannel {
  id: string;
  serverId: string;
  name: string;
  type: 'text' | 'voice';
  createdAt: string;
}

export interface Server {
  id: string;
  name: string;
  avatarUrl?: string;
  ownerId: string;
  channels: ServerChannel[];
  createdAt: string;
}

// compact Folders
export interface ChatFolder {
  id: string;
  name: string;
  icon: string;
  includedChats: string[]; // Chat IDs
}

// 24-hour Stories
export interface Story {
  id: string;
  userId: string;
  user?: User;
  mediaUrl: string;
  expiresAt: string;
  createdAt: string;
}

// mini-app Mini Apps
export interface MiniApp {
  id: string;
  name: string;
  icon: string;
  url: string;
}

// --- Encryption ---
export interface EncryptedMessage {
  ciphertext: string;
  iv: string;
  salt: string;
}

export interface ChatEncryption {
  isEncrypted: boolean;
  publicKey?: string;
  sessionKey?: string;
}

// --- Group Chat Settings ---
export interface GroupSettings {
  description?: string;
  onlyAdminsCanSend: boolean;
  onlyAdminsCanEdit: boolean;
  inviteLink?: string;
  maxMembers?: number;
}
