import React, { useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useChatStore } from '@/store/useChatStore';
import { ChatListItem } from '@/components/ui/ChatListItem';
import { SearchBar } from '@/components/ui/SearchBar';
import { router, useLocalSearchParams } from 'expo-router';
import { Layout } from '@/constants/Layout';
import { Ionicons } from '@expo/vector-icons';

export function ChatListColumn() {
  const { colors } = useAppTheme();
  const chats = useChatStore(state => state.chats);
  const { id } = useLocalSearchParams(); // to highlight active chat

  const projects = useMemo(() => chats.filter(c => c.isGroup), [chats]);
  const directs = useMemo(() => chats.filter(c => !c.isGroup), [chats]);

  return (
    <View style={[styles.container, { backgroundColor: colors.surfaceSecondary, borderRightColor: colors.border }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>Projects</Text>
        <Ionicons name="create-outline" size={20} color={colors.icon} />
      </View>
      <View style={styles.search}>
        <SearchBar value="" onChangeText={() => {}} placeholder="Search" />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 20 }}>
        {/* Projects Section */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="chevron-down" size={16} color={colors.icon} />
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>Discussion</Text>
            <Ionicons name="add" size={16} color={colors.icon} style={{ marginLeft: 'auto' }} />
          </View>
          {projects.map(chat => (
            <View key={chat.id} style={chat.id === id ? { backgroundColor: colors.surface, borderRadius: 8 } : {}}>
              <ChatListItem chat={chat} onPress={() => router.push(`/chat/${chat.id}`)} />
            </View>
          ))}
        </View>

        {/* Direct Messages Section */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="chevron-down" size={16} color={colors.icon} />
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>Direct messages</Text>
            <Ionicons name="add" size={16} color={colors.icon} style={{ marginLeft: 'auto' }} />
          </View>
          {directs.map(chat => (
            <View key={chat.id} style={chat.id === id ? { backgroundColor: colors.surface, borderRadius: 8 } : {}}>
              <ChatListItem chat={chat} onPress={() => router.push(`/chat/${chat.id}`)} />
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: 320,
    height: '100%',
    borderRightWidth: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Layout.spacing.lg,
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
});
