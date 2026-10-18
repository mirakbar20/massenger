// ============================================================
// BlockedUsersScreen — список заблокированных пользователей
// ============================================================

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useAuthStore } from '@/store/useAuthStore';
import { supabase } from '@/lib/supabase';
import { Avatar, Divider } from '@/components/ui';
import { platformAlert } from '@/lib/platformAlert';

interface BlockedUser {
  blockId: string; // id строки в blocked_users
  userId: string;
  username: string;
  fullName: string;
  avatarUrl?: string;
  blockedAt: string;
}

export default function BlockedUsersScreen() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const user = useAuthStore((state) => state.user);
  const [blocked, setBlocked] = useState<BlockedUser[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchBlocked = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      // 1. Строки блокировок текущего пользователя
      const { data: rows, error } = await supabase
        .from('blocked_users')
        .select('id, blocked_id, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false });

      if (error || !rows || rows.length === 0) {
        setBlocked([]);
        return;
      }

      // 2. Профили заблокированных
      const ids = rows.map((r: any) => r.blocked_id);
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, username, full_name, avatar_url')
        .in('id', ids);

      const profileMap = new Map((profiles || []).map((p: any) => [p.id, p]));
      setBlocked(
        rows.map((r: any) => {
          const p = profileMap.get(r.blocked_id);
          return {
            blockId: r.id,
            userId: r.blocked_id,
            username: p?.username || '',
            fullName: p?.full_name || p?.username || 'Пользователь',
            avatarUrl: p?.avatar_url,
            blockedAt: r.created_at,
          };
        })
      );
    } catch (err) {
      if (__DEV__) console.warn('[Blocked] fetch error:', err);
      platformAlert('Ошибка', 'Не удалось загрузить список');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchBlocked();
  }, [fetchBlocked]);

  const handleUnblock = (item: BlockedUser) => {
    platformAlert(
      'Разблокировать?',
      `${item.fullName} снова сможет писать вам`,
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Разблокировать',
          onPress: async () => {
            // Оптимистично убираем из списка
            setBlocked((prev) => prev.filter((b) => b.blockId !== item.blockId));
            const { error } = await supabase
              .from('blocked_users')
              .delete()
              .eq('id', item.blockId);
            if (error) {
              if (__DEV__) console.warn('[Blocked] unblock error:', error);
              platformAlert('Ошибка', 'Не удалось разблокировать');
              fetchBlocked(); // восстановить актуальное состояние
            }
          },
        },
      ]
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border, paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={12}>
          <Ionicons name="chevron-back" size={28} color={colors.primary} />
          <Text style={[styles.backText, { color: colors.primary }]}>Назад</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>Заблокированные</Text>
        <View style={styles.headerRightPlaceholder} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlashList
          data={blocked}
          keyExtractor={(item) => item.blockId}
          ItemSeparatorComponent={() => <Divider marginLeft={72} />}
          contentContainerStyle={blocked.length === 0 && styles.center}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <Avatar uri={item.avatarUrl} name={item.fullName} size="md" />
              <View style={styles.rowInfo}>
                <Text style={[styles.rowName, { color: colors.text }]}>{item.fullName}</Text>
                {item.username ? (
                  <Text style={[styles.rowUsername, { color: colors.textSecondary }]}>@{item.username}</Text>
                ) : null}
              </View>
              <Pressable
                style={[styles.unblockBtn, { borderColor: colors.primary }]}
                onPress={() => handleUnblock(item)}
              >
                <Text style={[styles.unblockText, { color: colors.primary }]}>Разблокировать</Text>
              </Pressable>
            </View>
          )}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Ionicons name="hand-left-outline" size={48} color={colors.textTertiary} />
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                Список пуст
              </Text>
              <Text style={[styles.emptyHint, { color: colors.textTertiary }]}>
                Заблокировать пользователя можно из его профиля в чате
              </Text>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 70,
  },
  backText: { fontSize: 16 },
  title: {
    fontSize: 18,
    fontWeight: '600',
    textAlign: 'center',
  },
  headerRightPlaceholder: {
    minWidth: 70,
  },
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  rowInfo: { flex: 1 },
  rowName: { fontSize: 16, fontWeight: '600' },
  rowUsername: { fontSize: 13, marginTop: 1 },
  unblockBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  unblockText: { fontSize: 13, fontWeight: '600' },
  emptyWrap: { alignItems: 'center', gap: 8, padding: 32 },
  emptyText: { fontSize: 16, fontWeight: '600', marginTop: 8 },
  emptyHint: { fontSize: 13, textAlign: 'center' },
});
