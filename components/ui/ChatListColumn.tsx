import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useChatStore } from '@/store/useChatStore';
import { ChatListItem } from '@/components/ui/ChatListItem';
import { SearchBar } from '@/components/ui/SearchBar';
import { router, useLocalSearchParams } from 'expo-router';
import { Layout } from '@/constants/Layout';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useResponsive } from '@/hooks/useResponsive';

export function ChatListColumn() {
  const { colors } = useAppTheme();
  const chats = useChatStore(state => state.chats);
  const { listPaneWidth } = useResponsive();
  const { id } = useLocalSearchParams(); // to highlight active chat
  const [searchQuery, setSearchQuery] = useState('');
  const { t } = useTranslation();

  const filteredChats = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const visibleChats = chats.filter((chat) => chat.isArchived !== true);
    const result = query
      ? visibleChats.filter(chat => {
          const otherUser = chat.participants[0];
          const values = [
            chat.displayName,
            chat.groupName,
            chat.username,
            otherUser?.name,
            otherUser?.username,
            chat.lastMessage?.text,
          ];
          return values.some(value => value?.toLowerCase().includes(query));
        })
      : visibleChats;

    return [...result].sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      const aTime = a.lastMessage?.createdAt || a.updatedAt || a.createdAt;
      const bTime = b.lastMessage?.createdAt || b.updatedAt || b.createdAt;
      return new Date(bTime).getTime() - new Date(aTime).getTime();
    });
  }, [chats, searchQuery]);

  const projects = useMemo(() => filteredChats.filter(c => c.isGroup), [filteredChats]);
  const directs = useMemo(() => filteredChats.filter(c => !c.isGroup), [filteredChats]);

  return (
    <View style={[styles.container, { width: listPaneWidth, backgroundColor: colors.surfaceSecondary, borderRightColor: colors.border }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>{t('chats.title')}</Text>
        <Pressable
          onPress={() => router.push('/create-group')}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Создать чат"
        >
          <Ionicons name="create-outline" size={20} color={colors.icon} />
        </Pressable>
      </View>
      <View style={styles.search}>
        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={t('chats.search')}
        />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 20 }}>
        {/* Projects Section */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="chevron-down" size={16} color={colors.icon} />
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>Группы</Text>
            <Ionicons name="add" size={16} color={colors.icon} style={{ marginLeft: 'auto' }} />
          </View>
          {projects.map(chat => (
            <View key={chat.id} style={chat.id === id ? { backgroundColor: colors.surface, borderRadius: Layout.radius.xl } : {}}>
              <ChatListItem chat={chat} onPress={() => router.push(`/chat/${chat.id}`)} />
            </View>
          ))}
        </View>

        {/* Direct Messages Section */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="chevron-down" size={16} color={colors.icon} />
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>Личные чаты</Text>
            <Ionicons name="add" size={16} color={colors.icon} style={{ marginLeft: 'auto' }} />
          </View>
          {directs.map(chat => (
            <View key={chat.id} style={chat.id === id ? { backgroundColor: colors.surface, borderRadius: Layout.radius.xl } : {}}>
              <ChatListItem chat={chat} onPress={() => router.push(`/chat/${chat.id}`)} />
            </View>
          ))}
        </View>
        {filteredChats.length === 0 && (
          <View style={styles.emptyState}>
            <Ionicons name="search-outline" size={28} color={colors.textTertiary} />
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>Ничего не найдено</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    height: '100%',
    borderRightWidth: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    // Единая ось 12 с поисковой строкой и заголовками секций: 16 у header
    // при 12 у «search» ронял строку «Чаты» левее/правее всей колонки.
    padding: Layout.spacing.md,
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
  },
  search: {
    paddingHorizontal: Layout.spacing.md,
    marginBottom: Layout.spacing.md,
  },
  section: {
    marginBottom: Layout.spacing.xl,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.md,
    marginBottom: 8,
    gap: 8,
  },
  sectionTitle: {
    color: '#888',
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: Layout.spacing['3xl'],
    gap: Layout.spacing.sm,
  },
  emptyText: {
    fontSize: 13,
  },
});
