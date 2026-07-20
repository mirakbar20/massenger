// ============================================================
// Calls Screen — Call history list from Supabase with filters & FAB
// ============================================================

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Platform,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Pressable,
  Modal,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Avatar, SafeScreen } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { formatLastSeen, formatDuration } from '@/utils';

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

function CallListItem({ call }: { call: CallRecord }) {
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

  const handleStartCall = () => {
    router.push({
      pathname: '/call/[id]',
      params: { id: call.chat_id, callerName: call.caller_name, isVideo: call.type === 'video' ? 'true' : 'false' }
    });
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
          <Text style={[styles.timeText, { color: colors.textSecondary }]}>
            {formatLastSeen(call.created_at)}
            {call.duration ? ` • ${formatDuration(call.duration)}` : ''}
          </Text>
        </View>
      </View>
      <View style={styles.actionButtons}>
        <TouchableOpacity onPress={handleStartCall}>
          <Ionicons name={getIconName() as any} size={24} color={colors.primary} style={styles.actionIcon} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default function CallsScreen() {
  const { colors, isDark } = useAppTheme();
  const user = useAuthStore((state) => state.user);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<CallFilter>('all');
  const [showNewCallModal, setShowNewCallModal] = useState(false);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);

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

  const handleStartCall = (contact: Contact, isVideo: boolean) => {
    setShowNewCallModal(false);
    router.push({
      pathname: '/call/[id]',
      params: { id: contact.id, callerName: contact.username, isVideo: isVideo ? 'true' : 'false' }
    });
  };

  const filteredCalls = calls.filter(call => {
    if (filter === 'all') return true;
    if (filter === 'missed') return call.status === 'missed';
    if (filter === 'incoming') return call.caller_id !== user?.id;
    if (filter === 'outgoing') return call.caller_id === user?.id;
    return true;
  });

  const FILTERS: { key: CallFilter; label: string }[] = [
    { key: 'all', label: 'Все' },
    { key: 'missed', label: 'Пропущенные' },
    { key: 'incoming', label: 'Входящие' },
    { key: 'outgoing', label: 'Исходящие' },
  ];

  if (loading) {
    return (
      <SafeScreen edges={['top']} style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.text }]}>Звонки</Text>
        </View>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </SafeScreen>
    );
  }

  return (
    <SafeScreen edges={['top']} style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>Звонки</Text>
      </View>

      {/* Filters */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={[
          { flexGrow: 0 },
          Platform.OS === 'web' && { maxWidth: 600, alignSelf: 'center', width: '100%' },
        ]}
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
            <Text style={{ color: filter === f.key ? '#000' : colors.text, fontWeight: '600', fontSize: 13 }}>{f.label}</Text>
          </Pressable>
        ))}
      </ScrollView>
      
      <FlatList
        data={filteredCalls}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <CallListItem call={item} />}
        ListEmptyComponent={
          <View style={{ alignItems: 'center', marginTop: 100 }}>
            <Ionicons name="call-outline" size={64} color={colors.textTertiary} />
            <Text style={{ color: colors.textSecondary, marginTop: 16 }}>Звонков пока нет</Text>
          </View>
        }
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
      />

      {/* FAB */}
      <Pressable
        style={[styles.fab, { backgroundColor: colors.primary }]}
        onPress={handleOpenNewCall}
      >
        <Ionicons name="call" size={24} color="#000" />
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
    </SafeScreen>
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
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'android' ? 16 : Layout.spacing.lg,
    paddingBottom: Layout.spacing.md,
    ...Platform.select({
      web: {
        maxWidth: 600,
        alignSelf: 'center' as const,
        width: '100%',
      },
    }),
  },
  title: {
    fontSize: Layout.fontSize['3xl'],
    fontWeight: '700',
  },
  filtersContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 12,
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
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
  callItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
  },
  callContent: {
    flex: 1,
    marginLeft: Layout.spacing.md,
    justifyContent: 'center',
  },
  nameText: {
    fontSize: Layout.fontSize.lg,
    fontWeight: '600',
    marginBottom: 4,
  },
  callMeta: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaIcon: {
    marginRight: 4,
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
    bottom: 90,
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalBox: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 16,
    padding: 16,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  callActionBtn: {
    padding: 8,
    marginLeft: 4,
  },
});
