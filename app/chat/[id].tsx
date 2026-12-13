// ============================================================
// Chat Room Screen — Dynamic route for individual chats
// ============================================================

import React, { useState, useRef, useEffect, useMemo, useCallback, useDeferredValue } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Platform,
  Pressable,
  KeyboardAvoidingView,
  FlatList,
  TextInput,
  Modal,
  ScrollView,
  ActivityIndicator,
  AppState,
  useWindowDimensions,
  AccessibilityInfo,
} from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, router, useFocusEffect } from 'expo-router';
import * as Linking from 'expo-linking';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Avatar, MessageBubble, ChatInput, SmartReplies, WidgetsPanel, ChatListColumn, GlobalSidebar, StickerMakerModal, GifPickerModal, ReactionPicker, GroupSettingsSheet, GlassSurface, VideoNoteRecorder, ScreenTransition } from '@/components/ui';
import { ChronoMessageBubble } from '@/components/ui/ChronoMessageBubble';
import { CreateTaskFromMessageModal } from '@/components/ui/CreateTaskFromMessageModal';
import { ReportMessageModal } from '@/components/ui/ReportMessageModal';
import { EncryptionInfoModal } from '@/components/ui/EncryptionInfoModal';
import type { Message } from '@/types';
import { BottomSheetModal, BottomSheetView, BottomSheetBackdrop } from '@gorhom/bottom-sheet';
import { useChatStore } from '@/store/useChatStore';
import { useChatRealtime } from '@/hooks/useChatRealtime';
import { useOrgStore } from '@/store/useOrgStore';
import { useStickerStore } from '@/store/useStickerStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useCallStore } from '@/store/useCallStore';
import { useEncryption } from '@/hooks/useEncryption';
import { AnimatedBackground } from '@/components/ui/AnimatedBackground';
import { analyzeSentiment, type ChatSentiment } from '@/utils/sentiment';
import * as Haptics from 'expo-haptics';
import { useScreenshotProtection } from '@/hooks/useScreenshotProtection';
import { platformAlert } from '@/lib/platformAlert';
import { supabase } from '@/lib/supabase';
import { translateText } from '@/utils/translation';
import { WallpaperPicker } from '@/components/ui/WallpaperPicker';
import { UserProfileSheet } from '@/components/ui/UserProfileSheet';
import { useResponsive } from '@/hooks/useResponsive';

type ForwardMessageOutcome = 'sent' | 'queued';

// ------------------------------------------------------------
// Day separators — compact day headers in the chat flow
// ------------------------------------------------------------

function pluralizeChats(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return 'чат';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'чата';
  return 'чатов';
}

function isSameDay(a: string, b: string): boolean {
  const da = new Date(a);
  const db = new Date(b);
  if (Number.isNaN(da.getTime()) || Number.isNaN(db.getTime())) return true;
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

const MONTHS_RU = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];

function formatDayLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round((today.getTime() - target.getTime()) / 86_400_000);
  if (diffDays === 0) return 'Сегодня';
  if (diffDays === 1) return 'Вчера';
  const yearSuffix = date.getFullYear() !== now.getFullYear() ? ` ${date.getFullYear()}` : '';
  return `${date.getDate()} ${MONTHS_RU[date.getMonth()]}${yearSuffix}`;
}

function DayDivider({ iso, colors }: { iso: string; colors: { textTertiary: string } }) {
  const label = formatDayLabel(iso);
  if (!label) return null;
  return (
    <View accessibilityRole="header" accessibilityLabel={`Сообщения за день: ${label}`} style={styles.dayDivider}>
      <Text style={[styles.dayDividerText, { color: colors.textTertiary }]}>{label}</Text>
    </View>
  );
}

interface MessageRowProps {
  message: Message;
  previousMessage?: Message;
  nextMessage?: Message;
  isOwn: boolean;
  isGroup: boolean;
  isChannel: boolean;
  senderName?: string;
  senderAvatar?: string;
  isMasked: boolean;
  isSelectionMode: boolean;
  isSelected: boolean;
  repliedMessage?: Message;
  commentCount: number;
  onPress?: (message: Message) => void;
  onLongPress: (message: Message) => void;
  onSwipeToReply?: (message: Message) => void;
  onRetry: (message: Message) => void;
  onOpenComments: (message: Message) => void;
  onUnlock: (messageId: string) => void;
}

/**
 * A single virtualized message cell. Kept outside the screen component so
 * FlatList can reuse it and React.memo can skip messages whose data, neighbors,
 * selection state and comment count did not change.
 */
