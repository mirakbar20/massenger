// ============================================================
// Chats Screen — Main chat list with Global @username Search
// ============================================================

import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Platform,
  Pressable,
  ScrollView,
  ActivityIndicator,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { SearchBar, ChatListItem, Divider, Avatar, GlassSurface } from '@/components/ui';
import { useChatStore } from '@/store/useChatStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { pluralRu } from '@/utils';
import { supabase } from '@/lib/supabase';
import { useTranslation } from 'react-i18next';
import { platformAlert } from '@/lib/platformAlert';
import * as Haptics from 'expo-haptics';
import { useHaptics } from '@/hooks/useHaptics';
import { useResponsive } from '@/hooks/useResponsive';
import type { Chat } from '@/types';

interface SearchResult {
  id: string;
  username: string;
  name: string;
  avatar?: string;
  type: 'user' | 'group' | 'message';
  chatId?: string;
  snippet?: string;
}

const chatKeyExtractor = (item: Chat) => item.id;

const renderChatSeparator = () => (
  <Divider
    marginLeft={Layout.spacing.md * 3 + Layout.avatar.md}
    marginRight={Layout.spacing.md}
  />
);

export default function ChatsScreen() {
  const { colors, isDark } = useAppTheme();
  const { trigger: haptic } = useHaptics();
  const {
    width,
    showChatListPane: showDesktopSplit,
    listPaneWidth,
  } = useResponsive();
  const isWide = width >= 700;
  const [searchQuery, setSearchQuery] = useState('');
  const { t } = useTranslation();
  const user = useAuthStore((state) => state.user);
  
  const chats = useChatStore((state) => state.chats);
  const displayChats = chats;
  const fetchChats = useChatStore((state) => state.fetchChats);
  const ensureChat = useChatStore((state) => state.ensureChat);
  const setChatPinned = useChatStore((state) => state.setChatPinned);
  const setChatArchived = useChatStore((state) => state.setChatArchived);
  const setChatMuted = useChatStore((state) => state.setChatMuted);
  const isChatsLoading = useChatStore((state) => state.isChatsLoading);
  const chatLoadError = useChatStore((state) => state.chatLoadError);
  // Long-press menu: pin / mute / archive / delete without hiding these
  // actions behind swipe gestures that are hard to discover.
  const [contextChat, setContextChat] = useState<Chat | null>(null);
  const [isOpeningSaved, setIsOpeningSaved] = useState(false);
  // Вкладки списка = «Все» + папки пользователя (создаются в Настройки → Папки)
  // + «Непрочитанные». Папка применяется как объединение её фильтров.
  const folders = useSettingsStore((state) => state.folders);
  const [filter, setFilter] = useState<'all' | 'personal' | 'groups' | 'unread' | 'archive' | `folder:${string}`>('all');

  const subscribeToMessages = useChatStore((state) => state.subscribeToMessages);
  const unsubscribeFromMessages = useChatStore((state) => state.unsubscribeFromMessages);

  // Global search state
  const [globalResults, setGlobalResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRequestRef = useRef(0);
  // Защита от двойного тапа по результату поиска: повторный вызов создал бы второй DM-чат
  const openingDmRef = useRef(false);

  useEffect(() => {
    fetchChats();
    subscribeToMessages();
    
    return () => {
      unsubscribeFromMessages();
    };
  }, []);

  // Global search when query starts with @ or has 3+ characters
  const performGlobalSearch = useCallback(async (query: string) => {
    const cleanQuery = query
      .replace(/^@/, '')
      .replace(/[^\p{L}\p{N}_\- ]/gu, ' ')
      .trim();
    if (cleanQuery.length < 2) {
      setGlobalResults([]);
      setIsSearching(false);
      return;
    }

    const requestId = ++searchRequestRef.current;
    setIsSearching(true);
    setGlobalResults([]);
    try {
      // Search users
      const { data: users } = await supabase
        .from('profiles')
        .select('id, username, full_name, avatar_url')
        .or(`username.ilike.%${cleanQuery}%,full_name.ilike.%${cleanQuery}%`)
        .neq('id', user?.id || '')
        .limit(10);

      // Search messages across the user's chats (server-side FTS), except @queries.
      const { data: messageRows } = query.trim().startsWith('@')
        ? { data: [] as any[] }
        : await supabase.rpc('search_messages', { p_query: cleanQuery, p_limit: 15 });

      // Search group chats
      const { data: groups } = await supabase
        .from('chats')
        .select('id, name, username, avatar_url')
        .eq('type', 'group')
        .or(`username.ilike.%${cleanQuery}%,name.ilike.%${cleanQuery}%`)
        .limit(5);

      if (requestId !== searchRequestRef.current) return;

      const results: SearchResult[] = [];
      
      if (users) {
        users.forEach((u: any) => {
          results.push({
            id: u.id,
            username: u.username || '',
            name: u.full_name || u.username || 'Пользователь',
            avatar: u.avatar_url,
            type: 'user',
          });
        });
      }

      if (groups) {
        groups.forEach((g: any) => {
          results.push({
            id: g.id,
            username: g.username || '',
            name: g.name || 'Group',
            avatar: g.avatar_url,
            type: 'group',
          });
        });
      }

      (messageRows || []).forEach((row: any) => {
        const chat = chats.find((item) => item.id === row.chat_id);
        if (!chat) return;
        results.push({
          id: row.id,
          chatId: row.chat_id,
          name: chat.displayName || chat.groupName || 'Чат',
          username: '',
          avatar: chat.groupAvatar || chat.participants[0]?.avatar,
          type: 'message',
          snippet: String(row.content || '').slice(0, 120),
        });
      });

      setGlobalResults(results);
    } catch (error) {
      if (requestId === searchRequestRef.current && __DEV__) {
        console.error('Global search error:', error);
      }
    } finally {
      if (requestId === searchRequestRef.current) setIsSearching(false);
    }
  }, [user, chats]);

  const handleSearchChange = (text: string) => {
    setSearchQuery(text);
    
    if (debounceRef.current) clearTimeout(debounceRef.current);
    
    if (text.startsWith('@') || text.length >= 3) {
      debounceRef.current = setTimeout(() => {
        performGlobalSearch(text);
      }, 400);
    } else {
      setGlobalResults([]);
    }
  };

  useEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    searchRequestRef.current += 1;
  }, []);

  const handleSearchResultPress = async (result: SearchResult) => {
    if (result.type === 'message' && result.chatId) {
      try {
        await ensureChat(result.chatId);
        router.push(`/chat/${result.chatId}?messageId=${result.id}`);
      } catch {
        platformAlert('Ошибка', 'Не удалось открыть сообщение.');
      }
      setSearchQuery('');
      setGlobalResults([]);
      return;
    }

    if (result.type === 'group') {
      router.push(`/chat/${result.id}`);
      setSearchQuery('');
      setGlobalResults([]);
      return;
    }

    // Don't create chat with yourself
    if (result.id === user?.id) {
      platformAlert('Ошибка', 'Нельзя создать чат с самим собой');
      setSearchQuery('');
      setGlobalResults([]);
      return;
    }

    // For users: find or create DM chat
    if (openingDmRef.current) return;
    openingDmRef.current = true;
    try {
      // Check if DM chat already exists
      const { data: existing } = await supabase
        .from('chat_participants')
        .select('chat_id')
        .eq('user_id', user?.id || '');

      const { data: theirChats } = await supabase
        .from('chat_participants')
        .select('chat_id')
        .eq('user_id', result.id);

      if (existing && theirChats) {
        const myChats = new Set(existing.map((e: any) => e.chat_id));
        const commonChat = theirChats.find((t: any) => myChats.has(t.chat_id));
        
        if (commonChat) {
          // Check if this common chat is a DM (not group)
          const { data: chatData } = await supabase
            .from('chats')
            .select('type')
            .eq('id', commonChat.chat_id)
            .single();

          if (chatData?.type === 'dm') {
            router.push(`/chat/${commonChat.chat_id}`);
            setSearchQuery('');
            setGlobalResults([]);
            return;
          }
        }
      }

      // Create new DM chat with a client-generated id
      // (avoiding .select() here — RLS rejects the SELECT on a chat the user is not a member of yet)
      const chatId = randomUUID();

      const { data: createdChatId, error: createDmError } = await supabase.rpc('create_dm_chat', {
        p_chat_id: chatId,
        p_recipient_id: result.id,
      });

      if (createDmError) {
        console.error('Error creating DM:', createDmError);
        platformAlert('Ошибка', 'Не удалось добавить собеседника в чат');
        return;
      }

      // RPC возвращает существующий DM, если переписка уже была — идём именно
      // в него, а не в только что сгенерированный (иначе создаётся «пустой»
      // дубликат, недоступный из списка чатов).
      const targetChatId = typeof createdChatId === 'string' ? createdChatId : chatId;

      await fetchChats();
      router.push(`/chat/${targetChatId}`);
    } catch (error) {
      console.error('Error opening DM:', error);
    } finally {
      openingDmRef.current = false;
    }

    setSearchQuery('');
    setGlobalResults([]);
  };

  const filteredChats = useMemo(() => {
    let result = displayChats.filter((chat) => chat.isSaved !== true);

    const matchesKey = (chat: (typeof displayChats)[number], key: 'personal' | 'groups' | 'unread') => {
      if (key === 'personal') return !chat.isGroup;
      if (key === 'groups') return chat.isGroup;
      return chat.unreadCount > 0;
    };

    if (filter.startsWith('folder:')) {
      const folder = folders.find((f) => f.id === filter.slice('folder:'.length));
      // 'projects' не связан с чатами (проекты — отдельный раздел), поэтому в
      // подборе не участвует, иначе папка показывала бы весь список.
      const keys = (folder?.filters ?? []).filter((k) => k !== 'projects');
      result = folder && keys.length > 0
        ? result.filter((c) => keys.some((k) => matchesKey(c, k)))
        : [];
    } else if (filter === 'personal') {
      result = result.filter(c => !c.isGroup);
    } else if (filter === 'groups') {
      result = result.filter(c => c.isGroup);
    } else if (filter === 'unread') {
      result = result.filter(c => c.unreadCount > 0);
    }

    // Архив — отдельный режим списка. Во всех остальных вкладках архивные
    // чаты скрыты, но остаются на сервере (is_archived).
    result = filter === 'archive'
      ? result.filter((c) => c.isArchived === true)
      : result.filter((c) => c.isArchived !== true);

    if (!searchQuery.trim() || searchQuery.startsWith('@')) {
      return [...result].sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        const aTime = a.lastMessage?.createdAt || a.updatedAt || a.createdAt;
        const bTime = b.lastMessage?.createdAt || b.updatedAt || b.createdAt;
        return new Date(bTime).getTime() - new Date(aTime).getTime();
      });
    }

    const query = searchQuery.toLowerCase().trim();
    return result.filter((chat) => {
      const otherUser = chat.participants[1] || chat.participants[0];
      const name = chat.isGroup ? chat.groupName || 'Группа' : otherUser?.name || '';
      const username = chat.username || otherUser?.username || '';
      const preview = chat.lastMessage?.text || '';
      return [name, username, preview].some(value => value.toLowerCase().includes(query));
    }).sort((a, b) => Number(b.isPinned) - Number(a.isPinned));
  }, [searchQuery, displayChats, filter, folders]);

  const openSavedMessages = async () => {
    if (isOpeningSaved) return;
    setIsOpeningSaved(true);
    try {
      const { data, error } = await supabase.rpc('create_saved_messages');
      if (error) throw error;
      const savedChatId = typeof data === 'string' ? data : data?.id;
      if (!savedChatId) throw new Error('Сервер не вернул чат «Избранное».');
      await ensureChat(savedChatId);
      router.push(`/chat/${savedChatId}`);
    } catch (error: any) {
      platformAlert('Ошибка', error?.message || 'Не удалось открыть «Избранное».');
    } finally {
      setIsOpeningSaved(false);
    }
  };

  const handleChatPress = useCallback((chatId: string) => {
    router.push(`/chat/${chatId}`);
  }, []);

  const handleDeleteChat = useCallback((chatId: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    platformAlert('Удалить чат', 'Чат исчезнет из вашего списка. История собеседника не будет удалена.', [
      { text: 'Отмена', style: 'cancel' },
      { text: 'Удалить', style: 'destructive', onPress: async () => {
        try {
          const { error } = await supabase
            .from('chat_participants')
            .delete()
            .eq('chat_id', chatId)
            .eq('user_id', user?.id || '');
          if (error) throw error;
          useChatStore.getState().setChats(useChatStore.getState().chats.filter(chat => chat.id !== chatId));
        } catch (err) {
          if (__DEV__) console.error(err);
          platformAlert('Ошибка', 'Не удалось удалить чат из списка. Попробуйте ещё раз.');
        }
      }}
    ]);
  }, [user?.id]);

  const handlePinChat = useCallback((chatId: string, isPinned: boolean) => {
    void setChatPinned(chatId, !isPinned).then((ok) => {
      if (!ok) platformAlert('Ошибка', 'Не удалось сохранить закрепление чата.');
    });
  }, [setChatPinned]);

  const renderChatItem = useCallback(({ item }: { item: Chat }) => (
    <ChatListItem
      chat={item}
      onPress={handleChatPress}
      onLongPress={setContextChat}
      onDelete={handleDeleteChat}
      onPin={handlePinChat}
    />
  ), [handleChatPress, handleDeleteChat, handlePinChat]);

  const renderEmptyState = () => {
    if (isChatsLoading) {
      return (
        <View style={styles.skeletonList}>
          {Array.from({ length: 5 }).map((_, index) => (
            <View key={index} style={[styles.skeletonRow, { backgroundColor: colors.surface + '66', borderColor: colors.border + '66' }]}>
              <View style={[styles.skeletonAvatar, { backgroundColor: colors.skeleton }]} />
              <View style={styles.skeletonContent}>
                <View style={[styles.skeletonTitle, { backgroundColor: colors.skeleton }]} />
                <View style={[styles.skeletonPreview, { backgroundColor: colors.skeleton }]} />
              </View>
              <View style={[styles.skeletonTime, { backgroundColor: colors.skeleton }]} />
            </View>
          ))}
        </View>
      );
    }

    if (chatLoadError) {
      return (
        <View style={styles.emptyContainer}>
          <View style={[styles.emptyIcon, { backgroundColor: colors.error + '18' }]}>
            <Ionicons name="cloud-offline-outline" size={30} color={colors.error} />
          </View>
          <Text style={[styles.emptyTitle, { color: colors.text }]}>Не удалось загрузить чаты</Text>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>{chatLoadError}</Text>
          <Pressable
            style={[styles.retryButton, { backgroundColor: colors.primary }]}
            onPress={() => fetchChats()}
            accessibilityRole="button"
            accessibilityLabel="Повторить загрузку чатов"
          >
            <Ionicons name="refresh" size={17} color={colors.onPrimary} />
            <Text style={styles.retryText}>Повторить</Text>
          </Pressable>
        </View>
      );
    }

    if (searchQuery.trim() && !searchQuery.startsWith('@')) {
      return (
        <View style={styles.emptyContainer}>
          <View style={[styles.emptyIcon, { backgroundColor: colors.primary + '18' }]}>
            <Ionicons name="search-outline" size={30} color={colors.primary} />
          </View>
          <Text style={[styles.emptyTitle, { color: colors.text }]}>Ничего не найдено</Text>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Попробуйте другое имя, @username или текст сообщения</Text>
        </View>
      );
    }

    // Папка/фильтр активен, но в ней нет диалогов — не пугаем «Пока нет чатов».
    if (filter !== 'all' && chats.length > 0) {
      return (
        <View style={styles.emptyContainer}>
          <View style={[styles.emptyIcon, { backgroundColor: colors.primary + '18' }]}>
            <Ionicons name="filter-outline" size={30} color={colors.primary} />
          </View>
          <Text style={[styles.emptyTitle, { color: colors.text }]}>Здесь пока нет чатов</Text>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>В этой вкладке нет диалогов. Выберите другую папку или начните новый разговор.</Text>
          <Pressable
            style={[styles.retryButton, { backgroundColor: colors.primary }]}
            onPress={() => setFilter('all')}
            accessibilityRole="button"
            accessibilityLabel="Показать все чаты"
          >
            <Ionicons name="apps-outline" size={17} color={colors.onPrimary} />
            <Text style={styles.retryText}>Показать все чаты</Text>
          </Pressable>
        </View>
      );
    }

    if (archivedCount > 0 && activeChats.length === 0 && filter !== 'archive') {
      return (
        <View style={styles.emptyContainer}>
          <View style={[styles.emptyIcon, { backgroundColor: colors.primary + '18' }]}>
            <Ionicons name="archive-outline" size={30} color={colors.primary} />
          </View>
          <Text style={[styles.emptyTitle, { color: colors.text }]}>Все диалоги в архиве</Text>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Откройте архив, чтобы вернуть чат в основной список.</Text>
          <Pressable
            style={[styles.retryButton, { backgroundColor: colors.primary }]}
            onPress={() => setFilter('archive')}
            accessibilityRole="button"
            accessibilityLabel="Открыть архив чатов"
          >
            <Ionicons name="archive-outline" size={17} color={colors.onPrimary} />
            <Text style={styles.retryText}>Открыть архив</Text>
          </Pressable>
        </View>
      );
    }

    return (
      <View style={styles.emptyContainer}>
        <View style={[styles.emptyIcon, { backgroundColor: colors.primary + '18' }]}>
          <Ionicons name="chatbubbles-outline" size={30} color={colors.primary} />
        </View>
        <Text style={[styles.emptyTitle, { color: colors.text }]}>Пока нет чатов</Text>
        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Найдите пользователя по @username или создайте группу</Text>
        <Pressable
          style={[styles.retryButton, { backgroundColor: colors.primary }]}
          onPress={() => router.push('/create-group')}
          accessibilityRole="button"
          accessibilityLabel="Создать группу"
        >
          <Ionicons name="create-outline" size={17} color={colors.onPrimary} />
          <Text style={styles.retryText}>Создать группу</Text>
        </Pressable>
      </View>
    );
  };

  const isGlobalSearch = searchQuery.trim().length >= 3 || searchQuery.trim().startsWith('@');
  const showGlobalResults = isGlobalSearch && (isSearching || globalResults.length > 0 || searchQuery.startsWith('@'));

  const activeChats = chats.filter((chat) => chat.isArchived !== true && chat.isSaved !== true);
  const archivedCount = chats.filter((chat) => chat.isArchived === true && chat.isSaved !== true).length;
  const unreadTotal = activeChats.reduce((sum, c) => sum + (c.unreadCount || 0), 0);
  const subtitle = activeChats.length === 0
    ? 'Начните новый разговор'
    : unreadTotal > 0
      ? `${unreadTotal} ${pluralRu(unreadTotal, ['непрочитанное', 'непрочитанных', 'непрочитанных'])}`
      : `${activeChats.length} ${pluralRu(activeChats.length, ['диалог', 'диалога', 'диалогов'])}`;

  const renderDesktopWelcome = () => (
    <View style={[styles.desktopWelcome, { borderLeftColor: colors.border }]}>
      <View style={[styles.desktopWelcomeIcon, { backgroundColor: colors.primary + '14', borderColor: colors.primary + '35' }]}>
        <Ionicons name="paper-plane-outline" size={42} color={colors.primary} />
      </View>
      <Text style={[styles.desktopWelcomeTitle, { color: colors.text }]}>Выберите чат</Text>
      <Text style={[styles.desktopWelcomeText, { color: colors.textSecondary }]}>
        Откройте диалог слева или начните новый разговор. Здесь появится история сообщений.
      </Text>
      <Pressable
        style={[styles.desktopWelcomeButton, { backgroundColor: colors.primary }]}
        onPress={() => router.push('/create-group')}
        accessibilityRole="button"
        accessibilityLabel="Новый чат"
      >
        <Ionicons name="add" size={18} color={colors.onPrimary} />
        <Text style={[styles.desktopWelcomeButtonText, { color: colors.onPrimary }]}>Новый чат</Text>
      </Pressable>
    </View>
  );

  const renderHeader = () => (
    <GlassSurface
      style={[
        styles.headerShell,
        isWide ? styles.headerWide : undefined,
      ]}
      intensity={42}
    >
      <View style={styles.headerTop}>
        <View style={styles.titleBlock}>
          <Text style={[styles.title, { color: colors.text }]}>{t('chats.title')}</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            {subtitle}
          </Text>
        </View>
        <View style={styles.headerActions}>
          <Pressable
            style={({ pressed }) => [
              styles.headerButton,
              { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
              pressed && { transform: [{ scale: 0.94 }], opacity: 0.85 },
            ]}
            onPress={() => router.push('/bot-father')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Мастер создания ботов"
          >
            <Ionicons name="sparkles-outline" size={21} color={colors.primary} />
          </Pressable>
          <Pressable
            style={({ pressed }) => [
              styles.headerButton,
              { backgroundColor: colors.primary, borderColor: 'transparent' },
              pressed && { transform: [{ scale: 0.94 }], opacity: 0.9 },
            ]}
            onPress={() => router.push('/create-group')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Создать новый чат"
          >
            <Ionicons name="add" size={24} color={colors.onPrimary} />
          </Pressable>
        </View>
      </View>
      <View style={[styles.header, { paddingHorizontal: 20 }]}>
        <SearchBar
          value={searchQuery}
          onChangeText={handleSearchChange}
          placeholder={t('chats.search_placeholder')}
          style={{ borderRadius: Layout.radius.lg }}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filtersRow} contentContainerStyle={styles.filtersContainer}>
          {([
            { key: 'all' as const, label: t('chats.filter_all') },
            ...folders.map((folder) => ({ key: `folder:${folder.id}` as const, label: folder.name })),
            { key: 'unread' as const, label: t('chats.filter_unread') },
            ...(archivedCount > 0 ? [{ key: 'archive' as const, label: `Архив (${archivedCount})` }] : []),
          ]).map(f => (
            <Pressable
              key={f.key}
              style={({ pressed }) => [
                styles.filterChip,
                filter === f.key ? { backgroundColor: colors.primary } : { backgroundColor: colors.surfaceSecondary },
                pressed && { opacity: 0.75 },
              ]}
              onPress={() => {
                haptic('selection');
                setFilter(f.key);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: filter === f.key }}
            >
              <Text style={[styles.filterText, { color: colors.textSecondary }, filter === f.key && { color: colors.onPrimary, fontWeight: Layout.fontWeight.semibold }]}>
                {f.label}
              </Text>
            </Pressable>
          ))}
          <Pressable
            style={({ pressed }) => [
              styles.filterChip,
              { backgroundColor: colors.surfaceSecondary },
              pressed && { opacity: 0.75 },
            ]}
            onPress={() => router.push('/settings/folders')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Управление папками чатов"
          >
            <Ionicons name="add" size={16} color={colors.textSecondary} />
          </Pressable>
        </ScrollView>
      </View>

      {filter === 'all' && !searchQuery.trim() && (
        <Pressable
          style={({ pressed }) => [
            styles.savedRow,
            { backgroundColor: colors.surface, borderColor: colors.border },
            pressed && { opacity: 0.8 },
          ]}
          onPress={openSavedMessages}
          disabled={isOpeningSaved}
          accessibilityRole="button"
          accessibilityLabel="Открыть Избранное"
          accessibilityState={{ disabled: isOpeningSaved, busy: isOpeningSaved }}
        >
          <View style={[styles.savedIcon, { backgroundColor: colors.primary }]}>
            <Ionicons name="bookmark" size={20} color={colors.onPrimary} />
          </View>
          <View style={styles.savedTextContainer}>
            <Text style={[styles.savedTitle, { color: colors.text }]}>Избранное</Text>
            <Text style={[styles.savedSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
              Заметки, ссылки и файлы
            </Text>
          </View>
          {isOpeningSaved ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
          )}
        </Pressable>
      )}

      {/* Global Search Results */}
      {showGlobalResults && (
        <View style={[styles.globalSearchContainer, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.globalSearchHeader}>
            <Ionicons name="globe-outline" size={16} color={colors.primary} />
            <Text style={[styles.globalSearchTitle, { color: colors.primary }]}>Глобальный поиск</Text>
          </View>
          {isSearching ? (
            <View style={styles.searchingRow}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={[styles.searchingText, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">
                Ищем...
              </Text>
            </View>
          ) : globalResults.length === 0 ? (
            <Text style={[styles.noResultsText, { color: colors.textTertiary }]} accessibilityLiveRegion="polite">
              Ничего не найдено
            </Text>
          ) : (
            globalResults.map((result) => (
              <Pressable 
                key={`${result.type}-${result.id}`}
                style={({ pressed }) => [
                  styles.searchResultRow, 
                  { backgroundColor: pressed ? colors.surfaceSecondary : 'transparent' }
                ]}
                onPress={() => handleSearchResultPress(result)}
                accessibilityRole="button"
                accessibilityLabel={`${result.name}${result.username ? `, @${result.username}` : ''}${result.snippet ? `, ${result.snippet}` : ''}. ${
                  result.type === 'user' ? 'Пользователь' : result.type === 'message' ? 'Сообщение' : 'Группа'
                }`}
              >
                <Avatar name={result.name} uri={result.avatar} size="md" />
                <View style={styles.searchResultInfo}>
                  <Text style={[styles.searchResultName, { color: colors.text }]}>{result.name}</Text>
                  {result.username ? (
                    <Text style={[styles.searchResultUsername, { color: colors.textSecondary }]}>@{result.username}</Text>
                  ) : result.snippet ? (
                    <Text style={[styles.searchResultUsername, { color: colors.textSecondary }]} numberOfLines={1}>
                      {result.snippet}
                    </Text>
                  ) : null}
                </View>
                <View style={[styles.typeBadge, { backgroundColor: result.type === 'user' ? colors.primary + '20' : result.type === 'message' ? colors.success + '20' : '#FFD700' + '20' }]}>
                  <Text style={[styles.typeBadgeText, { color: result.type === 'user' ? colors.primary : result.type === 'message' ? colors.success : '#FFD700' }]}>
                    {result.type === 'user' ? 'Пользователь' : result.type === 'message' ? 'Сообщение' : 'Группа'}
                  </Text>
                </View>
              </Pressable>
            ))
          )}
        </View>
      )}
    </GlassSurface>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.contentRow, showDesktopSplit && styles.contentRowDesktop]}>
        <View
          style={[
            styles.listPane,
            showDesktopSplit && {
              width: listPaneWidth,
              flexBasis: listPaneWidth,
              flexGrow: 0,
              flexShrink: 0,
              borderRightWidth: StyleSheet.hairlineWidth,
              borderRightColor: colors.border,
            },
          ]}
        >
      <FlashList
        data={filteredChats}
        style={!showDesktopSplit && isWide ? styles.listWide : styles.listFill}
        keyExtractor={chatKeyExtractor}
        renderItem={renderChatItem}
        drawDistance={600}
        ListHeaderComponent={renderHeader}
        ItemSeparatorComponent={renderChatSeparator}
        contentContainerStyle={[styles.listContent, { flexGrow: 1 }]}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={renderEmptyState}
      />
        </View>
        {showDesktopSplit && renderDesktopWelcome()}
      </View>

      <Modal
        visible={Boolean(contextChat)}
        transparent
        animationType="fade"
        onRequestClose={() => setContextChat(null)}
      >
        <Pressable style={styles.contextBackdrop} onPress={() => setContextChat(null)} accessible={false}>
          <Pressable
            style={[styles.contextSheet, { backgroundColor: colors.surface, borderColor: colors.border }]}
            onPress={(event) => event.stopPropagation()}
            accessibilityViewIsModal
            onAccessibilityEscape={() => setContextChat(null)}
          >
            <Text
              style={[styles.contextTitle, { color: colors.textSecondary }]}
              numberOfLines={1}
              accessibilityRole="header"
            >
              {contextChat?.displayName || contextChat?.groupName || 'Чат'}
            </Text>
            {contextChat && [
              {
                icon: contextChat.isPinned ? 'pin-outline' : 'pin',
                label: contextChat.isPinned ? 'Открепить' : 'Закрепить',
                color: colors.text,
                run: () => setChatPinned(contextChat.id, !contextChat.isPinned),
              },
              {
                icon: contextChat.isMuted ? 'notifications-outline' : 'notifications-off-outline',
                label: contextChat.isMuted ? 'Включить уведомления' : 'Без звука',
                color: colors.text,
                run: () => setChatMuted(contextChat.id, !contextChat.isMuted),
              },
              {
                icon: contextChat.isArchived ? 'archive-outline' : 'archive',
                label: contextChat.isArchived ? 'Вернуть из архива' : 'В архив',
                color: colors.text,
                run: () => setChatArchived(contextChat.id, !contextChat.isArchived),
              },
              {
                icon: 'trash-outline',
                label: 'Удалить чат',
                color: '#FF3B30',
                run: async () => {
                  handleDeleteChat(contextChat.id);
                  return true;
                },
              },
            ].map((action) => (
              <Pressable
                key={action.label}
                style={({ pressed }) => [
                  styles.contextRow,
                  { borderTopColor: colors.border, backgroundColor: pressed ? colors.surfaceSecondary : 'transparent' },
                ]}
                onPress={async () => {
                  setContextChat(null);
                  const ok = await action.run();
                  if (!ok) {
                    platformAlert('Ошибка', 'Не удалось сохранить настройку чата.');
                  }
                }}
                accessibilityRole="button"
                accessibilityLabel={action.label}
              >
                <Ionicons name={action.icon as any} size={21} color={action.color} />
                <Text style={[styles.contextRowText, { color: action.color }]}>{action.label}</Text>
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  contentRow: {
    flex: 1,
  },
  contentRowDesktop: {
    flexDirection: 'row',
  },
  listPane: {
    flex: 1,
    minWidth: 0,
  },
  listFill: {
    flex: 1,
  },
  desktopWelcome: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Layout.spacing['3xl'],
    borderLeftWidth: StyleSheet.hairlineWidth,
  },
  desktopWelcomeIcon: {
    width: 92,
    height: 92,
    borderRadius: 46,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Layout.spacing.xl,
    borderWidth: StyleSheet.hairlineWidth,
  },
  desktopWelcomeTitle: {
    fontSize: 22,
    fontWeight: Layout.fontWeight.bold,
    marginBottom: Layout.spacing.sm,
  },
  desktopWelcomeText: {
    maxWidth: 360,
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 21,
    marginBottom: Layout.spacing.xl,
  },
  desktopWelcomeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Layout.spacing.xl,
    paddingVertical: 11,
    borderRadius: Layout.radius.chip,
  },
  desktopWelcomeButtonText: {
    fontSize: 14,
    fontWeight: Layout.fontWeight.semibold,
  },
  headerWide: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center' as const,
  },
  headerShell: {
    marginHorizontal: Layout.spacing.md,
    marginBottom: Layout.spacing.md,
    // 28 → 16: панель под заголовком/поиском была заметно «толще», чем в компактном стиле.
    borderRadius: 12,
  },
  listWide: {
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center' as const,
  },
  header: {
    paddingTop: Layout.spacing.xs,
    paddingBottom: Layout.spacing.sm,
    ...Platform.select({
      web: {
        maxWidth: 600,
        alignSelf: 'center' as const,
        width: '100%',
      },
    }),
  },
  headerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    // Один гаттер с поиском и чипами ниже (20): раньше заголовок стоял на 16 и «плясал».
    paddingHorizontal: Layout.spacing.xl,
    marginBottom: Layout.spacing.md,
  },
  titleBlock: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: Layout.fontSize['2xl'],
    fontWeight: Layout.fontWeight.bold,
  },
  subtitle: {
    fontSize: 13,
    fontWeight: '500',
    // Счётчики («3 непрочитанных») не должны дёргаться при смене цифр.
    fontVariant: ['tabular-nums'],
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
  },
  headerButton: {
    width: 40,
    height: 40,
    // Круглые, как в системных шапках: 40 × 2 = 20 радиус.
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    paddingBottom: Layout.spacing['2xl'],
    ...Platform.select({
      web: {
        maxWidth: 600,
        alignSelf: 'center' as const,
        width: '100%',
      },
    }),
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    // Контейнер FlashList растягивается (contentContainerStyle flexGrow),
    // а пустой блок добирает его высоту и встаёт по центру на любом экране.
    flexGrow: 1,
    paddingHorizontal: Layout.spacing['2xl'],
    paddingTop: Layout.spacing['3xl'],
    paddingBottom: Layout.spacing['2xl'],
    gap: Layout.spacing.sm,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: Layout.radius['2xl'],
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Layout.spacing.sm,
  },
  emptyTitle: {
    fontSize: Layout.fontSize.md,
    fontWeight: Layout.fontWeight.semibold,
    textAlign: 'center',
  },
  emptyText: {
    fontSize: Layout.fontSize.sm,
    lineHeight: 19,
    textAlign: 'center',
    maxWidth: 300,
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.xs,
    marginTop: Layout.spacing.md,
    paddingHorizontal: Layout.spacing.lg,
    paddingVertical: Layout.spacing.sm,
    borderRadius: Layout.radius.chip,
  },
  retryText: {
    // Цвет на заливке primary (см. Colors.onPrimary): белый даёт 2.6:1.
    color: '#08192B',
    fontSize: Layout.fontSize.sm,
    fontWeight: Layout.fontWeight.semibold,
  },
  skeletonList: {
    paddingTop: Layout.spacing.sm,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: Layout.spacing.md,
    marginVertical: 4,
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: 10,
    borderRadius: Layout.radius.xl,
  },
  skeletonAvatar: {
    // Реальные строки рендерят avatar.md = 44; 56 прыгало правее при загрузке.
    width: Layout.avatar.md,
    height: Layout.avatar.md,
    borderRadius: Layout.avatar.md / 2,
  },
  skeletonContent: {
    flex: 1,
    gap: Layout.spacing.sm,
    marginLeft: Layout.spacing.md,
  },
  skeletonTitle: {
    width: '52%',
    height: 13,
    borderRadius: 7,
  },
  skeletonPreview: {
    width: '78%',
    height: 10,
    borderRadius: 5,
  },
  skeletonTime: {
    width: 34,
    height: 9,
    borderRadius: 5,
  },
  // Горизонтальный ScrollView не должен расти в колонке шапки.
  filtersRow: { flexGrow: 0, flexShrink: 0 },
  filtersContainer: {
    // Шапка-обёртка уже даёт 20px слева; паддинг 16 внутри «приклеивал»
    // чипы к оси 48px, тогда как поиск и заголовок стоят на 32px.
    paddingHorizontal: 0,
    paddingRight: Layout.spacing.lg,
    // Поиск подожмит чипы вплотную — дышим 8px перед первым чипом.
    paddingTop: Layout.spacing.sm,
    paddingBottom: Layout.spacing.md,
    gap: Layout.spacing.sm,
  },
  filterChip: {
    // Компактные табы, как папки в компактном стиле: ~34px вместо 40.
    // Ребро несёт заливка (surfaceSecondary/primary), а не бордер —
    // на стеклянной шапке без рамок чипы выглядят бесшовно.
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: Layout.radius.chip,
  },
  filterText: {
    fontSize: 14,
    fontWeight: Layout.fontWeight.medium,
    color: '#888',
  },
  // Global search styles
  globalSearchContainer: {
    marginHorizontal: Layout.spacing.md,
    borderRadius: Layout.radius.xl,
    overflow: 'hidden',
    marginBottom: Layout.spacing.md,
  },
  globalSearchHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
    paddingHorizontal: Layout.spacing.lg,
    paddingVertical: Layout.spacing.md,
  },
  globalSearchTitle: {
    fontSize: 13,
    fontWeight: Layout.fontWeight.semibold,
    textTransform: 'uppercase',
  },
  searchingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
    padding: Layout.spacing.lg,
  },
  searchingText: {
    fontSize: 14,
  },
  noResultsText: {
    padding: Layout.spacing.lg,
    fontSize: 14,
    textAlign: 'center',
  },
  searchResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.lg,
    paddingVertical: Layout.spacing.md,
    gap: Layout.spacing.md,
  },
  searchResultInfo: {
    flex: 1,
  },
  searchResultName: {
    fontSize: 15,
    fontWeight: Layout.fontWeight.semibold,
  },
  searchResultUsername: {
    fontSize: 13,
    marginTop: Layout.spacing.xs,
  },
  typeBadge: {
    paddingHorizontal: Layout.spacing.sm,
    paddingVertical: Layout.spacing.xs,
    borderRadius: Layout.radius.chip,
  },
  typeBadgeText: {
    fontSize: 11,
    fontWeight: Layout.fontWeight.semibold,
  },
  contextBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
    padding: Layout.spacing.lg,
  },
  contextSheet: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    borderRadius: Layout.radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    marginBottom: Layout.spacing.lg,
  },
  contextTitle: {
    fontSize: 13,
    fontWeight: Layout.fontWeight.semibold,
    paddingHorizontal: Layout.spacing.lg,
    paddingVertical: Layout.spacing.md,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  contextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.md,
    paddingHorizontal: Layout.spacing.lg,
    paddingVertical: Layout.spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  contextRowText: {
    fontSize: 16,
    fontWeight: Layout.fontWeight.medium,
  },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.md,
    marginHorizontal: Layout.spacing.lg,
    marginBottom: Layout.spacing.sm,
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.sm,
    borderRadius: Layout.radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
  },
  savedIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savedTextContainer: {
    flex: 1,
  },
  savedTitle: {
    fontSize: 15,
    fontWeight: Layout.fontWeight.semibold,
  },
  savedSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
});
