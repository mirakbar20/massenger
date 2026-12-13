// ============================================================
// Calls Screen — Call history list from Supabase with filters & FAB
// ============================================================

import React, { useState, useEffect } from 'react';
import {
View,
Text,
StyleSheet,
Platform,
TouchableOpacity,
ActivityIndicator,
Pressable,
Modal,
ScrollView,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Avatar } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { useCallStore } from '@/store/useCallStore';
import { formatLastSeen, formatDuration, pluralRu } from '@/utils';
import { platformAlert } from '@/lib/platformAlert';

interface CallRecord {
  id: string;
  chat_id: string;
  caller_id: string;
  caller_name: string;
  caller_avatar: string | null;
  type: 'video' | 'voice';
  status: 'ringing' | 'active' | 'ended' | 'missed' | 'rejected';
  started_at: string | null;
  ended_at: string | null;
  duration: number;
  created_at: string;
}

interface Contact {
  id: string;
  username: string;
  avatar_url: string | null;
}

type CallFilter = 'all' | 'missed' | 'incoming' | 'outgoing';

function CallListItem({ call, onStartCall }: { call: CallRecord; onStartCall: (chatId: string, type: 'voice' | 'video', callerName: string) => void }) {
  const { colors } = useAppTheme();
  const user = useAuthStore((state) => state.user);
  
  const isIncoming = call.caller_id !== user?.id;
  const isMissed = call.status === 'missed';
  
  const getIconName = () => {
    if (call.type === 'video') return 'videocam';
    return 'call';
  };
  
  const getStatusIcon = (): any => {
    if (isMissed) return 'close-circle';
    return isIncoming ? 'arrow-down' : 'arrow-up';
  };

  const getStatusColor = () => {
    if (isMissed) return colors.badge;
    return isIncoming ? colors.primary : colors.success;
  };

  return (
    <View style={styles.callItem}>
      <Avatar
        uri={call.caller_avatar || undefined}
        name={call.caller_name}
        size="md"
      />
      <View style={styles.callContent}>
        <Text style={[styles.nameText, { color: isMissed ? colors.badge : colors.text }]}>
          {call.caller_name}
        </Text>
        <View style={styles.callMeta}>
          <Ionicons name={getStatusIcon()} size={14} color={getStatusColor()} style={styles.metaIcon} />
          <Text style={[styles.timeText, { color: isMissed ? colors.badge : colors.textSecondary }]}>
            {/* Как в other messenger: пропущенный звонок подписан словом, не только цветом */}
            {isMissed ? 'Пропущенный • ' : ''}
            {formatLastSeen(call.created_at)}
            {call.duration ? ` • ${formatDuration(call.duration)}` : ''}
          </Text>
        </View>
      </View>
      <View style={styles.actionButtons}>
        <TouchableOpacity
          onPress={() => onStartCall(call.chat_id, call.type, call.caller_name)}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel={`Позвонить: ${call.caller_name}`}
        >
          <Ionicons name={getIconName() as any} size={24} color={colors.primary} style={styles.actionIcon} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default function CallsScreen() {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const user = useAuthStore((state) => state.user);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<CallFilter>('all');
  const [showNewCallModal, setShowNewCallModal] = useState(false);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const startCall = useCallStore((state) => state.startCall);

  useEffect(() => {
    fetchCalls();
  }, [user]);

  const fetchCalls = async () => {
    if (!user) return;
    
    try {
      const { data, error } = await supabase
        .from('calls')
        .select(`
          *,
          caller:caller_id(id, username, avatar_url)
        `)
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) {
        if (error.code === 'PGRST205' || error.message?.includes('Could not find the table')) {
          setCalls([]);
          return;
        }
        throw error;
      }

      if (data) {
        const formatted: CallRecord[] = data.map((c: any) => ({
          id: c.id,
          chat_id: c.chat_id,
          caller_id: c.caller_id,
          caller_name: c.caller?.username || 'Unknown',
          caller_avatar: c.caller?.avatar_url,
          type: c.type,
          status: c.status,
          started_at: c.started_at,
          ended_at: c.ended_at,
          duration: c.duration || 0,
          created_at: c.created_at,
        }));
        setCalls(formatted);
      }
    } catch (err) {
      if (__DEV__) console.error('Failed to fetch calls:', err);
      setCalls([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchContacts = async () => {
    if (!user) return;
    setLoadingContacts(true);
    try {
      const { data } = await supabase
        .from('profiles')
        .select('id, username, avatar_url')
        .neq('id', user.id)
        .order('username')
        .limit(50);
      if (data) setContacts(data as Contact[]);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingContacts(false);
    }
  };

  const handleOpenNewCall = () => {
    fetchContacts();
    setShowNewCallModal(true);
  };

  const openCallScreen = async (chatId: string, type: 'voice' | 'video', callerName: string) => {
    try {
      const callId = await startCall(chatId, type);
      const call = useCallStore.getState().activeCall;
      router.push({
        pathname: '/call/[id]',
        params: {
          id: chatId,
          callerName,
          isVideo: type === 'video' ? 'true' : 'false',
          callId,
          roomName: call?.roomName || `call-${callId}`,
        },
      });
    } catch (error: any) {
      platformAlert('Ошибка', error?.message || 'Не удалось начать звонок.');
    }
  };

  const handleStartCall = async (contact: Contact, isVideo: boolean) => {
    setShowNewCallModal(false);
    try {
      const chatId = randomUUID();
      const { data: createdChatId, error } = await supabase.rpc('create_dm_chat', {
        p_chat_id: chatId,
        p_recipient_id: contact.id,
      });
      if (error) throw error;
      await openCallScreen(createdChatId || chatId, isVideo ? 'video' : 'voice', contact.username);
    } catch (error: any) {
      platformAlert('Ошибка', error?.message || 'Не удалось создать чат для звонка.');
    }
  };

  const filteredCalls = calls.filter(call => {
    if (filter === 'all') return true;
    if (filter === 'missed') return call.status === 'missed';
    if (filter === 'incoming') return call.caller_id !== user?.id;
    if (filter === 'outgoing') return call.caller_id === user?.id;
    return true;
  });

  const missedCount = calls.filter(call => call.status === 'missed').length;

  const FILTERS: { key: CallFilter; label: string }[] = [
    { key: 'all', label: 'Все' },
    { key: 'missed', label: 'Пропущенные' },
    { key: 'incoming', label: 'Входящие' },
    { key: 'outgoing', label: 'Исходящие' },
  ];

  if (loading) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.text }]}>Звонки</Text>
        </View>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <View>
          <Text style={[styles.title, { color: colors.text }]}>Звонки</Text>
          <Text style={[styles.subtitle, { color: missedCount > 0 ? colors.badge : colors.textSecondary }]}>
            {calls.length === 0
              ? 'История звонков пуста'
              : missedCount > 0
                ? `${missedCount} ${pluralRu(missedCount, ['пропущенный', 'пропущенных', 'пропущенных'])}`
                : `${calls.length} ${pluralRu(calls.length, ['звонок', 'звонка', 'звонков'])}`}
          </Text>
        </View>
      </View>

      {/* Filters */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        // Без ограничения горизонтальный ScrollView растягивался на всю
        // высоту колонки (344px), и чипсы висели посреди пустоты.
        style={styles.filtersScroll}
        contentContainerStyle={styles.filtersContainer}
      >
        {FILTERS.map(f => (
          <Pressable
            key={f.key}
            style={[
              styles.filterChip,
              { backgroundColor: filter === f.key ? colors.primary : colors.surfaceSecondary, borderColor: filter === f.key ? colors.primary : colors.border }
            ]}
            onPress={() => setFilter(f.key)}
          >
            <Text style={{ color: filter === f.key ? colors.onPrimary : colors.text, fontWeight: '600', fontSize: 13 }}>{f.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      
      <FlashList
        data={filteredCalls}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <CallListItem call={item} onStartCall={openCallScreen} />}
        ListEmptyComponent={
          <View style={{ alignItems: 'center', justifyContent: 'center', flexGrow: 1 }}>
            <Ionicons name="call-outline" size={56} color={colors.textTertiary} />
            <Text style={{ color: colors.textSecondary, marginTop: 16 }}>Звонков пока нет</Text>
          </View>
        }
        contentContainerStyle={[styles.listContent, { flexGrow: 1 }]}
        showsVerticalScrollIndicator={false}
      />

      {/* FAB */}
      <Pressable
        style={[styles.fab, { backgroundColor: colors.primary, bottom: 72 + insets.bottom }]}
        onPress={handleOpenNewCall}
      >
        <Ionicons name="call" size={24} color={colors.onPrimary} />
      </Pressable>

      {/* New Call Modal */}
      <Modal visible={showNewCallModal} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, { backgroundColor: colors.surface }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>Новый звонок</Text>
              <Pressable onPress={() => setShowNewCallModal(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </Pressable>
            </View>
            
            {loadingContacts ? (
              <ActivityIndicator color={colors.primary} style={{ marginVertical: 40 }} />
            ) : (
              <ScrollView style={{ maxHeight: 400 }}>
                {contacts.map(c => (
                  <View key={c.id} style={[styles.contactRow, { borderBottomColor: colors.border }]}>
                    <Avatar uri={c.avatar_url || undefined} name={c.username} size="sm" />
                    <Text style={{ color: colors.text, flex: 1, marginLeft: 12, fontSize: 15, fontWeight: '600' }}>
                      {c.username}
                    </Text>
                    <Pressable style={styles.callActionBtn} onPress={() => handleStartCall(c, false)}>
                      <Ionicons name="call" size={20} color={colors.primary} />
                    </Pressable>
                    <Pressable style={styles.callActionBtn} onPress={() => handleStartCall(c, true)}>
                      <Ionicons name="videocam" size={20} color={colors.primary} />
                    </Pressable>
                  </View>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    // Одна ось с табом «Чаты» (20), иначе гуттер прыгает между вкладками.
    paddingHorizontal: Layout.spacing.xl,
    paddingTop: Layout.spacing.xs,
    paddingBottom: Layout.spacing.md,
    maxWidth: 600,
    alignSelf: 'center' as const,
    width: '100%',
  },
  title: {
    fontSize: Layout.fontSize['2xl'],
    fontWeight: Layout.fontWeight.bold,
  },
  subtitle: {
    fontSize: Layout.fontSize.sm,
    marginTop: 2,
  },
  filtersScroll: {
    flexGrow: 0,
    flexShrink: 0,
    maxHeight: 60,
  },
  filtersContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.xl,
    paddingBottom: Layout.spacing.md,
    gap: Layout.spacing.sm,
  },
  filterChip: {
    paddingHorizontal: 16,
    // ~36px высоты: у 7px пилюля не добирала до 44px цели касания.
    paddingVertical: 10,
    borderRadius: Layout.radius.chip,
    borderWidth: StyleSheet.hairlineWidth,
  },
  listContent: {
    paddingBottom: Layout.spacing['2xl'],
    maxWidth: 600,
    alignSelf: 'center' as const,
    width: '100%',
  },
  callItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.lg,
    paddingVertical: Layout.spacing.md,
  },
  callContent: {
    flex: 1,
    marginLeft: Layout.spacing.md,
    justifyContent: 'center',
  },
  nameText: {
    fontSize: Layout.fontSize.lg,
    fontWeight: Layout.fontWeight.semibold,
    marginBottom: Layout.spacing.xs,
  },
  callMeta: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaIcon: {
    marginRight: Layout.spacing.xs,
  },
  timeText: {
    fontSize: Layout.fontSize.sm,
  },
  actionButtons: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  actionIcon: {
    marginRight: Layout.spacing.lg,
  },
  fab: {
    position: 'absolute',
    // bottom задаётся при рендере с учётом insets (72 + insets.bottom),
    // иначе кнопка на iPhone пряталась под таб-бар.
    right: Layout.spacing['2xl'],
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    ...Layout.shadow[5],
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Layout.spacing['2xl'],
  },
  modalBox: {
    width: '100%',
    maxWidth: 360,
    borderRadius: Layout.radius.modal,
    padding: Layout.spacing.lg,
    ...Layout.shadow[4],
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Layout.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  callActionBtn: {
    padding: Layout.spacing.sm,
    marginLeft: Layout.spacing.xs,
  },
});