const MessageRow = React.memo(function MessageRow({
  message,
  previousMessage,
  nextMessage,
  isOwn,
  isGroup,
  isChannel,
  senderName,
  senderAvatar,
  isMasked,
  isSelectionMode,
  isSelected,
  repliedMessage,
  commentCount,
  onPress,
  onLongPress,
  onSwipeToReply,
  onRetry,
  onOpenComments,
  onUnlock,
}: MessageRowProps) {
  const { colors } = useAppTheme();
  const isGroupEnd = !nextMessage
    || nextMessage.senderId !== message.senderId
    || !isSameDay(message.createdAt, nextMessage.createdAt);
  const showTail = isGroupEnd;
  const showDayDivider = !previousMessage || !isSameDay(previousMessage.createdAt, message.createdAt);

  const wrapGroup = (node: React.ReactNode) => (
    <View style={isGroupEnd && styles.messageGroupEnd}>
      {showDayDivider && <DayDivider iso={message.createdAt} colors={colors} />}
      {node}
      {isChannel && (
        <Pressable
          onPress={() => onOpenComments(message)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Открыть комментарии к посту"
          style={({ pressed }) => [
            styles.channelCommentsLink,
            {
              alignSelf: isOwn ? 'flex-end' : 'flex-start',
              backgroundColor: colors.surfaceSecondary,
              opacity: pressed ? 0.7 : 1,
            },
          ]}
        >
          <Ionicons name="chatbubble-outline" size={12} color={colors.primary} />
          <Text style={[styles.channelCommentsLinkText, { color: colors.primary }]}>
            {`Комментарии (${commentCount})`}
          </Text>
        </Pressable>
      )}
    </View>
  );

  if (message.isLocked || message.unlockAt) {
    return wrapGroup(
      <ChronoMessageBubble
        message={message}
        isOwn={isOwn}
        senderName={senderName}
        senderAvatar={senderAvatar}
        onUnlock={onUnlock}
      />,
    );
  }

  return wrapGroup(
    <MessageBubble
      message={message}
      isOwn={isOwn}
      showTail={showTail}
      isGroup={isGroup}
      senderName={senderName}
      senderAvatar={senderAvatar}
      isMasked={isMasked}
      repliedMessage={repliedMessage}
      isSelected={isSelected}
      onPress={isSelectionMode ? onPress : undefined}
      onLongPress={onLongPress}
      onSwipeToReply={isSelectionMode ? undefined : onSwipeToReply}
      onRetry={onRetry}
    />,
  );
});

export default function ChatRoomScreen() {
  const { id, messageId } = useLocalSearchParams();
  const { colors, isDark } = useAppTheme();
  // Home-индикатор / гестур-бар: нижние шиты не должны подминать последние
  // строки меню под системную полосу.
  const insets = useSafeAreaInsets();
  // На низких экранах (<600) панель SmartReplies + баннеры + ввод вытесняют список.
  const { height: screenHeight } = useWindowDimensions();
  const {
    width,
    showGlobalSidebar,
    showChatListPane,
    showWidgetsPanel,
    chatMaxWidth,
  } = useResponsive();
  const isCompactHeader = width < 420;
  
  // Zustand Store
  const user = useAuthStore((state) => state.user);
  const chats = useChatStore((state) => state.chats);
  const messagesByChat = useChatStore((state) => state.messagesByChat);
  const setStoreMessages = useChatStore((state) => state.setMessages);
  const setChats = useChatStore((state) => state.setChats);
  const addMessage = useChatStore((state) => state.addMessage);
  const sendMessage = useChatStore((state) => state.sendMessage);
  const sendMediaMessage = useChatStore((state) => state.sendMediaMessage);
  const forwardMessage = useChatStore((state) => state.forwardMessage);
  const sendChronoMessage = useChatStore((state) => state.sendChronoMessage);
  const rotateGroupKey = useChatStore((state) => state.rotateGroupKey);
  const deleteMessageForEveryone = useChatStore((state) => state.deleteMessageForEveryone);
  const deleteMessage = useChatStore((state) => state.deleteMessage);
  const retryMessage = useChatStore((state) => state.retryMessage);
  const editMessage = useChatStore((state) => state.editMessage);
  const pinMessage = useChatStore((state) => state.pinMessage);
  const markChatRead = useChatStore((state) => state.markChatRead);
  const setActiveChat = useChatStore((state) => state.setActiveChat);
  const loadOlderMessages = useChatStore((state) => state.loadOlderMessages);
  const subscribeToMessages = useChatStore((state) => state.subscribeToMessages);
  const hasMoreMessages = useChatStore((state) =>
    Boolean(id && state.hasMoreByChat[id as string])
  );
  const olderMessagesLoading = useChatStore((state) =>
    Boolean(id && state.olderLoadingByChat[id as string])
  );
  const fetchChats = useChatStore((state) => state.fetchChats);
  const ensureChat = useChatStore((state) => state.ensureChat);
  const fetchMessages = useChatStore((state) => state.fetchMessages);
  const fetchMessageContext = useChatStore((state) => state.fetchMessageContext);
  const isChatsLoading = useChatStore((state) => state.isChatsLoading);
  const isMessagesLoading = useChatStore((state) =>
    Boolean(id && state.messagesLoadingByChat[id as string])
  );
  const messagesError = useChatStore(
    (state) => (id ? state.messagesErrorByChat[id as string] : null) ?? null
  );
  const sendEncryptedMessage = useChatStore((state) => state.sendEncryptedMessage);

  // Encryption hook
  const { isSupported: encryptionSupported, hasKeys: hasEncryptionKeys } = useEncryption();

  // Find chat details
  const chat = chats.find((c) => c.id === id);
  const otherUser = chat?.participants.find((p) => p.id !== user?.id);
  const isSavedChat = chat?.isSaved === true;
  const name = chat?.isGroup ? chat.groupName : otherUser?.name || chat?.displayName || (isSavedChat ? 'Избранное' : undefined);
  const avatar = chat?.isGroup ? chat.groupAvatar : otherUser?.avatar;
  const isOnline = chat?.isGroup ? false : otherUser?.isOnline;
  const canSeePresence = chat?.isGroup ? false : otherUser?.presenceVisible === true;
  const { othersTyping, notifyTyping } = useChatRealtime(typeof id === 'string' ? id : undefined);
  // Закреп хранится на сервере (chats.pinned_message_id).
  const pinnedMessageId = chat?.pinnedMessageId ?? null;

  const flatListRef = useRef<FlatList<Message>>(null);
  // Keeps the list pinned to the newest message only while the user is at the
  // bottom, so reading history is never interrupted by an incoming message.
  const listAtBottomRef = useRef(true);
  const [isAtBottom, setIsAtBottom] = useState(true);
  // Новая порция сообщений должна докручиваться плавно, а первичная
  // загрузка/подгрузка истории — без анимации, иначе список «прыгает».
  const previousMessageCountRef = useRef(0);
  // Экран в фокусе? Нужно, чтобы не отмечать прочитанным чат, который
  // остался смонтированным под другим экраном или в фоне.
  const isChatFocusedRef = useRef(false);

  const handleListScroll = (event: any) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const distanceFromBottom = contentSize.height - layoutMeasurement.height - contentOffset.y;
    const nextAtBottom = distanceFromBottom <= 80;
    // setState только при пересечении порога — onScroll иначе перерисовывал бы
    // экран на каждом кадре.
    if (listAtBottomRef.current !== nextAtBottom) {
      listAtBottomRef.current = nextAtBottom;
      setIsAtBottom(nextAtBottom);
    }
    // Догружаем историю, когда пользователь докрутил до самого верха.
    if (contentOffset.y < 60 && hasMoreMessages && !olderMessagesLoading) {
      void loadOlderMessages(id as string);
    }
  };

  const handleListContentChange = () => {
    const nextCount = messages.length;
    const shouldAnimate = listAtBottomRef.current
      && previousMessageCountRef.current > 0
      && nextCount > previousMessageCountRef.current;
    if (listAtBottomRef.current) {
      flatListRef.current?.scrollToEnd({ animated: shouldAnimate });
    }
    previousMessageCountRef.current = nextCount;
  };
  
  const [sentiment, setSentiment] = useState<ChatSentiment>('neutral');
  const [isMaskingEnabled, setIsMaskingEnabled] = useState(chat?.isSecret || false);
  const [isStickerMakerVisible, setIsStickerMakerVisible] = useState(false);
  const [isGifPickerVisible, setIsGifPickerVisible] = useState(false);
  const [isVideoNoteVisible, setIsVideoNoteVisible] = useState(false);
  const [isWallpaperPickerVisible, setIsWallpaperPickerVisible] = useState(false);
  const [chatWallpaper, setChatWallpaper] = useState<string | null>(chat?.wallpaper || null);
  const [isProfileVisible, setIsProfileVisible] = useState(false);
  const [isGroupSettingsVisible, setIsGroupSettingsVisible] = useState(false);
  const [contactName, setContactName] = useState<string | null>(null);
  const [isChatLookupLoading, setIsChatLookupLoading] = useState(false);
  // Channel post comment counts, kept local: Message types and the global
  // chat store stay untouched.
  const [channelCommentCounts, setChannelCommentCounts] = useState<Record<string, number>>({});
  const channelCommentCountsRequestRef = useRef(0);

  // New features state
  const [replyingToMessage, setReplyingToMessage] = useState<Message | null>(null);
  const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
  const [taskSourceMessage, setTaskSourceMessage] = useState<Message | null>(null);
  const [reportSourceMessage, setReportSourceMessage] = useState<Message | null>(null);
  const [showEncryptionInfo, setShowEncryptionInfo] = useState(false);
  const contextRequestRef = useRef<string | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [forwardModalVisible, setForwardModalVisible] = useState(false);
  const [messagesToForward, setMessagesToForward] = useState<Message[]>([]);
  const [forwardSelectedChatIds, setForwardSelectedChatIds] = useState<Set<string>>(new Set());
  const [isForwarding, setIsForwarding] = useState(false);
  const [forwardProgress, setForwardProgress] = useState<{ done: number; total: number } | null>(null);
  const forwardInFlightRef = useRef(false);
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedMessageIds, setSelectedMessageIds] = useState<Set<string>>(new Set());
  const [reactionPickerFor, setReactionPickerFor] = useState<Message | null>(null);
  const addReaction = useChatStore((state) => state.addReaction);
  const removeReaction = useChatStore((state) => state.removeReaction);
  const contextMenuModalRef = useRef<BottomSheetModal>(null);
  const updateMessage = useChatStore((state) => state.updateMessage);
  const startCall = useCallStore((state) => state.startCall);

  const messages = messagesByChat[id as string] || [];
  const currentParticipant = chat?.participants.find((participant) => participant.id === user?.id);
  // If the persisted cache predates role hydration, let the server decide;
  // a known non-admin is blocked immediately for a clearer UX.
  const canSendToChat = !chat?.isGroup || !chat.onlyAdminsCanSend || !currentParticipant || currentParticipant.role === 'admin';
  const deferredSearchText = useDeferredValue(searchText);
  const filteredMessages = useMemo(() => {
    const query = deferredSearchText.trim().toLowerCase();
    return query
      ? messages.filter((message) => message.text?.toLowerCase().includes(query))
      : messages;
  }, [deferredSearchText, messages]);

  const headerStatusText = chat
    ? othersTyping
      ? 'печатает…'
      : isSavedChat
        ? 'Личные заметки'
        : chat.isEncrypted
          ? '🔒 E2E Зашифровано'
          : chat.isChannel
            ? `${chat.participants.length} подписчиков`
            : chat.isGroup
              ? `${chat.participants.length} участников`
              : !canSeePresence
                ? 'активность скрыта'
                : isOnline
                  ? 'В сети'
                  : 'Был(а) недавно'
    : '';

  const headerDisplayName = contactName || name || 'чат';

  const headerInfoLabel = chat
    ? isSavedChat
      ? `Личные заметки. ${headerStatusText}`
      : chat.isChannel
        ? `Канал ${headerDisplayName}. ${headerStatusText}. Открыть канал`
        : chat.isGroup
          ? `Группа ${headerDisplayName}. ${headerStatusText}. Открыть настройки группы`
          : `Профиль ${headerDisplayName}. ${headerStatusText}`
    : 'Информация о чате';

  // Selection mode is not visible to screen readers on its own: announce the
  // mode once and then each change of the selected count, without narrating
  // unrelated updates.
  const selectionAnnouncementRef = useRef({ active: false, count: 0 });
  useEffect(() => {
    const previous = selectionAnnouncementRef.current;
    if (!isSelectionMode) {
      if (previous.active) {
        AccessibilityInfo.announceForAccessibility('Режим выбора закрыт');
      }
      selectionAnnouncementRef.current = { active: false, count: 0 };
      return;
    }
    const count = selectedMessageIds.size;
    if (!previous.active) {
      AccessibilityInfo.announceForAccessibility(`Режим выбора сообщений. Выбрано: ${count}`);
    } else if (previous.count !== count) {
      AccessibilityInfo.announceForAccessibility(`Выбрано сообщений: ${count}`);
    }
    selectionAnnouncementRef.current = { active: true, count };
  }, [isSelectionMode, selectedMessageIds]);

  // One grouped RPC round-trip for every commented post in this channel.
  // Non-commented posts default to 0 so the link can always show "(N)".
  const refreshChannelCommentCounts = useCallback(async () => {
    if (!id || !chat?.isChannel) return;
    const requestId = channelCommentCountsRequestRef.current + 1;
    channelCommentCountsRequestRef.current = requestId;

    try {
      const { data, error } = await supabase.rpc('get_channel_comment_counts', {
        p_chat_id: id as string,
      });
      if (error) throw error;
      if (channelCommentCountsRequestRef.current !== requestId) return;

      const rows = (data || []) as unknown as Array<{
        message_id?: string;
        comment_count?: number | string | null;
      }>;
      const next: Record<string, number> = {};
      const loadedMessages = useChatStore.getState().messagesByChat[id as string] || [];
      for (const message of loadedMessages) {
        next[message.id] = 0;
      }
      for (const row of rows) {
        if (!row?.message_id) continue;
        const count = Number(row.comment_count ?? 0);
        next[row.message_id] = Number.isFinite(count) ? count : 0;
      }
      setChannelCommentCounts(next);
    } catch (error) {
      if (__DEV__) {
        console.warn('[ChannelComments] Failed to load comment counts:', error);
      }
    }
  }, [chat?.isChannel, id]);

  // Refresh when the message list loads/changes...
  useEffect(() => {
    if (!chat?.isChannel) return;
    void refreshChannelCommentCounts();
  }, [chat?.isChannel, id, messages.length, refreshChannelCommentCounts]);

  // ...and whenever the chat regains focus (e.g. returning from the
  // comments screen where a comment was just added).
  useFocusEffect(
    useCallback(() => {
      void refreshChannelCommentCounts();
    }, [refreshChannelCommentCounts]),
  );

  // Load contact name
  useEffect(() => {
    const loadContactName = async () => {
      if (!user || !otherUser?.id || chat?.isGroup) return;
      const { data } = await supabase
        .from('contacts')
        .select('custom_name')
        .eq('user_id', user.id)
        .eq('contact_id', otherUser.id)
        .maybeSingle();
      if (data?.custom_name) setContactName(data.custom_name);
    };
    loadContactName();
  }, [user, otherUser?.id]);

  // Защита от скриншотов в секретных чатах
  useScreenshotProtection(chat?.isSecret || false, () => {
    // Если пользователь сделал скриншот, добавляем системное сообщение
    const alertMsg: Message = {
      id: Date.now().toString(),
      chatId: id as string,
      senderId: 'system',
      type: 'text',
      text: `👀 ${user?.user_metadata?.username || 'Пользователь'} сделал скриншот чата`,
      createdAt: new Date().toISOString(),
      status: 'sent',
    };
    addMessage(id as string, alertMsg);
  });

  // Analyze sentiment on new messages
  useEffect(() => {
    if (messages.length > 0) {
      const newestMsg = messages[messages.length - 1]; // last in ascending array = newest
      if (newestMsg?.text) {
        const newSentiment = analyzeSentiment(newestMsg.text);
        if (newSentiment !== sentiment) {
          setSentiment(newSentiment);
        }
        
        // Haptic Feedback
        if (Platform.OS !== 'web') {
          if (newSentiment === 'urgent') {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
          } else if (newestMsg.senderId !== user?.id) {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          }
        }
      }
    }
  }, [messages[messages.length - 1]?.id]); // Dependency on the newest message ID

  // Bottom Sheet for AI Summary
  const bottomSheetModalRef = useRef<BottomSheetModal>(null);
  // Bottom Sheet for Chrono Message
  const chronoSheetModalRef = useRef<BottomSheetModal>(null);
  const chronoSendingRef = useRef(false);
  const [pendingChronoText, setPendingChronoText] = useState('');
  
  const snapPoints = ['50%'];
  const chronoSnapPoints = ['40%'];

  const handlePresentModalPress = () => {
    bottomSheetModalRef.current?.present();
  };

  const handleChronoLongPress = (text: string) => {
    setPendingChronoText(text);
    chronoSheetModalRef.current?.present();
  };

  const renderBackdrop = (props: any) => (
    <BottomSheetBackdrop {...props} appearsOnIndex={0} disappearsOnIndex={-1} />
  );

  // Подсказки ответов: локальные правила по последнему входящему тексту.
  // Работают офлайн, без внешнего AI; раньше здесь всегда был пустой массив,
  // и панель никогда не показывалась.
  const smartReplies = useMemo(() => {
    const lastIncoming = [...messages]
      .reverse()
      .find((m) => m.senderId !== user?.id && m.type === 'text' && m.text.trim().length > 0);
    if (!lastIncoming) return [];

    const text = lastIncoming.text.trim();
    const lower = text.toLowerCase();
    const has = (words: string[]) => words.some((w) => lower.includes(w));

    if (text.endsWith('?')) return ['Да', 'Нет', 'Может быть'];
    if (has(['привет', 'здравствуй', 'добрый день', 'добрый вечер', 'доброе утро', 'hello'])) {
      return ['Привет!', 'Привет 👋', 'Как дела?'];
    }
    if (has(['спасибо', 'благодар', 'thanks'])) return ['Пожалуйста!', 'Рад помочь', 'Обращайся'];
    if (has(['когда', 'во сколько', 'встрет', 'позвон', 'напиш', 'отправ'])) {
      return ['Сейчас', 'Через час', 'Давай завтра'];
    }
    if (has(['го ', 'пойдём', 'пойдем', 'собираемся', 'куда'])) return ['Да, го', 'Давай', 'Договорились'];
    return ['Ок', 'Понял', 'Спасибо 👍'];
  }, [messages, user?.id]);

  // Initialize messages — always refresh to get latest from server
  useEffect(() => {
    if (id) {
      fetchMessages(id as string);
    }
  }, [id]);

  const targetMessageId = typeof messageId === 'string' ? messageId : null;
  useEffect(() => {
    if (!targetMessageId || !id) return;
    const index = messages.findIndex((message) => message.id === targetMessageId);
    if (index >= 0) {
      const timer = setTimeout(() => {
        flatListRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.4 });
      }, 350);
      return () => clearTimeout(timer);
    }
    if (contextRequestRef.current === targetMessageId) return;
    contextRequestRef.current = targetMessageId;
    void fetchMessageContext(id as string, targetMessageId).then(() => {
      setTimeout(() => {
        const list = useChatStore.getState().messagesByChat[id as string] || [];
        const nextIndex = list.findIndex((message) => message.id === targetMessageId);
        if (nextIndex >= 0) {
          flatListRef.current?.scrollToIndex({ index: nextIndex, animated: true, viewPosition: 0.4 });
        }
      }, 250);
    });
  }, [targetMessageId, messages.length, id, fetchMessageContext]);

  // Deep link / push notification may point to a chat that is not in the
  // cached list yet (cold start, legacy duplicate DM). Load it by id instead
  // of flashing "Чат не найден".
  useEffect(() => {
    if (!id || chat || isChatsLoading) return undefined;
    let cancelled = false;
    setIsChatLookupLoading(true);
    void ensureChat(id as string).finally(() => {
      if (!cancelled) setIsChatLookupLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [chat, ensureChat, id, isChatsLoading]);

  // Realtime-подписка нужна и на этом экране: при прямом открытии чата
  // вкладка со списком чатов может быть ещё не смонтирована.
  useEffect(() => {
    if (!id) return;
    subscribeToMessages();
  }, [id, subscribeToMessages]);

  // Отметка прочтения: только когда экран реально в фокусе. При уходе
  // сообщаем store, что активного чата нет — бейджи снова начнут расти.
  useFocusEffect(
    useCallback(() => {
      if (!id) return undefined;
      isChatFocusedRef.current = true;
      setActiveChat(id as string);
      void markChatRead(id as string);
      return () => {
        isChatFocusedRef.current = false;
        setActiveChat(null);
      };
    }, [id, markChatRead, setActiveChat]),
  );

  // В фоне чат не считается активным (иначе realtime-сообщения не поднимают
  // бейдж, а mark_chat_read бесконечно сдвигает last_read_at). При возврате
  // восстанавливаем активность и догружаем пропущенное.
  useEffect(() => {
    if (!id) return undefined;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        if (isChatFocusedRef.current) {
          setActiveChat(id as string);
          void markChatRead(id as string);
          void fetchMessages(id as string);
        }
      } else {
        setActiveChat(null);
      }
    });
    return () => subscription.remove();
  }, [fetchMessages, id, markChatRead, setActiveChat]);

  // Новое сообщение в открытом чате — сразу отмечаем прочитанным.
  useEffect(() => {
    if (id && isChatFocusedRef.current) {
      void markChatRead(id as string);
    }
  }, [id, messages.length, markChatRead]);

  const selectedMessages = messages.filter((message) => selectedMessageIds.has(message.id));

  const enterSelectionMode = (message: Message) => {
    setIsSelectionMode(true);
    setSelectedMessageIds(new Set([message.id]));
    contextMenuModalRef.current?.dismiss();
  };

  const exitSelectionMode = () => {
    setIsSelectionMode(false);
    setSelectedMessageIds(new Set());
  };

  const toggleSelectedMessage = useCallback((message: Message) => {
    setSelectedMessageIds((previous) => {
      const next = new Set(previous);
      if (next.has(message.id)) next.delete(message.id);
      else next.add(message.id);
      return next;
    });
  }, []);

  const openForwardModal = (messagesToSend: Message[]) => {
    if (messagesToSend.length === 0) return;
    setMessagesToForward(messagesToSend);
    setForwardSelectedChatIds(new Set());
    setIsForwarding(false);
    setForwardProgress(null);
    setForwardModalVisible(true);
  };

  const closeForwardModal = () => {
    setForwardModalVisible(false);
    setMessagesToForward([]);
    setForwardSelectedChatIds(new Set());
    setIsForwarding(false);
    setForwardProgress(null);
  };

  const toggleForwardChat = (targetChatId: string) => {
    if (forwardInFlightRef.current) return;
    setForwardSelectedChatIds((previous) => {
      const next = new Set(previous);
      if (next.has(targetChatId)) next.delete(targetChatId);
      else next.add(targetChatId);
      return next;
    });
  };

  const handleForwardSelected = () => {
    if (selectedMessages.length === 0) return;
    openForwardModal(selectedMessages);
  };

  const handleDeleteSelected = () => {
    if (selectedMessages.length === 0 || !user) return;
    platformAlert(
      'Удалить сообщения',
      `Удалить ${selectedMessages.length} сообщений? Свои сообщения удалятся для всех участников.`,
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: async () => {
            for (const message of selectedMessages) {
              if (message.senderId === user.id) {
                await deleteMessageForEveryone(id as string, message.id);
              } else {
                deleteMessage(id as string, message.id);
              }
            }
            exitSelectionMode();
          },
        },
      ],
    );
  };

  const handleSend = async (text: string) => {
    if (!user) return;
    if (!canSendToChat) {
      platformAlert('Сообщения ограничены', 'В этой группе писать могут только администраторы.');
      return;
    }

    // Зашифрованный чат нельзя молча отправить открытым текстом: если ключей
    // нет (новое устройство, очистка данных), блокируем отправку.
    if (chat?.isEncrypted && !hasEncryptionKeys) {
      platformAlert(
        'Шифрование недоступно',
        'На этом устройстве нет ключей шифрования. Сообщение не отправлено, чтобы не раскрыть текст.',
      );
      return;
    }

    const result = chat?.isEncrypted
      ? await sendEncryptedMessage(id as string, text, replyingToMessage?.id)
      : await sendMessage(id as string, text, replyingToMessage?.id);

    if (result?.status === 'failed') {
      platformAlert('Сообщение не отправлено', result.error || 'Проверьте соединение и попробуйте ещё раз.');
    }

    // Scroll to bottom
    setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: true });
    }, 100);
    
    setReplyingToMessage(null);
  };

  const callChatAssistant = async (prompt: string) => {
    const { data, error } = await supabase.functions.invoke('ai-chat', {
      body: { prompt, workspaceId: useOrgStore.getState().activeWorkspaceId },
    });
    if (error) throw error;
    return data?.text || null;
  };

  const handleChatSummary = async () => {
    const textMessages = messages.filter((message) => message.type === 'text' && message.text?.trim()).slice(-40);
    if (textMessages.length === 0) {
      platformAlert('Сводка чата', 'В чате пока нет текстовых сообщений.');
      bottomSheetModalRef.current?.dismiss();
      return;
    }

    try {
      const transcript = textMessages.map((message) => `${message.senderId === user?.id ? 'Я' : 'Собеседник'}: ${message.text}`).join('\n');
      const aiSummary = await callChatAssistant(
        `Ты помощник мессенджера. Кратко на русском суммируй переписку ниже: главные темы, решения и следующие шаги. Не выдумывай факты.\n\n${transcript}`
      );
      const localSummary = `Сообщений: ${textMessages.length}. Последнее: ${textMessages[textMessages.length - 1].text}`;
      platformAlert('Сводка чата', aiSummary || localSummary);
    } catch (error: any) {
      if (__DEV__) console.warn('Chat summary failed:', error);
      platformAlert('Сводка чата', `Не удалось подключить AI.\n\nЛокальная сводка:\nСообщений: ${textMessages.length}\nПоследнее: ${textMessages[textMessages.length - 1].text}`);
    } finally {
      bottomSheetModalRef.current?.dismiss();
    }
  };

  const handleTranslateLatest = async () => {
    const latestIncoming = [...messages].reverse().find((message) => message.senderId !== user?.id && message.type === 'text' && message.text?.trim());
    if (!latestIncoming) {
      platformAlert('Перевод', 'Нет входящего текстового сообщения для перевода.');
      bottomSheetModalRef.current?.dismiss();
      return;
    }
    try {
      const translated = await translateText(latestIncoming.text, 'en');
      updateMessage(id as string, latestIncoming.id, { translatedText: translated });
      platformAlert('Перевод готов', translated);
    } catch (error: any) {
      platformAlert('Перевод недоступен', error?.message || 'Проверьте Edge Function ai-chat и server-side AI key.');
    } finally {
      bottomSheetModalRef.current?.dismiss();
    }
  };

  const handleImproveLatest = async () => {
    const latestOwn = [...messages].reverse().find((message) => message.senderId === user?.id && message.type === 'text' && message.text?.trim());
    if (!latestOwn) {
      platformAlert('Улучшение текста', 'Нет отправленного текстового сообщения для улучшения.');
      bottomSheetModalRef.current?.dismiss();
      return;
    }
    try {
      const improved = await callChatAssistant(
        `Улучши стиль, ясность и пунктуацию текста ниже, сохранив смысл. Верни только готовый вариант на русском языке:\n\n${latestOwn.text}`
      );
      if (!improved) throw new Error('AI не вернул результат.');
      await Clipboard.setStringAsync(improved);
      platformAlert('Текст улучшен', 'Готовый вариант скопирован в буфер обмена.');
    } catch (error: any) {
      platformAlert('Улучшение недоступно', error?.message || 'Проверьте Edge Function ai-chat и server-side AI key.');
    } finally {
      bottomSheetModalRef.current?.dismiss();
    }
  };

  const handleSendImage = async (uri: string, messageType: 'image' | 'sticker' = 'image') => {
    if (!user) return;
    if (!canSendToChat) {
      platformAlert('Сообщения ограничены', 'В этой группе отправлять вложения могут только администраторы.');
      return;
    }
    const replyTo = replyingToMessage?.id;
    setIsStickerMakerVisible(false);
    setReplyingToMessage(null);

    const result = await sendMediaMessage({
      chatId: id as string,      workspaceId: useOrgStore.getState().activeWorkspaceId || undefined,
      uri,
      fileName: `${messageType}_${Date.now()}.png`,
      mimeType: 'image/png',
      type: messageType,
      metadata: replyTo ? { replyTo } : {},
    });
    if (result.status === 'failed') {
      platformAlert('Ошибка отправки', result.error || 'Не удалось отправить изображение.');
    } else if (result.status === 'queued') {
      platformAlert('Ожидает сети', 'Изображение добавлено в очередь и отправится автоматически после восстановления соединения.');
    }

    setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: true });
    }, 100);
  };

  const addStickerToLibrary = useStickerStore((state) => state.addSticker);

  const handleSendSticker = (uri: string) => {
    // Свои и полученные стикеры автоматически попадают в личную библиотеку:
    // повторно искать их в чате не нужно.
    void addStickerToLibrary(uri);
    return handleSendImage(uri, 'sticker');
  };

  const handleSendFile = async (uri: string, name: string, mimeType?: string, size?: number) => {
    if (!user) return;
    if (!canSendToChat) {
      platformAlert('Сообщения ограничены', 'В этой группе отправлять файлы могут только администраторы.');
      return;
    }

    const replyTo = replyingToMessage?.id;
    const metadata = { name, mimeType: mimeType || 'application/octet-stream', size: size || 0, ...(replyTo ? { replyTo } : {}) };
    setReplyingToMessage(null);

    const safeName = name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-100) || `file_${Date.now()}`;
    const result = await sendMediaMessage({
      chatId: id as string,      workspaceId: useOrgStore.getState().activeWorkspaceId || undefined,
      uri,
      fileName: `${Date.now()}_${safeName}`,
      mimeType: metadata.mimeType,
      type: 'file',
      metadata,
    });
    if (result.status === 'failed') {
      platformAlert('Ошибка отправки файла', result.error || 'Проверьте соединение и разрешения к хранилищу.');
    } else if (result.status === 'queued') {
      platformAlert('Ожидает сети', 'Файл добавлен в очередь и отправится автоматически после восстановления соединения.');
    }
  };

  const handleSendAudio = async (uri: string, duration: number) => {
    if (!user) return;
    if (!canSendToChat) {
      platformAlert('Сообщения ограничены', 'В этой группе отправлять голосовые могут только администраторы.');
      return;
    }
    const replyTo = replyingToMessage?.id;
    setReplyingToMessage(null);

    // Browser MediaRecorder returns a blob URL without an extension, so use
    // the platform to preserve the actual WebM container and MIME type.
    const isWebRecording = Platform.OS === 'web' || uri.toLowerCase().includes('.webm');
    const result = await sendMediaMessage({
      chatId: id as string,      workspaceId: useOrgStore.getState().activeWorkspaceId || undefined,
      uri,
      fileName: `voice_${Date.now()}${isWebRecording ? '.webm' : '.m4a'}`,
      mimeType: isWebRecording ? 'audio/webm' : 'audio/mp4',
      type: 'voice',
      metadata: { duration, ...(replyTo ? { replyTo } : {}) },
    });
    if (result.status === 'failed') {
      platformAlert('Ошибка отправки', result.error || 'Не удалось отправить голосовое сообщение. Проверьте соединение и попробуйте ещё раз.');
    } else if (result.status === 'queued') {
      platformAlert('Ожидает сети', 'Голосовое добавлено в очередь и отправится автоматически после восстановления соединения.');
    }

    setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: true });
    }, 100);
  };

  const handleSendVideoNote = async (uri: string, duration: number) => {
    if (!user) return;
    if (!canSendToChat) {
      platformAlert('Сообщения ограничены', 'В этой группе отправлять видеосообщения могут только администраторы.');
      return;
    }

    const replyTo = replyingToMessage?.id;
    setReplyingToMessage(null);
    const result = await sendMediaMessage({
      chatId: id as string,      workspaceId: useOrgStore.getState().activeWorkspaceId || undefined,
      uri,
      fileName: `video_note_${Date.now()}.mp4`,
      mimeType: 'video/mp4',
      type: 'video',
      metadata: { duration, isVideoNote: true, ...(replyTo ? { replyTo } : {}) },
    });
    if (result.status === 'failed') {
      platformAlert('Ошибка отправки', result.error || 'Не удалось отправить видеосообщение.');
    } else if (result.status === 'queued') {
      platformAlert('Ожидает сети', 'Видеосообщение добавлено в очередь и отправится после восстановления соединения.');
    }
  };

  const handleSendGif = async (gifUrl: string) => {
    if (!user) return;
    if (!canSendToChat) {
      platformAlert('Сообщения ограничены', 'В этой группе отправлять GIF могут только администраторы.');
      return;
    }
    const replyTo = replyingToMessage?.id;
    setIsGifPickerVisible(false);
    setReplyingToMessage(null);

    const result = await sendMediaMessage({
      chatId: id as string,      workspaceId: useOrgStore.getState().activeWorkspaceId || undefined,
      uri: gifUrl,
      fileName: `gif_${Date.now()}.gif`,
      mimeType: 'image/gif',
      type: 'gif',
      text: gifUrl,
      metadata: replyTo ? { replyTo } : {},
    });
    if (result.status === 'failed') {
      platformAlert('Ошибка отправки GIF', result.error || 'Не удалось отправить GIF.');
    } else if (result.status === 'queued') {
      platformAlert('Ожидает сети', 'GIF добавлен в очередь и отправится автоматически после восстановления соединения.');
    }

    setTimeout(() => {
      flatListRef.current?.scrollToEnd({ animated: true });
    }, 100);
  };

  const handleRetryMessage = useCallback(async (message: Message) => {
    const result = await retryMessage(id as string, message.id);
    if (result.status === 'failed') {
      platformAlert('Повторная отправка не удалась', result.error || 'Данные для повтора больше недоступны.');
    } else if (result.status === 'queued') {
      platformAlert('Ожидает сети', 'Сообщение снова добавлено в очередь и отправится после восстановления соединения.');
    }
  }, [id, retryMessage]);

  const forwardMessageToChat = async (
    targetChatId: string,
    source: Message,
    options?: { silentQueue?: boolean },
  ): Promise<ForwardMessageOutcome> => {
    const result = await forwardMessage(targetChatId, source);
    if (result.status === 'failed') {
      throw new Error(result.error || 'Не удалось переслать сообщение.');
    }
    if (result.status === 'queued') {
      if (!options?.silentQueue) {
        platformAlert(
          'Ожидает сети',
          'Сообщение добавлено в очередь и будет переслано после восстановления соединения.',
        );
      }
      return 'queued';
    }
    return 'sent';
  };

  const handleForwardToSelectedChats = async () => {
    if (forwardInFlightRef.current) return;
    const targetChats = chats.filter(
      (candidate) => candidate.id !== id && forwardSelectedChatIds.has(candidate.id),
    );
    if (targetChats.length === 0 || messagesToForward.length === 0) return;

    forwardInFlightRef.current = true;
    setIsForwarding(true);
    setForwardProgress({ done: 0, total: targetChats.length });

    const total = targetChats.length * messagesToForward.length;
    let failed = 0;
    let queued = 0;
    let completedTargets = 0;
    const failuresByTarget = new Map<string, { name: string; errors: Set<string> }>();

    try {
      for (const target of targetChats) {
        const otherParticipant = target.participants.find((participant) => participant.id !== user?.id);
        const targetName = (target.isGroup ? target.groupName : otherParticipant?.name)
          || target.displayName
          || 'Чат';

        for (const message of messagesToForward) {
          try {
            const outcome = await forwardMessageToChat(target.id, message, { silentQueue: true });
            if (outcome === 'queued') {
              queued += 1;
            }
          } catch (error: any) {
            failed += 1;
            const entry = failuresByTarget.get(target.id) ?? { name: targetName, errors: new Set<string>() };
            entry.errors.add(error?.message || 'Не удалось переслать сообщение.');
            failuresByTarget.set(target.id, entry);
          }
        }

        completedTargets += 1;
        setForwardProgress({ done: completedTargets, total: targetChats.length });
      }
    } finally {
      forwardInFlightRef.current = false;
      closeForwardModal();

      const sent = total - failed - queued;
      const summary: string[] = [`Отправлено: ${sent} из ${total}.`];
      if (queued > 0) summary.push(`В очереди из-за отсутствия сети: ${queued}.`);
      if (failed > 0) {
        summary.push(`Не удалось переслать: ${failed}.`);
        const lines = Array.from(failuresByTarget.values()).slice(0, 4).map(({ name, errors }) => {
          const details = Array.from(errors).slice(0, 2).join('; ');
          return `• ${name}: ${details}`;
        });
        if (failuresByTarget.size > 4) lines.push(`• …и ещё ${failuresByTarget.size - 4}`);
        summary.push(...lines);
        platformAlert('Пересылка завершена с ошибками', summary.join('\n'));
      } else if (queued > 0) {
        platformAlert('Ожидает сети', summary.join('\n'));
      }
    }
  };

  const handleSendChrono = async (minutesFromNow: number) => {
    if (!user || !pendingChronoText) return;
    if (chronoSendingRef.current) return;
    if (!canSendToChat) {
      platformAlert('Сообщения ограничены', 'В этой группе отправлять капсулы могут только администраторы.');
      chronoSheetModalRef.current?.dismiss();
      return;
    }

    chronoSendingRef.current = true;
    try {
      const unlockAt = new Date(Date.now() + minutesFromNow * 60000).toISOString();
      const result = await sendChronoMessage(id as string, pendingChronoText, unlockAt);

      if (result.status === 'failed') {
        platformAlert('Ошибка', result.error || 'Не удалось сохранить капсулу времени.');
        return;
      }
      if (result.status === 'queued') {
        platformAlert('Ожидает сети', 'Капсула сохранена локально и отправится автоматически.');
      }

      chronoSheetModalRef.current?.dismiss();
      setPendingChronoText('');
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 100);
    } finally {
      chronoSendingRef.current = false;
    }
  };

  const handleStartCall = async (type: 'voice' | 'video') => {
    if (isSavedChat) return;
    // The chat screen can stay mounted underneath the call screen. Modal sheets
    // rendered from it must be closed explicitly, otherwise they float above
    // the call UI and hide the controls.
    bottomSheetModalRef.current?.dismiss();
    chronoSheetModalRef.current?.dismiss();
    setIsProfileVisible(false);
    setIsGroupSettingsVisible(false);
    setIsSearchOpen(false);

    try {
      const callId = await startCall(id as string, type);
      const activeCall = useCallStore.getState().activeCall;
      if (activeCall) {
        router.push({
          pathname: '/call/[id]',
          params: {
            id: id as string,
            callerName: name || '',
            isVideo: type === 'video' ? 'true' : 'false',
            callId: activeCall.id,
            roomName: activeCall.roomName || `call-${activeCall.id}`,
          },
        });
      }
    } catch (err: any) {
      platformAlert('Ошибка', err.message || 'Не удалось начать звонок');
    }
  };

  const handleWallpaperSelect = async (url: string | null) => {
    setChatWallpaper(url);
    // Save to database
    try {
      await supabase
        .from('chats')
        .update({ wallpaper_url: url })
        .eq('id', id as string);
    } catch (err) {
      if (__DEV__) console.error('Failed to save wallpaper:', err);
    }
  };

  const isCurrentUserGroupAdmin = Boolean(
    chat?.isGroup && user?.id && chat.participants.some((participant) => participant.id === user.id && participant.role === 'admin')
  );
  const groupInviteLink = id ? Linking.createURL(`/join/${id}`) : undefined;

  const handleUpdateGroupSettings = async (settings: { name?: string; description?: string; onlyAdminsCanSend: boolean }) => {
    if (!chat || !user || !isCurrentUserGroupAdmin) return;
    const updatePayload: Record<string, unknown> = {
      settings: { onlyAdminsCanSend: settings.onlyAdminsCanSend },
    };
    if (settings.name !== undefined) updatePayload.name = settings.name.trim();
    if (settings.description !== undefined) updatePayload.description = settings.description.trim() || null;

    const { error } = await supabase.from('chats').update(updatePayload).eq('id', chat.id);
    if (error) {
      platformAlert('Ошибка', error.message || 'Не удалось сохранить настройки группы.');
      return;
    }
    setChats(chats.map((item) => item.id === chat.id ? {
      ...item,
      groupName: settings.name !== undefined ? settings.name.trim() : item.groupName,
      displayName: settings.name !== undefined ? settings.name.trim() : item.displayName,
      groupDescription: settings.description !== undefined ? settings.description.trim() : item.groupDescription,
      onlyAdminsCanSend: settings.onlyAdminsCanSend,
    } : item));
    platformAlert('Готово', 'Настройки группы сохранены.');
  };

  const handleChangeMemberRole = async (memberId: string, role: 'admin' | 'member') => {
    if (!chat || !isCurrentUserGroupAdmin) return;
    const { error } = await supabase
      .from('chat_participants')
      .update({ role })
      .eq('chat_id', chat.id)
      .eq('user_id', memberId);
    if (error) {
      platformAlert('Ошибка', 'Не удалось изменить роль участника.');
      return;
    }
    await fetchChats();
  };

  const handleKickMember = async (memberId: string) => {
    if (!chat || !isCurrentUserGroupAdmin) return;
    const { error } = await supabase
      .from('chat_participants')
      .delete()
      .eq('chat_id', chat.id)
      .eq('user_id', memberId);
    if (error) {
      platformAlert('Ошибка', 'Не удалось удалить участника.');
      return;
    }
    await fetchChats();
    if (chat.isEncrypted) void rotateGroupKey(chat.id);
  };

  const handleLeaveGroup = async () => {
    if (!chat || !user) return;
    const { error } = await supabase
      .from('chat_participants')
      .delete()
      .eq('chat_id', chat.id)
      .eq('user_id', user.id);
    if (error) {
      platformAlert('Ошибка', 'Не удалось покинуть группу.');
      return;
    }
    setIsGroupSettingsVisible(false);
    await fetchChats();
    router.replace('/(tabs)/chats');
  };

  const handleInviteMember = async () => {
    if (!groupInviteLink) return;
    await Clipboard.setStringAsync(groupInviteLink);
    platformAlert('Ссылка скопирована', 'Отправьте её участнику, которого хотите пригласить в группу.');
  };

  const handleOpenMedia = () => {
    if (!id) return;
    setIsGroupSettingsVisible(false);
    router.push(`/chat/media/${id}` as any);
  };

  const openChannelComments = useCallback((message: Message) => {
    if (!chat?.isChannel || !chat.id) return;
    contextMenuModalRef.current?.dismiss();
    router.push({
      pathname: '/channel/comments/[messageId]' as any,
      params: { messageId: message.id, chatId: chat.id },
    });
  }, [chat?.id, chat?.isChannel]);

  const handleMessageLongPress = useCallback((message: Message) => {
    if (isSelectionMode) {
      toggleSelectedMessage(message);
      return;
    }
    setSelectedMessage(message);
    contextMenuModalRef.current?.present();
  }, [isSelectionMode, toggleSelectedMessage]);

  const handleSwipeToReply = useCallback((message: Message) => {
    setReplyingToMessage(message);
  }, []);

  const handleUnlockChronoMessage = useCallback((messageId: string) => {
    const currentMessages = useChatStore.getState().messagesByChat[id as string] || [];
    setStoreMessages(
      id as string,
      currentMessages.map((message) => message.id === messageId ? { ...message, isLocked: false } : message),
    );
    if (messageId.startsWith('temp-')) return;
    void supabase
      .from('messages')
      .update({ is_locked: false })
      .eq('id', messageId)
      .then(({ error }) => {
        if (error && __DEV__) console.warn('Failed to persist chrono unlock:', error);
      });
  }, [id, setStoreMessages]);

  const renderMessageItem = useCallback(({ item, index }: { item: Message; index: number }) => {
    const senderUser = chat?.participants.find((participant) => participant.id === item.senderId);
    return (
      <MessageRow
        message={item}
        previousMessage={filteredMessages[index - 1]}
        nextMessage={filteredMessages[index + 1]}
        isOwn={item.senderId === user?.id}
        isGroup={Boolean(chat?.isGroup)}
        isChannel={Boolean(chat?.isChannel)}
        senderName={senderUser?.name}
        senderAvatar={senderUser?.avatar}
        isMasked={isMaskingEnabled}
        isSelectionMode={isSelectionMode}
        isSelected={selectedMessageIds.has(item.id)}
        repliedMessage={item.replyTo ? messages.find((message) => message.id === item.replyTo) : undefined}
        commentCount={channelCommentCounts[item.id] ?? 0}
        onPress={isSelectionMode ? toggleSelectedMessage : undefined}
        onLongPress={handleMessageLongPress}
        onSwipeToReply={isSelectionMode ? undefined : handleSwipeToReply}
        onRetry={handleRetryMessage}
        onOpenComments={openChannelComments}
        onUnlock={handleUnlockChronoMessage}
      />
    );
  }, [
    channelCommentCounts,
    chat?.isChannel,
    chat?.isGroup,
    chat?.participants,
    filteredMessages,
    handleMessageLongPress,
    handleRetryMessage,
    handleSwipeToReply,
    handleUnlockChronoMessage,
    isMaskingEnabled,
    isSelectionMode,
    messages,
    openChannelComments,
    selectedMessageIds,
    toggleSelectedMessage,
    user?.id,
  ]);

  if (!chat) {
    // Список чатов ещё грузится (или чат догружается по deep link) —
    // не показываем «Чат не найден» слишком рано.
    if (isChatsLoading || isChatLookupLoading) {
      return (
        <View style={[styles.container, { backgroundColor: isDark ? '#000000' : '#F5F5F5' }]}>
          <SafeAreaView style={{ flex: 1 }}>
            <View style={styles.header}>
              <Pressable
                onPress={() => router.back()}
                style={styles.backButton}
                accessibilityRole="button"
                accessibilityLabel="Назад"
                hitSlop={8}
              >
                <Ionicons name="chevron-back" size={28} color={colors.primary} />
              </Pressable>
            </View>
            <View style={styles.emptyContainer}>
              <ActivityIndicator color={colors.primary} />
              <Text style={{ color: colors.textSecondary, marginTop: 12 }}>Загружаем чат…</Text>
            </View>
          </SafeAreaView>
        </View>
      );
    }
    if (chats.length === 0) {
      // Ни чатов, ни ошибки загрузки — чат действительно недоступен.
      return (
        <View style={[styles.container, { backgroundColor: isDark ? '#000000' : '#F5F5F5' }]}>
          <SafeAreaView style={{ flex: 1 }}>
            <View style={styles.header}>
              <Pressable
                onPress={() => router.back()}
                style={styles.backButton}
                accessibilityRole="button"
                accessibilityLabel="Назад"
                hitSlop={8}
              >
                <Ionicons name="chevron-back" size={28} color={colors.primary} />
              </Pressable>
            </View>
            <View style={styles.emptyContainer}>
              <Text style={{ color: colors.text }}>Чат не найден</Text>
              <Pressable
                onPress={() => fetchChats()}
                style={{ marginTop: 16, backgroundColor: colors.primary, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 10 }}
                accessibilityRole="button"
                accessibilityLabel="Повторить загрузку чатов"
              >
                <Text style={{ color: colors.onPrimary, fontWeight: '600' }}>Повторить</Text>
              </Pressable>
            </View>
          </SafeAreaView>
        </View>
      );
    }
    return (
      <View style={[styles.container, { backgroundColor: isDark ? '#000000' : '#F5F5F5' }]}>
        <SafeAreaView style={{ flex: 1 }}>
          <View style={styles.header}>
            <Pressable onPress={() => router.back()} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Назад" hitSlop={8}>
              <Ionicons name="chevron-back" size={28} color={colors.primary} />
            </Pressable>
          </View>
          <View style={styles.emptyContainer}>
            <Text style={{ color: colors.text }}>Чат не найден</Text>
          </View>
        </SafeAreaView>
      </View>
    );
  }

  return (
    <ScreenTransition>
    <View style={[styles.container, { backgroundColor: chatWallpaper ? 'transparent' : (isDark ? '#17212B' : '#F5F5F5') }]}>
      {/* Wallpaper Background */}
      {chatWallpaper && (
        <Image
          source={{ uri: chatWallpaper }}
          style={styles.wallpaperBackground}
          contentFit="cover"
          cachePolicy="memory-disk"
        />
      )}
      <SafeAreaView style={{ flex: 1 }}>
        <View style={{ flex: 1, flexDirection: 'row' }}>
        {showGlobalSidebar && <GlobalSidebar />}
        {showChatListPane && <ChatListColumn />}
        
        <View style={[styles.chatColumn, showChatListPane && styles.chatColumnDesktop]}>
        <KeyboardAvoidingView
          style={[
            styles.keyboardView,
            showChatListPane && { maxWidth: chatMaxWidth, width: '100%' },
          ]}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
        >
          {/* Header */}
        <GlassSurface style={[
          styles.header, 
          { borderBottomColor: colors.border },
          chat.isSecret ? { backgroundColor: '#1A1A1A' } : { backgroundColor: colors.surface }
        ]} intensity={20}>
          <Pressable
            onPress={() => router.back()}
            style={styles.backButton}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Назад"
          >
            <Ionicons name="chevron-back" size={26} color={chat.isSecret ? '#FF3B30' : colors.primary} />
          </Pressable>
          
          <Pressable
            style={styles.headerInfo}
            onPress={() => {
              if (isSavedChat) return;
              if (chat.isChannel) {
                router.push(`/channel/${chat.id}` as any);
                return;
              }
              chat.isGroup ? setIsGroupSettingsVisible(true) : setIsProfileVisible(true);
            }}
            accessibilityRole="button"
            accessibilityLabel={headerInfoLabel}
            accessibilityHint={isSavedChat ? undefined : chat.isChannel ? 'Открывает канал' : chat.isGroup ? 'Открывает настройки группы' : 'Открывает профиль собеседника'}
            accessibilityState={{ disabled: isSavedChat }}
            accessibilityLiveRegion="polite"
            disabled={isSavedChat}
          >
            <Avatar uri={avatar} name={name || ''} size="sm" />
            <View style={styles.headerTextContainer}>
              <View style={styles.headerNameRow}>
                {chat.isChannel && <Ionicons name="megaphone" size={13} color={colors.primary} />}
                {(chat.isSecret || chat.isEncrypted) && <Ionicons name="lock-closed" size={12} color={chat.isSecret ? '#FF3B30' : '#22C55E'} />}
                <Text style={[styles.headerName, { color: chat.isSecret ? '#FFF' : colors.text }]} numberOfLines={1}>
                  {contactName || name}
                </Text>
                {!chat.isGroup && otherUser?.isPremium && (
                  <Ionicons name="star" size={13} color="#FFD700" />
                )}
              </View>
              <View style={styles.headerStatusRow}>
                {!chat.isGroup && !chat.isEncrypted && !isSavedChat && (
                  <View style={[styles.onlineDot, { backgroundColor: isOnline ? colors.success : colors.textTertiary }]} />
                )}
                <Text
                  style={[styles.headerStatus, { color: othersTyping || isOnline ? colors.primary : colors.textSecondary }]}
                  numberOfLines={1}
                >
                  {headerStatusText}
                </Text>
              </View>
            </View>
          </Pressable>
          
          <View style={[styles.headerActions, isCompactHeader && styles.headerActionsCompact]}>
            {chat.isEncrypted && (
              <Pressable
                style={[styles.headerActionButton, isCompactHeader && styles.headerActionButtonCompact]}
                hitSlop={8}
                onPress={() => setShowEncryptionInfo(true)}
                accessibilityRole="button"
                accessibilityLabel="Информация о шифровании"
              >
                <Ionicons name="shield-checkmark-outline" size={isCompactHeader ? 19 : 21} color={colors.primary} />
              </Pressable>
            )}
            <Pressable
              style={[styles.headerActionButton, isCompactHeader && styles.headerActionButtonCompact]}
              hitSlop={8}
              onPress={() => setIsSearchOpen(!isSearchOpen)}
              accessibilityRole="button"
              accessibilityLabel={isSearchOpen ? 'Закрыть поиск по сообщениям' : 'Поиск по сообщениям'}
              accessibilityState={{ expanded: isSearchOpen }}
            >
              <Ionicons name="search-outline" size={isCompactHeader ? 19 : 21} color={colors.primary} />
            </Pressable>
            {chat.isSecret && (
              <Pressable
                style={[styles.headerActionButton, isCompactHeader && styles.headerActionButtonCompact]}
                hitSlop={8}
                onPress={() => setIsMaskingEnabled(!isMaskingEnabled)}
                accessibilityRole="switch"
                accessibilityLabel="Скрывать содержимое сообщений"
                accessibilityState={{ checked: isMaskingEnabled }}
              >
                <Ionicons name={isMaskingEnabled ? "eye-off" : "eye"} size={isCompactHeader ? 19 : 21} color={isMaskingEnabled ? "#FF3B30" : colors.primary} />
              </Pressable>
            )}
            {!isCompactHeader && (
              <Pressable
                style={styles.headerActionButton}
                hitSlop={8}
                onPress={handlePresentModalPress}
                accessibilityRole="button"
                accessibilityLabel="AI-ассистент чата"
              >
                <Ionicons name="sparkles" size={21} color="#A855F7" />
              </Pressable>
            )}
            {!isSavedChat && !chat.isChannel && (
              <>
                <Pressable
                  style={[styles.headerActionButton, isCompactHeader && styles.headerActionButtonCompact]}
                  hitSlop={8}
                  onPress={() => handleStartCall('voice')}
                  accessibilityRole="button"
                  accessibilityLabel="Позвонить"
                  accessibilityHint="Начинает голосовой звонок"
                >
                  <Ionicons name="call-outline" size={isCompactHeader ? 19 : 21} color={colors.primary} />
                </Pressable>
                <Pressable
                  style={[styles.headerActionButton, isCompactHeader && styles.headerActionButtonCompact]}
                  hitSlop={8}
                  onPress={() => handleStartCall('video')}
                  accessibilityRole="button"
                  accessibilityLabel="Видеозвонок"
                  accessibilityHint="Начинает видеозвонок"
                >
                  <Ionicons name="videocam-outline" size={isCompactHeader ? 19 : 21} color={colors.primary} />
                </Pressable>
              </>
            )}
          </View>
        </GlassSurface>

        {/* Search Bar */}
        {isSearchOpen && (
          <View style={[styles.searchBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Ionicons name="search" size={18} color={colors.textTertiary} />
            <TextInput
              style={[styles.searchInput, { color: colors.text }]}
              placeholder="Поиск по сообщениям..."
              placeholderTextColor={colors.textTertiary}
              value={searchText}
              onChangeText={setSearchText}
              autoFocus
              accessibilityLabel="Поиск по сообщениям"
            />
            <Pressable
              onPress={() => {
                if (searchText) {
                  setSearchText('');
                } else {
                  setIsSearchOpen(false);
                }
              }}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={searchText ? 'Очистить поиск' : 'Закрыть поиск'}
            >
              <Ionicons name="close" size={20} color={colors.textTertiary} />
            </Pressable>
          </View>
        )}

        {isSelectionMode && (
          <View style={[styles.selectionBar, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Pressable
              onPress={exitSelectionMode}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Выйти из режима выбора"
            >
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </Pressable>
            <Text
              style={[styles.selectionCount, { color: colors.text }]}
              accessibilityLabel={`Выбрано сообщений: ${selectedMessageIds.size}`}
            >
              {selectedMessageIds.size} выбрано
            </Text>
            <View style={{ flex: 1 }} />
            <Pressable
              style={[styles.selectionAction, { opacity: selectedMessageIds.size ? 1 : 0.4 }]}
              onPress={handleForwardSelected}
              disabled={selectedMessageIds.size === 0}
              accessibilityRole="button"
              accessibilityLabel={`Переслать выбранные сообщения: ${selectedMessageIds.size}`}
              accessibilityState={{ disabled: selectedMessageIds.size === 0 }}
            >
              <Ionicons name="arrow-redo-outline" size={18} color={colors.primary} />
              <Text style={[styles.selectionActionText, { color: colors.primary }]}>Переслать</Text>
            </Pressable>
            <Pressable
              style={[styles.selectionAction, { opacity: selectedMessageIds.size ? 1 : 0.4 }]}
              onPress={handleDeleteSelected}
              disabled={selectedMessageIds.size === 0}
              accessibilityRole="button"
              accessibilityLabel={`Удалить выбранные сообщения: ${selectedMessageIds.size}`}
              accessibilityState={{ disabled: selectedMessageIds.size === 0 }}
            >
              <Ionicons name="trash-outline" size={18} color="#EF4444" />
              <Text style={[styles.selectionActionText, { color: '#EF4444' }]}>Удалить</Text>
            </Pressable>
          </View>
        )}

        {/* Pinned Message Bar */}
        {pinnedMessageId && (() => {
          const pinned = messages.find(m => m.id === pinnedMessageId);
          if (!pinned) return null;
          return (
            <Pressable
              style={[styles.pinnedBar, { backgroundColor: colors.surface, borderColor: colors.border }]}
              onPress={() => {
                const idx = filteredMessages.findIndex(m => m.id === pinnedMessageId);
                if (idx >= 0 && idx < filteredMessages.length) {
                  flatListRef.current?.scrollToIndex({ index: idx, animated: true });
                }
              }}
              accessibilityRole="button"
              accessibilityLabel={`Закреплённое сообщение: ${pinned.text || 'вложение'}. Перейти к сообщению`}
              accessibilityActions={[{ name: 'unpin', label: 'Открепить сообщение' }]}
              onAccessibilityAction={(event) => {
                if (event.nativeEvent.actionName === 'unpin') {
                  void pinMessage(id as string, null);
                }
              }}
            >
              <Ionicons name="pin" size={16} color={colors.primary} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
              <View style={{ flex: 1, marginLeft: 8 }}>
                <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '700' }}>Закреплённое сообщение</Text>
                <Text style={{ color: colors.text, fontSize: 13 }} numberOfLines={1}>{pinned.text}</Text>
              </View>
              <Pressable
                hitSlop={14}
                onPress={() => { void pinMessage(id as string, null); }}
                accessibilityRole="button"
                accessibilityLabel="Открепить сообщение"
              >
                <Ionicons name="close" size={16} color={colors.textTertiary} />
              </Pressable>
            </Pressable>
          );
        })()}

        {/* Message List */}
        <View style={styles.messageListWrapper}>
        <FlatList
          ref={flatListRef}
          data={filteredMessages}
          keyExtractor={(item) => item.id}
          style={{ flex: 1 }}
          accessibilityLabel="Сообщения чата"
          initialNumToRender={15}
          maxToRenderPerBatch={10}
          windowSize={7}
          updateCellsBatchingPeriod={50}
          removeClippedSubviews={Platform.OS === 'android'}
          scrollEventThrottle={32}
          onScroll={handleListScroll}
          onContentSizeChange={handleListContentChange}
          maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
          ListHeaderComponent={olderMessagesLoading ? (
            <View style={{ paddingVertical: 12, alignItems: 'center' }}>
              <ActivityIndicator size="small" color={colors.primary} />
            </View>
          ) : null}
          onScrollToIndexFailed={(info) => {
            setTimeout(() => {
              flatListRef.current?.scrollToOffset({
                offset: info.averageItemLength * info.index,
                animated: true,
              });
            }, 100);
          }}
          contentContainerStyle={[styles.messageList, showChatListPane && styles.messageListDesktop]}
          showsVerticalScrollIndicator={false}
          keyboardDismissMode="interactive"
          ListEmptyComponent={
            isMessagesLoading ? (
              <View style={{ gap: 12, paddingTop: 8 }}>
                {[0, 1, 2].map((i) => (
                  <View
                    key={i}
                    style={{
                      alignSelf: i % 2 === 0 ? 'flex-start' : 'flex-end',
                      width: i % 2 === 0 ? '68%' : '54%',
                      height: 46,
      borderRadius: 12,
                      backgroundColor: colors.skeleton,
                      opacity: 1 - i * 0.22,
                    }}
                  />
                ))}
                <Text style={{ color: colors.textTertiary, fontSize: 12, textAlign: 'center' }}>
                  Загружаем сообщения…
                </Text>
              </View>
            ) : messagesError ? (
              <GlassSurface style={styles.emptyChatCard} intensity={24}>
                <View style={styles.emptyChatIcon}>
                  <Ionicons name="cloud-offline-outline" size={30} color={colors.error} />
                </View>
                <Text style={[styles.emptyChatTitle, { color: colors.text }]}>
                  Не удалось загрузить сообщения
                </Text>
                <Text style={[styles.emptyChatText, { color: colors.textSecondary }]}>
                  {messagesError}
                </Text>
                <Pressable
                  onPress={() => fetchMessages(id as string)}
                  style={{ marginTop: 16, backgroundColor: colors.primary, paddingHorizontal: 24, paddingVertical: 10, borderRadius: 10 }}
                  accessibilityRole="button"
                  accessibilityLabel="Повторить загрузку сообщений"
                >
                  <Text style={{ color: colors.onPrimary, fontWeight: '600' }}>Повторить</Text>
                </Pressable>
              </GlassSurface>
            ) : (
            <GlassSurface style={styles.emptyChatCard} intensity={24}>
              <View style={styles.emptyChatIcon}>
                <Ionicons name="chatbubble-ellipses-outline" size={30} color={colors.primary} />
              </View>
              <Text style={[styles.emptyChatTitle, { color: colors.text }]}>
                {searchText.trim() ? 'Ничего не найдено' : 'Начните общение'}
              </Text>
              <Text style={[styles.emptyChatText, { color: colors.textSecondary }]}>
                {searchText.trim()
                  ? 'Попробуйте изменить поисковый запрос'
                  : 'Отправьте первое сообщение — текст, фото или голосовое'}
              </Text>
            </GlassSurface>
            )
          }
          renderItem={renderMessageItem}
        />

        {!isAtBottom && (
          <Pressable
            style={[
              styles.scrollToBottomButton,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            onPress={() => {
              flatListRef.current?.scrollToEnd({ animated: true });
              listAtBottomRef.current = true;
              setIsAtBottom(true);
            }}
            accessibilityRole="button"
            accessibilityLabel="Прокрутить к последним сообщениям"
            hitSlop={4}
          >
            <Ionicons name="chevron-down" size={20} color={colors.primary} />
          </Pressable>
        )}
        </View>

        {/* Input Area */}
        {screenHeight >= 600 && (!chat.isChannel || canSendToChat) && messages.length > 0 && messages[messages.length - 1]?.senderId !== user?.id && (
          <SmartReplies 
            replies={smartReplies} 
            onSelect={(reply) => handleSend(reply)} 
          />
        )}
        {chat.isChannel && !canSendToChat ? (
          <View style={[styles.channelComposerLock, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
            <Ionicons name="megaphone-outline" size={18} color={colors.textTertiary} />
            <Text style={[styles.channelComposerLockText, { color: colors.textSecondary }]}>
              В этом канале писать могут только администраторы.
            </Text>
          </View>
        ) : (
          <ChatInput
            chatId={id as string}
            onTyping={notifyTyping}
            replyingToMessage={replyingToMessage}
            onCancelReply={() => setReplyingToMessage(null)}
            editingMessage={editingMessage}
            onCancelEdit={() => setEditingMessage(null)}
            onEditConfirm={async (msgId, newText) => {
              const result = await editMessage(id as string, msgId, newText);
              if (result.ok) {
                setEditingMessage(null);
              } else {
                platformAlert('Ошибка', result.error || 'Не удалось изменить сообщение.');
              }
            }}
            onSend={(text, isImage) => {
              if (isImage) {
                handleSendImage(text);
              } else {
                handleSend(text);
              }
            }}
            onSendAudio={handleSendAudio}
            onSendFile={handleSendFile}
            onSendSticker={handleSendSticker}
            onLongPressSend={handleChronoLongPress}
            onOpenStickerMaker={() => setIsStickerMakerVisible(true)}
            onOpenGifPicker={() => setIsGifPickerVisible(true)}
            onOpenVideoNote={() => setIsVideoNoteVisible(true)}
          />
        )}
        </KeyboardAvoidingView>
        </View>
        
        {showWidgetsPanel && <WidgetsPanel chatId={id as string} onClose={() => {}} />}
      </View>

      <VideoNoteRecorder
        visible={isVideoNoteVisible}
        onClose={() => setIsVideoNoteVisible(false)}
        onRecorded={handleSendVideoNote}
      />

      <BottomSheetModal
        ref={bottomSheetModalRef}
        index={0}
        snapPoints={snapPoints}
        bottomInset={insets.bottom}
        backdropComponent={renderBackdrop}
        backgroundStyle={{ backgroundColor: colors.surface }}
        handleIndicatorStyle={{ backgroundColor: colors.border }}
      >
        <BottomSheetView style={styles.bottomSheetContent}>
          <Text style={[styles.summaryTitle, { color: colors.text }]} accessibilityRole="header">✨ AI Ассистент</Text>
          <Text style={[styles.summaryText, { color: colors.textSecondary }]}>
            Выберите действие для этого чата:
          </Text>
          <View style={{ marginTop: 24, gap: 12 }}>
            <Pressable accessibilityRole="button" style={styles.aiActionButton} onPress={handleChatSummary}>
              <Ionicons name="document-text-outline" size={24} color="#FFFFFF" />
              <Text style={styles.aiActionText}>Сделать Summary чата</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={handleTranslateLatest}>
              <Ionicons name="language-outline" size={24} color={colors.primary} />
              <Text style={[styles.aiActionText, { color: colors.primary }]}>Перевести на English</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={handleImproveLatest}>
              <Ionicons name="color-wand-outline" size={24} color={colors.primary} />
              <Text style={[styles.aiActionText, { color: colors.primary }]}>Улучшить текст</Text>
            </Pressable>
          </View>
        </BottomSheetView>
      </BottomSheetModal>

      <BottomSheetModal
        ref={chronoSheetModalRef}
        index={0}
        snapPoints={chronoSnapPoints}
        bottomInset={insets.bottom}
        backdropComponent={renderBackdrop}
        backgroundStyle={{ backgroundColor: colors.surface }}
        handleIndicatorStyle={{ backgroundColor: colors.border }}
      >
        <BottomSheetView style={styles.bottomSheetContent}>
          <Text style={[styles.summaryTitle, { color: colors.text }]} accessibilityRole="header">⏳ Отправить капсулу времени</Text>
          <Text style={[styles.summaryText, { color: colors.textSecondary }]}>
            Когда получатель сможет открыть это сообщение?
          </Text>
          <View style={{ marginTop: 24, gap: 12 }}>
            <Pressable accessibilityRole="button" style={styles.aiActionButton} onPress={() => handleSendChrono(1)}>
              <Ionicons name="timer-outline" size={24} color="#FFFFFF" />
              <Text style={styles.aiActionText}>Через 1 минуту (тест)</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={() => handleSendChrono(60 * 24)}>
              <Ionicons name="calendar-outline" size={24} color={colors.primary} />
              <Text style={[styles.aiActionText, { color: colors.primary }]}>Завтра в это же время</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={() => chronoSheetModalRef.current?.dismiss()}>
              <Ionicons name="settings-outline" size={24} color={colors.primary} />
              <Text style={[styles.aiActionText, { color: colors.primary }]}>Кастомная дата</Text>
            </Pressable>
          </View>
        </BottomSheetView>
      </BottomSheetModal>

      {/* Context Menu Modal */}
      <BottomSheetModal
        ref={contextMenuModalRef}
        index={0}
        snapPoints={['50%']}
        bottomInset={insets.bottom}
        backdropComponent={renderBackdrop}
        backgroundStyle={{ backgroundColor: colors.surface }}
        handleIndicatorStyle={{ backgroundColor: colors.border }}
      >
        <BottomSheetView style={styles.bottomSheetContent}>
          <Text style={[styles.summaryTitle, { color: colors.text }]} accessibilityRole="header">Действия с сообщением</Text>
          <View style={{ marginTop: 16, gap: 10 }}>
            {/* React */}
            <Pressable accessibilityRole="button" style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={() => {
              setReactionPickerFor(selectedMessage);
              contextMenuModalRef.current?.dismiss();
            }}>
              <Ionicons name="happy-outline" size={22} color="#F59E0B" />
              <Text style={[styles.aiActionText, { color: '#F59E0B' }]}>Поставить реакцию</Text>
            </Pressable>
            {/* Reply */}
            <Pressable accessibilityRole="button" style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={() => { setReplyingToMessage(selectedMessage); contextMenuModalRef.current?.dismiss(); }}>
              <Ionicons name="arrow-undo-outline" size={22} color={colors.primary} />
              <Text style={[styles.aiActionText, { color: colors.primary }]}>Ответить</Text>
            </Pressable>
            {chat.isChannel && (
              <Pressable accessibilityRole="button" style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={() => {
                if (selectedMessage) openChannelComments(selectedMessage);
              }}>
                <Ionicons name="chatbubble-ellipses-outline" size={22} color={colors.primary} />
                <Text style={[styles.aiActionText, { color: colors.primary }]}>
                  {`Комментарии (${selectedMessage ? channelCommentCounts[selectedMessage.id] ?? 0 : 0})`}
                </Text>
              </Pressable>
            )}
            {selectedMessage?.type === 'sticker' && !!selectedMessage.text && (
              <Pressable accessibilityRole="button" style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={async () => {
                if (selectedMessage?.text) {
                  await addStickerToLibrary(selectedMessage.text);
                  platformAlert('Стикер добавлен', 'Он появился в панели стикеров.');
                }
                contextMenuModalRef.current?.dismiss();
              }}>
                <Ionicons name="albums-outline" size={22} color="#22C55E" />
                <Text style={[styles.aiActionText, { color: '#22C55E' }]}>Добавить в стикеры</Text>
              </Pressable>
            )}
            {/* Copy */}
            <Pressable accessibilityRole="button" style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={async () => {
              if (selectedMessage?.text) {
                await Clipboard.setStringAsync(selectedMessage.text);
              }
              contextMenuModalRef.current?.dismiss();
            }}>
              <Ionicons name="copy-outline" size={22} color={colors.primary} />
              <Text style={[styles.aiActionText, { color: colors.primary }]}>Скопировать</Text>
            </Pressable>
            {/* Edit (own messages only) */}
            {selectedMessage?.senderId === user?.id && (
              <Pressable accessibilityRole="button" style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={() => {
                setEditingMessage(selectedMessage);
                contextMenuModalRef.current?.dismiss();
              }}>
                <Ionicons name="create-outline" size={22} color="#F59E0B" />
                <Text style={[styles.aiActionText, { color: '#F59E0B' }]}>Редактировать</Text>
              </Pressable>
            )}
            {/* Select multiple */}
            <Pressable accessibilityRole="button" style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={() => {
              if (selectedMessage) enterSelectionMode(selectedMessage);
            }}>
              <Ionicons name="checkmark-circle-outline" size={22} color={colors.primary} />
              <Text style={[styles.aiActionText, { color: colors.primary }]}>Выбрать</Text>
            </Pressable>
            {/* Forward */}
            <Pressable accessibilityRole="button" style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={() => {
              if (selectedMessage) openForwardModal([selectedMessage]);
              contextMenuModalRef.current?.dismiss();
            }}>
              <Ionicons name="arrow-redo-outline" size={22} color={colors.primary} />
              <Text style={[styles.aiActionText, { color: colors.primary }]}>Переслать</Text>
            </Pressable>
            {/* Create task from this message */}
            <Pressable accessibilityRole="button" style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={() => {
              if (selectedMessage) {
                setTaskSourceMessage(selectedMessage);
              }
              contextMenuModalRef.current?.dismiss();
            }}>
              <Ionicons name="checkbox-outline" size={22} color={colors.primary} />
              <Text style={[styles.aiActionText, { color: colors.primary }]}>Создать задачу</Text>
            </Pressable>
            {selectedMessage?.senderId !== user?.id && (
              <Pressable accessibilityRole="button" style={[styles.aiActionButton, { backgroundColor: 'rgba(239,68,68,0.1)' }]} onPress={() => {
                if (selectedMessage) {
                  setReportSourceMessage(selectedMessage);
                }
                contextMenuModalRef.current?.dismiss();
              }}>
                <Ionicons name="flag-outline" size={22} color="#EF4444" />
                <Text style={[styles.aiActionText, { color: '#EF4444' }]}>Пожаловаться</Text>
              </Pressable>
            )}
            {/* Pin */}
            <Pressable accessibilityRole="button" style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={() => {
              if (selectedMessage) {
                void pinMessage(
                  id as string,
                  pinnedMessageId === selectedMessage.id ? null : selectedMessage.id,
                );
              }
              contextMenuModalRef.current?.dismiss();
            }}>
              <Ionicons name="pin-outline" size={22} color={colors.primary} />
              <Text style={[styles.aiActionText, { color: colors.primary }]}>
                {pinnedMessageId === selectedMessage?.id ? 'Открепить' : 'Закрепить'}
              </Text>
            </Pressable>
            {/* Delete — server policy permits deleting only own messages. */}
            {selectedMessage?.senderId === user?.id && (
              <Pressable accessibilityRole="button" style={[styles.aiActionButton, { backgroundColor: 'rgba(255,59,48,0.1)' }]} onPress={async () => {
                  if (selectedMessage) {
                    const result = await deleteMessageForEveryone(id as string, selectedMessage.id);
                    if (!result.ok) {
                      platformAlert('Ошибка', result.error || 'Сообщение не удалено. Проверьте соединение и права доступа.');
                    }
                  }
                  contextMenuModalRef.current?.dismiss();
                }}>
                <Ionicons name="trash-outline" size={22} color="#FF3B30" />
                <Text style={[styles.aiActionText, { color: '#FF3B30' }]}>Удалить для всех</Text>
              </Pressable>
            )}
          </View>
        </BottomSheetView>
      </BottomSheetModal>

      {/* Reaction Picker Overlay */}
      {reactionPickerFor && (
        <ReactionPicker
          onSelectReaction={(emoji) => {
            if (!user) return;
            const msg = reactionPickerFor;
            const users = msg.reactions?.[emoji] || [];
            if (users.includes(user.id)) {
              removeReaction(id as string, msg.id, emoji, user.id);
            } else {
              addReaction(id as string, msg.id, emoji, user.id);
            }
            setReactionPickerFor(null);
          }}
          onDismiss={() => setReactionPickerFor(null)}
        />
      )}

      {/* Forward Modal */}
      <Modal
        visible={forwardModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => {
          if (!isForwarding) closeForwardModal();
        }}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center' }}>
          <View style={[styles.forwardModal, { backgroundColor: colors.surface }]} accessibilityViewIsModal>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Layout.spacing.md }}>
              <Text
                style={{ color: colors.text, fontSize: 18, fontWeight: Layout.fontWeight.bold }}
                accessibilityRole="header"
              >
                Переслать в...
              </Text>
              <Text
                style={{ color: forwardSelectedChatIds.size > 0 ? colors.primary : colors.textSecondary, fontSize: 13, fontWeight: Layout.fontWeight.semibold }}
                accessibilityLiveRegion="polite"
              >
                {forwardSelectedChatIds.size > 0 ? `Выбрано: ${forwardSelectedChatIds.size}` : 'Выберите чаты'}
              </Text>
            </View>
            <ScrollView style={{ flexGrow: 0, flexShrink: 1 }}>
              {chats.filter(c => c.id !== id).map((c) => {
                const otherP = c.participants.find(p => p.id !== user?.id);
                const chatName = c.isGroup ? c.groupName : otherP?.name;
                const chatAvatar = c.isGroup ? c.groupAvatar : otherP?.avatar;
                const isTargetSelected = forwardSelectedChatIds.has(c.id);
                return (
                  <Pressable
                    key={c.id}
                    accessibilityRole="checkbox"
                    accessibilityLabel={chatName || 'Чат'}
                    accessibilityState={{ checked: isTargetSelected, disabled: isForwarding }}
                    disabled={isForwarding}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingVertical: Layout.spacing.md,
                      paddingHorizontal: Layout.spacing.sm,
                      marginHorizontal: -Layout.spacing.sm,
                      borderRadius: 10,
                      backgroundColor: isTargetSelected ? colors.surfaceSecondary : 'transparent',
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: colors.border,
                      opacity: isForwarding ? 0.6 : 1,
                    }}
                    onPress={() => toggleForwardChat(c.id)}
                  >
                    <Avatar uri={chatAvatar} name={chatName || ''} size="sm" />
                    <Text
                      style={{ color: colors.text, marginLeft: Layout.spacing.md, flex: 1, fontSize: 15, fontWeight: Layout.fontWeight.semibold }}
                      numberOfLines={1}
                    >
                      {chatName}
                    </Text>
                    <Ionicons
                      name={isTargetSelected ? 'checkbox' : 'square-outline'}
                      size={22}
                      color={isTargetSelected ? colors.primary : colors.textTertiary}
                    />
                  </Pressable>
                );
              })}
            </ScrollView>
            {isForwarding && (
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Layout.spacing.sm, marginTop: Layout.spacing.md }}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={{ color: colors.textSecondary, fontSize: 13 }} accessibilityLiveRegion="polite">
                  {forwardProgress ? `Пересылаем… ${forwardProgress.done} из ${forwardProgress.total}` : 'Пересылаем…'}
                </Text>
              </View>
            )}
            <Pressable
              style={[
                styles.forwardPrimaryButton,
                { backgroundColor: colors.primary },
                (forwardSelectedChatIds.size === 0 || isForwarding) && { opacity: 0.5 },
              ]}
              onPress={handleForwardToSelectedChats}
              disabled={forwardSelectedChatIds.size === 0 || isForwarding}
              accessibilityRole="button"
              accessibilityLabel={isForwarding ? 'Пересылаем сообщения' : `Переслать в ${forwardSelectedChatIds.size} ${pluralizeChats(forwardSelectedChatIds.size)}`}
              accessibilityState={{ disabled: forwardSelectedChatIds.size === 0 || isForwarding, busy: isForwarding }}
            >
              {isForwarding && <ActivityIndicator size="small" color={colors.onPrimary} />}
              <Text style={[styles.forwardPrimaryText, { color: colors.onPrimary }]}>
                {isForwarding
                  ? 'Пересылаем…'
                  : `Переслать в ${forwardSelectedChatIds.size} ${pluralizeChats(forwardSelectedChatIds.size)}`}
              </Text>
            </Pressable>
            <Pressable
              style={{ marginTop: Layout.spacing.md, alignItems: 'center', opacity: isForwarding ? 0.5 : 1 }}
              onPress={closeForwardModal}
              disabled={isForwarding}
              accessibilityRole="button"
              accessibilityLabel="Отменить пересылку"
              accessibilityState={{ disabled: isForwarding }}
            >
              <Text style={{ color: colors.primary, fontWeight: Layout.fontWeight.bold }}>Отмена</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <StickerMakerModal
        visible={isStickerMakerVisible}
        onClose={() => setIsStickerMakerVisible(false)}
        onStickerCreated={handleSendSticker}
      />

      <GifPickerModal
        visible={isGifPickerVisible}
        onClose={() => setIsGifPickerVisible(false)}
        onSelect={handleSendGif}
      />

      <WallpaperPicker
        visible={isWallpaperPickerVisible}
        onClose={() => setIsWallpaperPickerVisible(false)}
        onSelect={handleWallpaperSelect}
        currentWallpaper={chatWallpaper}
      />

      {chat.isGroup && !chat.isChannel && user && (
        <GroupSettingsSheet
          visible={isGroupSettingsVisible}
          onClose={() => setIsGroupSettingsVisible(false)}
          groupName={chat.groupName || 'Группа'}
          groupAvatar={chat.groupAvatar}
          description={chat.groupDescription}
          participants={chat.participants}
          currentUserId={user.id}
          isCurrentUserAdmin={isCurrentUserGroupAdmin}
          initialOnlyAdminsCanSend={chat.onlyAdminsCanSend}
          inviteLink={groupInviteLink}
          onUpdateSettings={handleUpdateGroupSettings}
          onKickMember={handleKickMember}
          onPromoteMember={(memberId) => handleChangeMemberRole(memberId, 'admin')}
          onDemoteMember={(memberId) => handleChangeMemberRole(memberId, 'member')}
          onLeaveGroup={handleLeaveGroup}
          onInviteMember={handleInviteMember}
          onOpenMedia={handleOpenMedia}
        />
      )}

      {!chat.isGroup && otherUser && (
        <UserProfileSheet
          visible={isProfileVisible}
          onClose={() => setIsProfileVisible(false)}
          userId={otherUser.id}
          userName={otherUser.name}
          userAvatar={otherUser.avatar}
          onStartCall={handleStartCall}
          chatId={id as string}
        />
      )}

      <EncryptionInfoModal
        visible={showEncryptionInfo}
        chatId={id as string}
        isGroup={chat.isGroup}
        participantIds={Array.from(new Set([
          ...(user?.id ? [user.id] : []),
          ...chat.participants.map((participant) => participant.id),
        ]))}
        onClose={() => setShowEncryptionInfo(false)}
      />

      <CreateTaskFromMessageModal
        visible={Boolean(taskSourceMessage)}
        chatId={id as string}
        message={taskSourceMessage}
        onClose={() => setTaskSourceMessage(null)}
      />

      <ReportMessageModal
        visible={Boolean(reportSourceMessage)}
        chatId={id as string}
        message={reportSourceMessage}
        onClose={() => setReportSourceMessage(null)}
      />

      </SafeAreaView>
    </View>
    </ScreenTransition>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  keyboardView: {
    flex: 1,
  },
  chatColumn: {
    flex: 1,
    minWidth: 0,
  },
  chatColumnDesktop: {
    alignItems: 'center',
  },
  wallpaperBackground: {
    ...StyleSheet.absoluteFill,
    opacity: 0.3,
    zIndex: 0,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: 52,
  },
  backButton: {
    padding: Layout.spacing.xs,
    marginRight: Layout.spacing.xs,
  },
  headerInfo: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerTextContainer: {
    marginLeft: Layout.spacing.sm,
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  headerNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.xs,
    flexShrink: 1,
  },
  headerName: {
    fontSize: 15,
    fontWeight: Layout.fontWeight.bold,
    flexShrink: 1,
  },
  headerStatus: {
    fontSize: 11,
    marginTop: 1,
  },
  headerStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  onlineDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.xs,
    marginLeft: Layout.spacing.xs,
  },
  headerActionButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  // Экраны ≤420: освобождаем место имени — 34→30, зазор 4→2.
  headerActionButtonCompact: {
    width: 30,
    height: 30,
    borderRadius: 8,
  },
  headerActionsCompact: {
    gap: 2,
  },
  bottomSheetContent: {
    padding: Layout.spacing.lg,
  },
  summaryTitle: {
    fontSize: Layout.fontSize.xl,
    fontWeight: Layout.fontWeight.bold,
    marginBottom: Layout.spacing.md,
  },
  summaryText: {
    fontSize: Layout.fontSize.md,
    lineHeight: 24,
  },
  messageList: {
    paddingVertical: Layout.spacing.md,
  },
  // Разрыв между группами отправителей: пузырь даёт 2, обёртка добавляет 4 —
  // вместе 6px, против вчерашнего единого 4px «сплошняка».
  messageGroupEnd: {
    marginBottom: Layout.spacing.xs,
  },
  dayDivider: {
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 3,
  },
  dayDividerText: {
    fontSize: 12,
    fontWeight: '600',
  },
  messageListDesktop: {
    paddingHorizontal: Layout.spacing.md,
    paddingBottom: Layout.spacing.sm,
  },
  messageListWrapper: {
    flex: 1,
    position: 'relative',
  },
  scrollToBottomButton: {
    position: 'absolute',
    right: Layout.spacing.lg,
    bottom: Layout.spacing.lg,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  listContent: {
    paddingBottom: Layout.spacing.lg,
  },
  aiActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#A855F7',
    padding: Layout.spacing.lg,
    borderRadius: Layout.radius.button,
    gap: Layout.spacing.md,
    ...Layout.shadow[2],
  },
  aiActionText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: Layout.fontWeight.semibold,
  },
  selectionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.sm,
    marginHorizontal: Layout.spacing.md,
    marginTop: Layout.spacing.sm,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  selectionCount: {
    fontSize: 13,
    fontWeight: Layout.fontWeight.semibold,
  },
  selectionAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  selectionActionText: {
    fontSize: 12,
    fontWeight: Layout.fontWeight.semibold,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.sm,
    marginHorizontal: Layout.spacing.md,
    marginTop: Layout.spacing.sm,
    borderRadius: 12,
    gap: Layout.spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 4,
  },
  pinnedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.sm,
    marginHorizontal: Layout.spacing.md,
    marginTop: Layout.spacing.sm,
    borderRadius: Layout.radius.chip,
  },
  emptyChatCard: {
    alignItems: 'center',
    justifyContent: 'center',
    margin: Layout.spacing.md,
    paddingHorizontal: Layout.spacing.lg,
    paddingVertical: Layout.spacing.xl,
    borderRadius: Layout.radius.xl,
  },
  emptyChatIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Layout.spacing.md,
    backgroundColor: 'rgba(167, 139, 250, 0.14)',
  },
  emptyChatTitle: {
    fontSize: 18,
    fontWeight: Layout.fontWeight.bold,
    textAlign: 'center',
    marginBottom: Layout.spacing.xs,
  },
  emptyChatText: {
    maxWidth: 280,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  forwardModal: {
    width: '92%',
    maxWidth: 420,
    maxHeight: '70%',
    borderRadius: Layout.radius.modal,
    padding: Layout.spacing.lg,
    ...Layout.shadow[4],
  },
  forwardPrimaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Layout.spacing.sm,
    marginTop: Layout.spacing.md,
    paddingVertical: 12,
    borderRadius: Layout.radius.button,
  },
  forwardPrimaryText: {
    fontSize: 15,
    fontWeight: Layout.fontWeight.bold,
  },
  channelCommentsLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Layout.radius.chip,
    marginTop: 2,
    marginHorizontal: Layout.spacing.sm,
  },
  channelCommentsLinkText: {
    fontSize: 11,
    fontWeight: '600',
  },
  channelComposerLock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  channelComposerLockText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
});
