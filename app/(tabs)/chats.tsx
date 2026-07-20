// ============================================================
// Chats Screen — Main chat list with Global @username Search
// ============================================================

import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import type { Chat } from '@/types';
import {
  View,
  Text,
  StyleSheet,
  Platform,
  Pressable,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { SearchBar, ChatListItem, Divider, Avatar, SafeScreen } from '@/components/ui';
import { useChatStore } from '@/store/useChatStore';
import { useAuthStore } from '@/store/useAuthStore';
import { supabase } from '@/lib/supabase';
import { useTranslation } from 'react-i18next';
import { platformAlert } from '@/lib/platformAlert';

interface SearchResult {
  id: string;
  username: string;
  name: string;
  avatar?: string;
  type: 'user' | 'group';
}

// Stable separator so it isn't recreated every render (defeats list recycling).
const ChatSeparator = () => (
  <Divider marginLeft={Layout.spacing.lg + Layout.avatar.lg + Layout.spacing.md} />
);

export default function ChatsScreen() {
  const { colors } = useAppTheme();
  const [searchQuery, setSearchQuery] = useState('');
  const { t } = useTranslation();
  const user = useAuthStore((state) => state.user);
  
  const chats = useChatStore((state) => state.chats);
  const displayChats = chats;
  const fetchChats = useChatStore((state) => state.fetchChats);
  const [filter, setFilter] = useState<'all' | 'personal' | 'groups' | 'unread'>('all');

  const subscribeToMessages = useChatStore((state) => state.subscribeToMessages);
  const unsubscribeFromMessages = useChatStore((state) => state.unsubscribeFromMessages);

  // Global search state
  const [globalResults, setGlobalResults] = useState<SearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    fetchChats();
    subscribeToMessages();
    
    return () => {
      unsubscribeFromMessages();
    };
  }, []);

  // Global search when query starts with @ or has 3+ characters
  const performGlobalSearch = useCallback(async (query: string) => {
    const cleanQuery = query.replace(/^@/, '').trim();
    if (cleanQuery.length < 2) {
      setGlobalResults([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    try {
      // Search users
      const { data: users } = await supabase
        .from('profiles')
        .select('id, username, avatar_url')
        .or(`username.ilike.%${cleanQuery}%`)
        .neq('id', user?.id || '')
        .limit(10);

      // Search group chats
      const { data: groups } = await supabase
        .from('chats')
        .select('id, name, username, avatar_url')
        .eq('type', 'group')
        .or(`username.ilike.%${cleanQuery}%,name.ilike.%${cleanQuery}%`)
        .limit(5);

      const results: SearchResult[] = [];
      
      if (users) {
        users.forEach((u: any) => {
          results.push({
            id: u.id,
            username: u.username || '',
            name: u.username || 'Unknown',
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

      setGlobalResults(results);
    } catch (error) {
      console.error('Global search error:', error);
    } finally {
      setIsSearching(false);
    }
  }, [user]);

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

  const handleSearchResultPress = async (result: SearchResult) => {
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

      // Create-or-reuse the DM via a SECURITY DEFINER RPC (direct inserts into
      // chat_participants are locked down to prevent self-joining arbitrary chats).
      const { data: newChatId, error: chatError } = await supabase.rpc('create_direct_chat', {
        _other_user_id: result.id,
      });

      if (chatError || !newChatId) {
        console.error('Error creating chat:', chatError);
        return;
      }

      await fetchChats();
      router.push(`/chat/${newChatId}`);
    } catch (error) {
      console.error('Error opening DM:', error);
    }

    setSearchQuery('');
    setGlobalResults([]);
  };

  const filteredChats = useMemo(() => {
    let result = displayChats;

    if (filter === 'personal') {
      result = result.filter(c => !c.isGroup);
    } else if (filter === 'groups') {
      result = result.filter(c => c.isGroup);
    } else if (filter === 'unread') {
      result = result.filter(c => c.unreadCount > 0);
    }

    if (!searchQuery.trim() || searchQuery.startsWith('@')) return result;

    const query = searchQuery.toLowerCase();
    return result.filter((chat) => {
      const otherUser = chat.participants[1] || chat.participants[0];
      const name = chat.isGroup ? chat.groupName || 'Группа' : otherUser.name;
      return name.toLowerCase().includes(query);
    });
  }, [searchQuery, displayChats, filter]);

  const handleChatPress = useCallback((chatId: string) => {
    router.push(`/chat/${chatId}`);
  }, []);

  const renderChatItem = useCallback(
    ({ item }: { item: Chat }) => <ChatListItem chat={item} onPress={handleChatPress} />,
    [handleChatPress],
  );

  const showGlobalResults = globalResults.length > 0 || (isSearching && searchQuery.length >= 2);

  const renderHeader = () => (
    <View style={styles.header}>
      <View style={styles.headerTop}>
        <Text style={[styles.title, { color: colors.text }]}>{t('chats.title')}</Text>
        <View style={styles.headerActions}>
          <Pressable 
            style={styles.headerButton}
            onPress={() => router.push('/bot-father')}
            hitSlop={8}
          >
            <Ionicons name="hardware-chip-outline" size={24} color={colors.primary} />
          </Pressable>
          <Pressable 
            style={styles.headerButton}
            onPress={() => router.push('/create-group')}
            hitSlop={8}
          >
            <Ionicons name="create-outline" size={24} color={colors.primary} />
          </Pressable>
        </View>
      </View>
      <View style={[styles.header, { paddingHorizontal: 20 }]}>
        <SearchBar 
          value={searchQuery}
          onChangeText={handleSearchChange}
          placeholder={t('chats.search') + ' или @username'}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filtersContainer}>
          {(['all', 'personal', 'groups', 'unread'] as const).map(f => (
            <Pressable 
              key={f}
              style={[styles.filterChip, { backgroundColor: colors.surface }, filter === f && { backgroundColor: colors.primary }]}
              onPress={() => setFilter(f)}
            >
              <Text style={[styles.filterText, { color: colors.textSecondary }, filter === f && { color: '#FFF' }]}>
                {t(`chats.filter_${f}`)}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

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
              <Text style={[styles.searchingText, { color: colors.textSecondary }]}>Ищем...</Text>
            </View>
          ) : globalResults.length === 0 ? (
            <Text style={[styles.noResultsText, { color: colors.textTertiary }]}>Ничего не найдено</Text>
          ) : (
            globalResults.map((result) => (
              <Pressable 
                key={`${result.type}-${result.id}`}
                style={({ pressed }) => [
                  styles.searchResultRow, 
                  { backgroundColor: pressed ? colors.surfaceSecondary : 'transparent' }
                ]}
                onPress={() => handleSearchResultPress(result)}
              >
                <Avatar name={result.name} uri={result.avatar} size="md" />
                <View style={styles.searchResultInfo}>
                  <Text style={[styles.searchResultName, { color: colors.text }]}>{result.name}</Text>
                  {result.username ? (
                    <Text style={[styles.searchResultUsername, { color: colors.textSecondary }]}>@{result.username}</Text>
                  ) : null}
                </View>
                <View style={[styles.typeBadge, { backgroundColor: result.type === 'user' ? colors.primary + '20' : '#FFD700' + '20' }]}>
                  <Text style={[styles.typeBadgeText, { color: result.type === 'user' ? colors.primary : '#FFD700' }]}>
                    {result.type === 'user' ? 'Пользователь' : 'Группа'}
                  </Text>
                </View>
              </Pressable>
            ))
          )}
        </View>
      )}
    </View>
  );

  return (
    <SafeScreen edges={['top']} style={[styles.container, { backgroundColor: colors.background }]}>
      <FlashList
        data={filteredChats}
        keyExtractor={(item) => item.id}
        renderItem={renderChatItem}
        ListHeaderComponent={renderHeader}
        ItemSeparatorComponent={ChatSeparator}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Ionicons name="search-outline" size={48} color={colors.textTertiary} />
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              Чаты не найдены
            </Text>
          </View>
        }
      />
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingTop: Platform.OS === 'android' ? 16 : Layout.spacing.sm,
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
    paddingHorizontal: 20,
    marginBottom: 12,
  },
  title: {
    fontSize: Layout.fontSize['3xl'],
    fontWeight: '700',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerButton: {
    padding: Layout.spacing.xs,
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
    paddingTop: Layout.spacing['5xl'],
  },
  emptyText: {
    marginTop: Layout.spacing.md,
    fontSize: Layout.fontSize.md,
  },
  filtersContainer: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: 'rgba(150, 150, 150, 0.1)',
  },
  filterText: {
    fontSize: 14,
    fontWeight: '500',
    color: '#888',
  },
  // Global search styles
  globalSearchContainer: {
    marginHorizontal: Layout.spacing.md,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: Layout.spacing.md,
  },
  globalSearchHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  globalSearchTitle: {
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  searchingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 16,
  },
  searchingText: {
    fontSize: 14,
  },
  noResultsText: {
    padding: 16,
    fontSize: 14,
    textAlign: 'center',
  },
  searchResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 12,
  },
  searchResultInfo: {
    flex: 1,
  },
  searchResultName: {
    fontSize: 15,
    fontWeight: '600',
  },
  searchResultUsername: {
    fontSize: 13,
    marginTop: 1,
  },
  typeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  typeBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
});
