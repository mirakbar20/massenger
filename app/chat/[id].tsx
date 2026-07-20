// ============================================================
// Chat Room Screen — Dynamic route for individual chats
// ============================================================

import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Platform,
  Pressable,
  KeyboardAvoidingView,
  useWindowDimensions,
  FlatList,
  Image,
  TextInput,
  Modal,
  ScrollView,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
} from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Avatar, MessageBubble, ChatInput, SmartReplies, WidgetsPanel, ChatListColumn, StickerMakerModal, GifPickerModal, SafeScreen } from '@/components/ui';
import { ChronoMessageBubble } from '@/components/ui/ChronoMessageBubble';
import type { Message } from '@/types';
import { BottomSheetModal, BottomSheetView, BottomSheetBackdrop } from '@gorhom/bottom-sheet';
import { useChatStore } from '@/store/useChatStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useCallStore } from '@/store/useCallStore';
import { useEncryption } from '@/hooks/useEncryption';
import { useChatRealtime } from '@/hooks/useChatRealtime';
import { analyzeSentiment, type ChatSentiment } from '@/utils/sentiment';
import { haptics, Haptics } from '@/lib/haptics';
import { useScreenshotProtection } from '@/hooks/useScreenshotProtection';
import { platformAlert } from '@/lib/platformAlert';
import { supabase } from '@/lib/supabase';
import { WallpaperPicker } from '@/components/ui/WallpaperPicker';
import { UserProfileSheet } from '@/components/ui/UserProfileSheet';

// Stable empty reference so `messagesByChat[id] || EMPTY_MESSAGES` doesn't
// create a new array identity every render.
const EMPTY_MESSAGES: Message[] = [];
const keyExtractor = (item: any) => item.id;

// --- Date-separator helpers -------------------------------------------------
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

const isSameDay = (a?: string, b?: string) => {
  if (!a || !b) return false;
  return startOfDay(new Date(a)) === startOfDay(new Date(b));
};

function formatDayLabel(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const diffDays = Math.round((startOfDay(new Date()) - startOfDay(d)) / 86400000);
  if (diffDays === 0) return 'Сегодня';
  if (diffDays === 1) return 'Вчера';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

const DateSeparator = React.memo(({ label, color, bg }: { label: string; color: string; bg: string }) => (
  <View style={styles.dateSepRow}>
    <View style={[styles.dateSepPill, { backgroundColor: bg }]}>
      <Text style={[styles.dateSepText, { color }]}>{label}</Text>
    </View>
  </View>
));

export default function ChatRoomScreen() {
  const { id } = useLocalSearchParams();
  const { colors, isDark } = useAppTheme();
  const { width } = useWindowDimensions();
  const isDesktop = Platform.OS === 'web' && width >= 1024;
  
  // Zustand Store
  const user = useAuthStore((state) => state.user);
  const chats = useChatStore((state) => state.chats);
  const messagesByChat = useChatStore((state) => state.messagesByChat);
  const setStoreMessages = useChatStore((state) => state.setMessages);
  const addMessage = useChatStore((state) => state.addMessage);
  const deleteMessage = useChatStore((state) => state.deleteMessage);
  const sendMessage = useChatStore((state) => state.sendMessage);
  const fetchMessages = useChatStore((state) => state.fetchMessages);
  const loadOlderMessages = useChatStore((state) => state.loadOlderMessages);
  const markChatRead = useChatStore((state) => state.markChatRead);
  const sendEncryptedMessage = useChatStore((state) => state.sendEncryptedMessage);

  // Encryption hook
  const { isSupported: encryptionSupported, hasKeys: hasEncryptionKeys } = useEncryption();

  // Find chat details
  const chat = chats.find((c) => c.id === id);
  const otherUser = chat?.participants.find((p) => p.id !== user?.id);
  const name = chat?.isGroup ? chat.groupName : otherUser?.name;
  const avatar = chat?.isGroup ? chat.groupAvatar : otherUser?.avatar;
  const isOnline = chat?.isGroup ? false : otherUser?.isOnline;

  const flatListRef = useRef<FlatList<Message>>(null);
  
  const [sentiment, setSentiment] = useState<ChatSentiment>('neutral');
  const [isMaskingEnabled, setIsMaskingEnabled] = useState(chat?.isSecret || false);
  const [isStickerMakerVisible, setIsStickerMakerVisible] = useState(false);
  const [isGifPickerVisible, setIsGifPickerVisible] = useState(false);
  const [isWallpaperPickerVisible, setIsWallpaperPickerVisible] = useState(false);
  const [chatWallpaper, setChatWallpaper] = useState<string | null>(chat?.wallpaper || null);
  const [isProfileVisible, setIsProfileVisible] = useState(false);
  const [contactName, setContactName] = useState<string | null>(null);

  // New features state
  const [replyingToMessage, setReplyingToMessage] = useState<Message | null>(null);
  const [selectedMessage, setSelectedMessage] = useState<Message | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [pinnedMessageId, setPinnedMessageId] = useState<string | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [forwardModalVisible, setForwardModalVisible] = useState(false);
  const [messageToForward, setMessageToForward] = useState<Message | null>(null);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const contextMenuModalRef = useRef<BottomSheetModal>(null);
  const updateMessage = useChatStore((state) => state.updateMessage);
  const toggleReaction = useChatStore((state) => state.toggleReaction);
  const startCall = useCallStore((state) => state.startCall);

  const chatId = id as string;
  const messages = messagesByChat[chatId] || EMPTY_MESSAGES;

  // Pagination state for infinite scroll (load older on reaching the top)
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(true);

  // Live presence / typing / read receipts for this chat
  const { othersOnline, othersTyping, notifyTyping } = useChatRealtime(chatId);

  const filteredMessages = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return q ? messages.filter((m) => m.text?.toLowerCase().includes(q)) : messages;
  }, [messages, searchText]);

  // Inverted list renders newest-first; the store keeps ascending order.
  // Date separators are standalone rows so their position doesn't depend on
  // per-cell layout quirks of the inverted list on web.
  const listData = useMemo(() => {
    const rows: any[] = [];
    for (let i = 0; i < filteredMessages.length; i++) {
      const m = filteredMessages[i];
      const prev = filteredMessages[i - 1];
      if (!prev || !isSameDay(m.createdAt, prev.createdAt)) {
        rows.push({ id: `date-${m.id}`, type: 'date-separator', createdAt: m.createdAt });
      }
      rows.push(m);
    }
    return rows.reverse();
  }, [filteredMessages]);

  // O(1) lookups instead of O(n) find() per row per render (was O(n²)).
  const messageById = useMemo(() => {
    const map = new Map<string, Message>();
    for (const m of messages) map.set(m.id, m);
    return map;
  }, [messages]);
  const participantsById = useMemo(() => {
    const map = new Map<string, any>();
    if (chat) for (const p of chat.participants) map.set(p.id, p);
    return map;
  }, [chat?.id, chat?.participants]);

  // Stable handlers so React.memo on MessageBubble actually holds across
  // unrelated parent state changes (sentiment, reply, search toggle, ...).
  const handleLongPress = useCallback((msg: Message) => {
    setSelectedMessage(msg);
    contextMenuModalRef.current?.present();
  }, []);
  const handleSwipeToReply = useCallback((msg: Message) => {
    setReplyingToMessage(msg);
  }, []);
  const handleChronoUnlock = useCallback((msgId: string) => {
    const cur = useChatStore.getState().messagesByChat[chatId] || [];
    setStoreMessages(chatId, cur.map((m) => (m.id === msgId ? { ...m, isLocked: false } : m)));
  }, [chatId, setStoreMessages]);
  const handleLoadOlder = useCallback(async () => {
    if (loadingOlder || !hasMore) return;
    setLoadingOlder(true);
    const more = await loadOlderMessages(chatId);
    setHasMore(more);
    setLoadingOlder(false);
  }, [loadingOlder, hasMore, loadOlderMessages, chatId]);

  const handleScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    // Inverted list: offset 0 == bottom (newest). Reveal the jump button once
    // the user scrolls up past the latest screenful.
    setShowScrollDown(e.nativeEvent.contentOffset.y > 300);
  }, []);
  const scrollToBottom = useCallback(() => {
    flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, []);

  const renderItem = useCallback(({ item, index }: { item: any; index: number }) => {
    if (item.type === 'date-separator') {
      return <DateSeparator label={formatDayLabel(item.createdAt)} color={colors.textSecondary} bg={colors.surfaceSecondary} />;
    }
    const isOwn = item.senderId === user?.id;
    // In the inverted (newest-first) list the visually-previous (older)
    // message is the next index (may be a date separator row).
    const previousMessage = listData[index + 1];
    const showTail = !previousMessage || previousMessage.senderId !== item.senderId;
    const senderUser = participantsById.get(item.senderId);

    if (item.isLocked || item.unlockAt) {
      return (
        <ChronoMessageBubble
          message={item}
          isOwn={isOwn}
          senderName={senderUser?.name}
          senderAvatar={senderUser?.avatar}
          onUnlock={handleChronoUnlock}
        />
      );
    }

    return (
      <MessageBubble
          message={item}
          isOwn={isOwn}
          showTail={showTail}
          isGroup={chat?.isGroup}
          senderName={senderUser?.name}
          senderAvatar={senderUser?.avatar}
          isMasked={isMaskingEnabled}
          repliedMessage={item.replyTo ? messageById.get(item.replyTo) : undefined}
          animateEntry={index === 0}
          onLongPress={handleLongPress}
          onSwipeToReply={handleSwipeToReply}
        />
    );
  }, [listData, participantsById, messageById, user?.id, isMaskingEnabled, chat?.isGroup, colors, handleLongPress, handleSwipeToReply, handleChronoUnlock]);

  // Load contact name
  useEffect(() => {
    const loadContactName = async () => {
      if (!user || !otherUser?.id || chat?.isGroup) return;
      const { data } = await supabase
        .from('contacts')
        .select('custom_name')
        .eq('user_id', user.id)
        .eq('contact_id', otherUser.id)
        .single();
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
        
        // Haptic Feedback + mark incoming as read while the chat is open
        if (newSentiment === 'urgent') {
          haptics.impact(Haptics.ImpactFeedbackStyle.Heavy);
        } else if (newestMsg.senderId !== user?.id) {
          haptics.impact(Haptics.ImpactFeedbackStyle.Light);
          markChatRead(chatId);
        }
      }
    }
  }, [messages[messages.length - 1]?.id]); // Dependency on the newest message ID

  // Bottom Sheet for AI Summary
  const bottomSheetModalRef = useRef<BottomSheetModal>(null);
  // Bottom Sheet for Chrono Message
  const chronoSheetModalRef = useRef<BottomSheetModal>(null);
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

  // Smart replies - empty by default, can be populated by AI
  const smartReplies: string[] = [];

  // Initialize messages — always refresh to get latest from server, and
  // reset pagination for the newly-opened chat.
  useEffect(() => {
    if (id) {
      setHasMore(true);
      fetchMessages(chatId);
      markChatRead(chatId);
    }
  }, [id]);

  const handleSend = (text: string) => {
    if (!user) return;

    // Use encrypted sending if chat is encrypted
    if (chat?.isEncrypted && hasEncryptionKeys) {
      sendEncryptedMessage(id as string, text);
    } else {
      sendMessage(id as string, text, replyingToMessage?.id);
    }

    // Scroll to bottom
    setTimeout(() => {
      flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
    }, 100);
    
    setReplyingToMessage(null);
  };

  const handleSendImage = async (uri: string) => {
    if (!user) return;
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const newMessage: Message = {
      id: tempId,
      chatId: id as string,
      senderId: user.id,
      type: 'image',
      text: uri,
      createdAt: new Date().toISOString(),
      status: 'sent',
    };

    addMessage(id as string, newMessage);
    setIsStickerMakerVisible(false);

    // Persist to Supabase
    try {
      const { data, error } = await supabase
        .from('messages')
        .insert({
          chat_id: id as string,
          sender_id: user.id,
          content: uri,
          type: 'image',
        })
        .select()
        .single();

      if (!error && data) {
        setStoreMessages(id as string,
          (messages || []).map(m => m.id === tempId ? { ...m, id: data.id } : m)
        );
      }
    } catch (err) {
      if (__DEV__) console.error('Failed to send image:', err);
    }

    setTimeout(() => {
      flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
    }, 100);
  };

  const handleSendGif = async (gifUrl: string) => {
    if (!user) return;
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const newMessage: Message = {
      id: tempId,
      chatId: id as string,
      senderId: user.id,
      type: 'gif',
      text: gifUrl,
      createdAt: new Date().toISOString(),
      status: 'sent',
    };

    addMessage(id as string, newMessage);
    setIsGifPickerVisible(false);

    // Persist to Supabase
    try {
      const { data, error } = await supabase
        .from('messages')
        .insert({
          chat_id: id as string,
          sender_id: user.id,
          content: gifUrl,
          type: 'gif',
        })
        .select()
        .single();

      if (!error && data) {
        setStoreMessages(id as string,
          (messages || []).map(m => m.id === tempId ? { ...m, id: data.id } : m)
        );
      }
    } catch (err) {
      if (__DEV__) console.error('Failed to send gif:', err);
    }

    setTimeout(() => {
      flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
    }, 100);
  };

  const handleSendChrono = (minutesFromNow: number) => {
    if (!user || !pendingChronoText) return;
    
    const unlockAt = new Date(Date.now() + minutesFromNow * 60000).toISOString();
    
    const newMessage: Message = {
      id: Date.now().toString(),
      chatId: id as string,
      senderId: user.id,
      type: 'text',
      text: pendingChronoText,
      createdAt: new Date().toISOString(),
      status: 'sent',
      isLocked: true,
      unlockAt,
    };
    
    addMessage(id as string, newMessage);
    chronoSheetModalRef.current?.dismiss();
    setPendingChronoText('');
    
    setTimeout(() => {
      flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
    }, 100);
  };

  const handleStartCall = async (type: 'voice' | 'video') => {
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

  if (!chat) {
    return (
      <View style={[styles.container, { backgroundColor: isDark ? '#000000' : '#F5F5F5' }]}>
        <SafeScreen style={{ flex: 1 }}>
          <View style={styles.header}>
            <Pressable onPress={() => router.back()} style={styles.backButton}>
              <Ionicons name="chevron-back" size={28} color={colors.primary} />
            </Pressable>
          </View>
          <View style={styles.emptyContainer}>
            <Text style={{ color: colors.text }}>Чат не найден</Text>
          </View>
        </SafeScreen>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: chatWallpaper ? 'transparent' : (isDark ? '#000000' : '#F5F5F5') }]}>
      {/* Wallpaper Background */}
      {chatWallpaper && (
        <Image
          source={{ uri: chatWallpaper }}
          style={styles.wallpaperBackground}
          resizeMode="cover"
        />
      )}
      <SafeScreen style={{ flex: 1 }}>
        <View style={{ flex: 1, flexDirection: 'row' }}>
        {isDesktop && <ChatListColumn />}
        
        <KeyboardAvoidingView
          style={styles.keyboardView}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
        >
          {/* Header */}
        <View style={[
          styles.header, 
          { borderBottomColor: colors.border },
          chat.isSecret ? { backgroundColor: '#1A1A1A' } : { backgroundColor: colors.surface }
        ]}>
          <Pressable onPress={() => router.back()} style={styles.backButton} hitSlop={12}>
            <Ionicons name="chevron-back" size={28} color={chat.isSecret ? '#FF3B30' : colors.primary} />
          </Pressable>
          
          <Pressable style={styles.headerInfo} onPress={() => setIsProfileVisible(true)}>
            <Avatar uri={avatar} name={name || ''} size="sm" />
            <View style={styles.headerTextContainer}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                {(chat.isSecret || chat.isEncrypted) && <Ionicons name="lock-closed" size={12} color={chat.isSecret ? '#FF3B30' : '#22C55E'} />}
                <Text style={[styles.headerName, { color: chat.isSecret ? '#FFF' : colors.text }]} numberOfLines={1}>
                  {contactName || name}
                </Text>
                {contactName && (
                  <Text style={[styles.headerStatus, { color: colors.textSecondary, fontSize: 11 }]}>{name}</Text>
                )}
                {!chat.isGroup && otherUser?.isPremium && (
                  <Ionicons name="star" size={14} color="#FFD700" style={{ marginTop: 2 }} />
                )}
              </View>
              <Text style={[styles.headerStatus, { color: (othersTyping || othersOnline || isOnline) ? colors.primary : colors.textSecondary }]}>
                {othersTyping
                  ? 'печатает…'
                  : chat.isEncrypted
                    ? '🔒 E2E Зашифровано'
                    : (othersOnline || isOnline)
                      ? 'В сети'
                      : 'Был(а) недавно'}
              </Text>
            </View>
          </Pressable>
          
          <View style={styles.headerActions}>
            <Pressable style={styles.headerActionButton} hitSlop={8} onPress={() => setIsSearchOpen(!isSearchOpen)}>
              <Ionicons name="search-outline" size={22} color={colors.primary} />
            </Pressable>
            {chat.isSecret && (
              <Pressable style={styles.headerActionButton} hitSlop={8} onPress={() => setIsMaskingEnabled(!isMaskingEnabled)}>
                <Ionicons name={isMaskingEnabled ? "eye-off" : "eye"} size={24} color={isMaskingEnabled ? "#FF3B30" : colors.primary} />
              </Pressable>
            )}
            <Pressable style={styles.headerActionButton} hitSlop={8} onPress={handlePresentModalPress}>
              <Ionicons name="sparkles" size={24} color="#A855F7" />
            </Pressable>
            <Pressable style={styles.headerActionButton} hitSlop={8} onPress={() => handleStartCall('voice')}>
              <Ionicons name="call-outline" size={22} color={colors.primary} />
            </Pressable>
            <Pressable style={styles.headerActionButton} hitSlop={8} onPress={() => handleStartCall('video')}>
              <Ionicons name="videocam-outline" size={22} color={colors.primary} />
            </Pressable>
          </View>
        </View>

        {/* Search Bar */}
        {isSearchOpen && (
          <View style={[styles.searchBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
            <Ionicons name="search" size={18} color={colors.textTertiary} />
            <TextInput
              style={[styles.searchInput, { color: colors.text }]}
              placeholder="Поиск по сообщениям..."
              placeholderTextColor={colors.textTertiary}
              value={searchText}
              onChangeText={setSearchText}
              autoFocus
            />
            <Pressable onPress={() => { setIsSearchOpen(false); setSearchText(''); }}>
              <Ionicons name="close" size={20} color={colors.textTertiary} />
            </Pressable>
          </View>
        )}

        {/* Pinned Message Bar */}
        {pinnedMessageId && (() => {
          const pinned = messageById.get(pinnedMessageId);
          if (!pinned) return null;
          return (
            <Pressable style={[styles.pinnedBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]} onPress={() => {
              const idx = listData.findIndex(m => m.id === pinnedMessageId);
              if (idx >= 0) flatListRef.current?.scrollToIndex({ index: idx, animated: true });
            }}>
              <Ionicons name="pin" size={16} color={colors.primary} />
              <View style={{ flex: 1, marginLeft: 8 }}>
                <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '700' }}>Закреплённое сообщение</Text>
                <Text style={{ color: colors.text, fontSize: 13 }} numberOfLines={1}>{pinned.text}</Text>
              </View>
              <Pressable hitSlop={8} onPress={() => setPinnedMessageId(null)}>
                <Ionicons name="close" size={16} color={colors.textTertiary} />
              </Pressable>
            </Pressable>
          );
        })()}

        {/* Message List */}
        <FlatList
          ref={flatListRef}
          data={listData}
          keyExtractor={keyExtractor}
          inverted
          style={{ flex: 1 }}
          contentContainerStyle={styles.messageList}
          showsVerticalScrollIndicator={false}
          keyboardDismissMode="interactive"
          onEndReached={handleLoadOlder}
          onEndReachedThreshold={0.4}
          initialNumToRender={15}
          maxToRenderPerBatch={10}
          windowSize={11}
          removeClippedSubviews={Platform.OS === 'android'}
          onScroll={handleScroll}
          scrollEventThrottle={16}
          ListEmptyComponent={
            <View style={[styles.emptyContainer, { transform: [{ scaleY: -1 }], padding: 24 }]}>
              <Ionicons name="chatbubbles-outline" size={40} color={colors.textTertiary} />
              <Text style={{ color: colors.textSecondary, fontSize: 14, textAlign: 'center', marginTop: 8 }}>
                Нет сообщений{'\n'}Начните общение!
              </Text>
            </View>
          }
          renderItem={renderItem}
        />

        {/* Jump-to-latest button — appears when scrolled up */}
        {showScrollDown && (
          <Pressable
            onPress={scrollToBottom}
            style={[styles.scrollDownBtn, { backgroundColor: colors.surface, borderColor: colors.border }]}
            hitSlop={8}
          >
            <Ionicons name="chevron-down" size={24} color={colors.primary} />
          </Pressable>
        )}

        {/* Input Area */}
        {messages.length > 0 && messages[messages.length - 1]?.senderId !== user?.id && (
          <SmartReplies 
            replies={smartReplies} 
            onSelect={(reply) => handleSend(reply)} 
          />
        )}
          <ChatInput
            replyingToMessage={replyingToMessage}
            onCancelReply={() => setReplyingToMessage(null)}
            editingMessage={editingMessage}
            onCancelEdit={() => setEditingMessage(null)}
            onEditConfirm={async (msgId, newText) => {
              updateMessage(id as string, msgId, { text: newText });
              try {
                await supabase.from('messages').update({ content: newText }).eq('id', msgId);
              } catch (err) {}
              setEditingMessage(null);
            }}
            onSend={(text, isImage) => {
              if (isImage) {
                handleSendImage(text);
              } else {
                handleSend(text);
              }
            }}
            onLongPressSend={handleChronoLongPress}
            onOpenStickerMaker={() => setIsStickerMakerVisible(true)}
            onOpenGifPicker={() => setIsGifPickerVisible(true)}
            onTyping={notifyTyping}
          />
        </KeyboardAvoidingView>
        
        {isDesktop && <WidgetsPanel chatId={id as string} onClose={() => {}} />}
      </View>

      <BottomSheetModal
        ref={bottomSheetModalRef}
        index={0}
        snapPoints={snapPoints}
        backdropComponent={renderBackdrop}
        backgroundStyle={{ backgroundColor: colors.surface }}
        handleIndicatorStyle={{ backgroundColor: colors.border }}
      >
        <BottomSheetView style={styles.bottomSheetContent}>
          <Text style={[styles.summaryTitle, { color: colors.text }]}>✨ AI Ассистент</Text>
          <Text style={[styles.summaryText, { color: colors.textSecondary }]}>
            Выберите действие для этого чата:
          </Text>
          <View style={{ marginTop: 24, gap: 12 }}>
            <Pressable style={styles.aiActionButton} onPress={() => bottomSheetModalRef.current?.dismiss()}>
              <Ionicons name="document-text-outline" size={24} color="#FFFFFF" />
              <Text style={styles.aiActionText}>Сделать Summary чата</Text>
            </Pressable>
            <Pressable style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={() => bottomSheetModalRef.current?.dismiss()}>
              <Ionicons name="language-outline" size={24} color={colors.primary} />
              <Text style={[styles.aiActionText, { color: colors.primary }]}>Перевести на English</Text>
            </Pressable>
            <Pressable style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={() => bottomSheetModalRef.current?.dismiss()}>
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
        backdropComponent={renderBackdrop}
        backgroundStyle={{ backgroundColor: colors.surface }}
        handleIndicatorStyle={{ backgroundColor: colors.border }}
      >
        <BottomSheetView style={styles.bottomSheetContent}>
          <Text style={[styles.summaryTitle, { color: colors.text }]}>⏳ Отправить капсулу времени</Text>
          <Text style={[styles.summaryText, { color: colors.textSecondary }]}>
            Когда получатель сможет открыть это сообщение?
          </Text>
          <View style={{ marginTop: 24, gap: 12 }}>
            <Pressable style={styles.aiActionButton} onPress={() => handleSendChrono(1)}>
              <Ionicons name="timer-outline" size={24} color="#FFFFFF" />
              <Text style={styles.aiActionText}>Через 1 минуту (тест)</Text>
            </Pressable>
            <Pressable style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={() => handleSendChrono(60 * 24)}>
              <Ionicons name="calendar-outline" size={24} color={colors.primary} />
              <Text style={[styles.aiActionText, { color: colors.primary }]}>Завтра в это же время</Text>
            </Pressable>
            <Pressable style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={() => chronoSheetModalRef.current?.dismiss()}>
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
        backdropComponent={renderBackdrop}
        backgroundStyle={{ backgroundColor: colors.surface }}
        handleIndicatorStyle={{ backgroundColor: colors.border }}
      >
        <BottomSheetView style={styles.bottomSheetContent}>
          <Text style={[styles.summaryTitle, { color: colors.text }]}>Действия с сообщением</Text>

          {/* Quick reactions */}
          <View style={styles.reactionQuickRow}>
            {['👍', '❤️', '😂', '😮', '😢', '🔥'].map((emoji) => (
              <Pressable
                key={emoji}
                style={[styles.reactionQuickBtn, { backgroundColor: colors.surfaceSecondary }]}
                onPress={() => {
                  if (selectedMessage) toggleReaction(chatId, selectedMessage.id, emoji);
                  contextMenuModalRef.current?.dismiss();
                }}
              >
                <Text style={{ fontSize: 24 }}>{emoji}</Text>
              </Pressable>
            ))}
          </View>

          <View style={{ marginTop: 16, gap: 10 }}>
            {/* Reply */}
            <Pressable style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={() => { setReplyingToMessage(selectedMessage); contextMenuModalRef.current?.dismiss(); }}>
              <Ionicons name="arrow-undo-outline" size={22} color={colors.primary} />
              <Text style={[styles.aiActionText, { color: colors.primary }]}>Ответить</Text>
            </Pressable>
            {/* Copy */}
            <Pressable style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={async () => {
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
              <Pressable style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={() => {
                setEditingMessage(selectedMessage);
                contextMenuModalRef.current?.dismiss();
              }}>
                <Ionicons name="create-outline" size={22} color="#F59E0B" />
                <Text style={[styles.aiActionText, { color: '#F59E0B' }]}>Редактировать</Text>
              </Pressable>
            )}
            {/* Forward */}
            <Pressable style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={() => {
              setMessageToForward(selectedMessage);
              setForwardModalVisible(true);
              contextMenuModalRef.current?.dismiss();
            }}>
              <Ionicons name="arrow-redo-outline" size={22} color={colors.primary} />
              <Text style={[styles.aiActionText, { color: colors.primary }]}>Переслать</Text>
            </Pressable>
            {/* Pin */}
            <Pressable style={[styles.aiActionButton, { backgroundColor: colors.surfaceSecondary }]} onPress={() => {
              if (selectedMessage) {
                setPinnedMessageId(pinnedMessageId === selectedMessage.id ? null : selectedMessage.id);
              }
              contextMenuModalRef.current?.dismiss();
            }}>
              <Ionicons name="pin-outline" size={22} color={colors.primary} />
              <Text style={[styles.aiActionText, { color: colors.primary }]}>
                {pinnedMessageId === selectedMessage?.id ? 'Открепить' : 'Закрепить'}
              </Text>
            </Pressable>
            {/* Delete */}
            <Pressable style={[styles.aiActionButton, { backgroundColor: 'rgba(255,59,48,0.1)' }]} onPress={async () => { 
                if (selectedMessage) {
                  try {
                    await supabase.from('messages').delete().eq('id', selectedMessage.id);
                  } catch (err) {}
                  deleteMessage(id as string, selectedMessage.id);
                }
                contextMenuModalRef.current?.dismiss();
              }}>
              <Ionicons name="trash-outline" size={22} color="#FF3B30" />
              <Text style={[styles.aiActionText, { color: '#FF3B30' }]}>Удалить для всех</Text>
            </Pressable>
          </View>
        </BottomSheetView>
      </BottomSheetModal>

      {/* Forward Modal */}
      <Modal visible={forwardModalVisible} transparent animationType="slide">
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center' }}>
          <View style={{ width: 320, maxHeight: 500, backgroundColor: colors.surface, borderRadius: 16, padding: 16 }}>
            <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700', marginBottom: 12 }}>Переслать в...</Text>
            <ScrollView style={{ maxHeight: 360 }}>
              {chats.filter(c => c.id !== id).map((c) => {
                const otherP = c.participants.find(p => p.id !== user?.id);
                const chatName = c.isGroup ? c.groupName : otherP?.name;
                const chatAvatar = c.isGroup ? c.groupAvatar : otherP?.avatar;
                return (
                  <Pressable
                    key={c.id}
                    style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}
                    onPress={async () => {
                      if (messageToForward) {
                        const body = messageToForward.text?.trim();
                        const mediaLabel: Record<string, string> = {
                          image: '🖼 Фото', gif: '🖼 GIF', voice: '🎤 Голосовое',
                          video: '🎬 Видео', file: '📎 Файл',
                        };
                        // sendMessage only carries text, so for media we forward an
                        // honest label rather than an empty "Переслано:".
                        const forwardText = body
                          ? `➡️ Переслано:\n${body}`
                          : `➡️ Переслано: ${mediaLabel[messageToForward.type] || 'сообщение'}`;
                        await sendMessage(c.id, forwardText);
                      }
                      setForwardModalVisible(false);
                      setMessageToForward(null);
                    }}
                  >
                    <Avatar uri={chatAvatar} name={chatName || ''} size="sm" />
                    <Text style={{ color: colors.text, marginLeft: 10, fontSize: 15, fontWeight: '600' }}>{chatName}</Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <Pressable style={{ marginTop: 12, alignItems: 'center' }} onPress={() => { setForwardModalVisible(false); setMessageToForward(null); }}>
              <Text style={{ color: colors.primary, fontWeight: '700' }}>Отмена</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <StickerMakerModal
        visible={isStickerMakerVisible}
        onClose={() => setIsStickerMakerVisible(false)}
        onStickerCreated={handleSendImage}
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

      {!chat.isGroup && otherUser && (
        <UserProfileSheet
          visible={isProfileVisible}
          onClose={() => setIsProfileVisible(false)}
          userId={otherUser.id}
          userName={otherUser.name}
          userAvatar={otherUser.avatar}
        />
      )}

      </SafeScreen>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  keyboardView: {
    flex: 1,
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
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backButton: {
    padding: Layout.spacing.xs,
    marginRight: Layout.spacing.xs,
  },
  headerInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerTextContainer: {
    marginLeft: Layout.spacing.sm,
    justifyContent: 'center',
  },
  headerName: {
    fontSize: Layout.fontSize.md,
    fontWeight: '600',
  },
  headerStatus: {
    fontSize: Layout.fontSize.xs,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerActionButton: {
    padding: Layout.spacing.xs,
    marginLeft: Layout.spacing.md,
  },
  bottomSheetContent: {
    padding: Layout.spacing.lg,
  },
  summaryTitle: {
    fontSize: Layout.fontSize.xl,
    fontWeight: 'bold',
    marginBottom: Layout.spacing.md,
  },
  summaryText: {
    fontSize: Layout.fontSize.md,
    lineHeight: 24,
  },
  messageList: {
    paddingVertical: Layout.spacing.md,
  },
  dateSepRow: {
    alignItems: 'center',
    marginVertical: 8,
  },
  dateSepPill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  dateSepText: {
    fontSize: 12,
    fontWeight: '600',
  },
  scrollDownBtn: {
    position: 'absolute',
    right: 16,
    bottom: 88,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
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
    padding: 16,
    borderRadius: 12,
    gap: 12,
  },
  aiActionText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 4,
  },
  pinnedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  reactionQuickRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: 12,
  },
  reactionQuickBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
