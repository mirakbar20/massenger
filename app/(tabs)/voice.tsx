// ============================================================
// Voice Rooms Screen — реальные голосовые комнаты через LiveKit
// ============================================================

import React, { useState, useCallback, useRef, useEffect } from 'react';
import {
View,
Text,
StyleSheet,
ScrollView,
Pressable,
TextInput,
Modal,
Platform,
KeyboardAvoidingView,
ActivityIndicator,
AppState,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Avatar } from '@/components/ui';
import { Layout } from '@/constants/Layout';
import { useLiveKitRoom } from '@/hooks/useLiveKitRoom';
import { useAuthStore } from '@/store/useAuthStore';
import { supabase } from '@/lib/supabase';
import { platformAlert } from '@/lib/platformAlert';
import { ConnectionState } from 'livekit-client';

interface VoiceRoom {
  id: string;
  name: string;
  topic: string;
  participants_count: number;
  created_by: string;
  creator_id?: string | null;
  created_at: string;
  is_active: boolean;
  is_private: boolean;
}

export default function VoiceRoomsScreen() {
  const { colors, isDark } = useAppTheme();
  const { profile, user } = useAuthStore();

  const {
    connectionState,
    participants,
    isMuted,
    isConnected,
    isConnecting,
    error,
    connect,
    disconnect,
    toggleMute,
  } = useLiveKitRoom();

  const [rooms, setRooms] = useState<VoiceRoom[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [activeRoomName, setActiveRoomName] = useState<string | null>(null);
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomTopic, setNewRoomTopic] = useState('');
  const [newRoomCode, setNewRoomCode] = useState('');
  const [showCodeModal, setShowCodeModal] = useState(false);
  const [pendingRoom, setPendingRoom] = useState<VoiceRoom | null>(null);
  const [enteredCode, setEnteredCode] = useState('');

  const cardBg = isDark ? '#161B22' : '#FFFFFF';
  const borderColor = isDark ? '#30363D' : '#E1E4E8';
  const muted = isDark ? '#8B949E' : '#586069';
  const subBg = isDark ? '#0D1117' : '#F6F8FA';

  const hasLoadedRoomsRef = useRef(false);
  const activeRoomIdRef = useRef<string | null>(null);
  const lastPresenceCleanupAtRef = useRef(0);

  useEffect(() => {
    activeRoomIdRef.current = activeRoomId;
  }, [activeRoomId]);

  // ── Загрузить комнаты из Supabase ──────────────────────
  const loadRooms = useCallback(async (silent = false) => {
    if (!silent) setLoadingRooms(true);

    // Self-heal presence after crashed clients that never called leave. Only
    // the room we are currently in is cleaned up, and at most once a minute,
    // so the 15s directory poll does not spam deletes.
    const presenceRoomId = activeRoomIdRef.current;
    if (presenceRoomId && Date.now() - lastPresenceCleanupAtRef.current >= 60_000) {
      lastPresenceCleanupAtRef.current = Date.now();
      try {
        await supabase.rpc('cleanup_voice_room_presence', { p_room_id: presenceRoomId });
      } catch (e) {
        console.warn('[VoiceRooms] Presence cleanup failed:', e);
      }
    }

    try {
      const { data, error } = await supabase
        .from('voice_rooms')
        .select('id, name, topic, created_by, creator_id, participants_count, is_active, is_private, created_at')
        .eq('is_active', true)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setRooms(data || []);
      hasLoadedRoomsRef.current = true;
    } catch (e) {
      // A missing/unapplied migration must be visible in development and
      // must not be treated as a valid empty directory.
      console.warn('[VoiceRooms] Failed to load rooms:', e);
      if (!silent) setRooms([]);
    } finally {
      if (!silent) setLoadingRooms(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadRooms(!hasLoadedRoomsRef.current);

      // Realtime would broadcast the full row (including the private access
      // code) regardless of column grants, so the table is not in the realtime
      // publication. Poll only while this tab is focused and the app is active.
      const interval = setInterval(() => {
        if (AppState.currentState === 'active') {
          void loadRooms(true);
        }
      }, 15_000);

      return () => clearInterval(interval);
    }, [loadRooms]),
  );

  // ── Создать комнату ────────────────────────────────────
  const [isCreatingRoom, setIsCreatingRoom] = React.useState(false);

  const handleCreateRoom = async () => {
    if (!newRoomName.trim() || isCreatingRoom) return;
    setIsCreatingRoom(true);
    const roomId = `room-${Date.now()}`;
    const roomName = newRoomName.trim();
    const isPrivate = newRoomCode.trim().length > 0;

    try {
      const { error } = await supabase.from('voice_rooms').insert({
        id: roomId,
        name: roomName,
        topic: newRoomTopic.trim() || 'Общий разговор',
        created_by: profile?.name || 'User',
        creator_id: user?.id,
        is_active: true,
        participants_count: 0,
        is_private: isPrivate,
        access_code: isPrivate ? newRoomCode.trim() : null,
      });
      if (error) throw error;
    } catch (e) {
      console.error('[VoiceRooms] Failed to create room:', e);
      platformAlert('Не удалось создать комнату', 'Проверьте подключение и применённые миграции Supabase.');
      setIsCreatingRoom(false);
      return;
    }

    setShowCreateModal(false);
    setNewRoomName('');
    setNewRoomTopic('');
    setNewRoomCode('');
    try {
      await joinRoom(roomId, roomName, isPrivate ? newRoomCode.trim() : undefined);
    } finally {
      setIsCreatingRoom(false);
    }
  };

  // ── Войти в комнату ────────────────────────────────────
  const handleJoinRoom = (room: VoiceRoom) => {
    if (room.is_private) {
      setPendingRoom(room);
      setEnteredCode('');
      setShowCodeModal(true);
    } else {
      joinRoom(room.id, room.name);
    }
  };

  const handleCodeSubmit = () => {
    if (!pendingRoom) return;
    // Код проверяется только на сервере (livekit-token). Клиент не хранит и
    // не сравнивает секретный код комнаты.
    setShowCodeModal(false);
    joinRoom(pendingRoom.id, pendingRoom.name, enteredCode.trim());
    setPendingRoom(null);
    setEnteredCode('');
  };

  const joinRoom = async (roomId: string, roomName: string, accessCode?: string) => {
    setActiveRoomId(roomId);
    setActiveRoomName(roomName);
    await connect(roomId, false, accessCode);
  };

  // Track presence only while actually connected; cleanup also covers unmount.
  useEffect(() => {
    if (!isConnected || !activeRoomId) return;

    const roomId = activeRoomId;
    const sendHeartbeat = () => {
      void supabase.rpc('heartbeat_voice_room', { p_room_id: roomId });
    };

    void supabase.rpc('join_voice_room', { p_room_id: roomId });
    // Refresh last_seen_at right away so a stale row left by a previous crash
    // is not deleted by cleanup while we are actually in the room.
    sendHeartbeat();
    const heartbeatInterval = setInterval(sendHeartbeat, 30_000);

    return () => {
      clearInterval(heartbeatInterval);
      void supabase.rpc('leave_voice_room', { p_room_id: roomId });
    };
  }, [isConnected, activeRoomId]);

  // ── Выйти из комнаты ───────────────────────────────────
  const leaveRoom = async () => {
    await disconnect();
    setActiveRoomId(null);
    setActiveRoomName(null);
      void loadRooms(true);
  };

  const getConnectionLabel = () => {
    switch (connectionState) {
      case ConnectionState.Connecting: return 'Подключение...';
      case ConnectionState.Connected: return 'Подключено';
      case ConnectionState.Reconnecting: return 'Переподключение...';
      default: return 'Отключено';
    }
  };

  const getConnectionColor = () => {
    switch (connectionState) {
      case ConnectionState.Connected: return '#10B981';
      case ConnectionState.Connecting:
      case ConnectionState.Reconnecting: return '#FBBF24';
      default: return muted;
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>

        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerTitleBlock}>
            <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
              Голосовые комнаты
            </Text>
            <Text style={[styles.subtitle, { color: muted }]}>Живое общение в реальном времени</Text>
          </View>
          {/* Иконка вместо «Создать»: подпись не влезала рядом с заголовком
              на 390px и наезжала на него. Понятная пустая кнопка «Создать
              комнату» есть в самом списке. */}
          <Pressable
            style={[styles.createBtn, { backgroundColor: colors.primary }]}
            onPress={() => setShowCreateModal(true)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Создать комнату"
          >
            <Ionicons name="add" size={24} color={colors.onPrimary} />
          </Pressable>
        </View>

        {/* ── Активная комната (если подключён) ── */}
        {isConnected && (
          <View style={[styles.activeRoom, { backgroundColor: isDark ? '#0D2A1A' : '#ECFDF5', borderColor: '#10B981' }]}>
            <View style={styles.activeRoomHeader}>
              <View style={styles.activeRoomTitleRow}>
                <View style={styles.liveDot} />
                <Text style={[styles.activeRoomName, { color: '#10B981' }]}>
                  {activeRoomName}
                </Text>
              </View>
              <Text style={[styles.connLabel, { color: getConnectionColor() }]}>
                {getConnectionLabel()}
              </Text>
            </View>

            {/* Участники */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.participantsRow}>
              {participants.map((p) => (
                <View key={p.identity} style={styles.participantItem}>
                  <View style={[
                    styles.participantAvatar,
                    p.isSpeaking && { borderColor: '#10B981', borderWidth: 2 },
                    { backgroundColor: isDark ? '#21262D' : '#F0F2F5' }
                  ]}>
                    <Text style={{ fontSize: 18 }}>
                      {p.name.charAt(0).toUpperCase()}
                    </Text>
                    {p.isMuted && (
                      <View style={styles.mutedIcon}>
                        <Ionicons name="mic-off" size={10} color="#FFF" />
                      </View>
                    )}
                  </View>
                  <Text style={[styles.participantName, { color: muted }]} numberOfLines={1}>
                    {p.isLocal ? 'Вы' : p.name}
                  </Text>
                </View>
              ))}
            </ScrollView>

            {/* Controls */}
            <View style={styles.controls}>
              <Pressable
                style={[styles.controlBtn, { backgroundColor: isMuted ? '#EF4444' : (isDark ? '#21262D' : '#F0F2F5') }]}
                onPress={toggleMute}
              >
                <Ionicons name={isMuted ? 'mic-off' : 'mic'} size={22} color={isMuted ? '#FFF' : colors.text} />
                <Text style={[styles.controlLabel, { color: isMuted ? '#FFF' : muted }]}>
                  {isMuted ? 'Включить' : 'Заглушить'}
                </Text>
              </Pressable>

              <Pressable
                style={[styles.controlBtn, { backgroundColor: '#EF4444' }]}
                onPress={leaveRoom}
              >
                <Ionicons name="exit-outline" size={22} color="#FFF" />
                <Text style={[styles.controlLabel, { color: '#FFF' }]}>Выйти</Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* Error */}
        {error && (
          <View style={[styles.errorBox, { backgroundColor: isDark ? '#2D1B1B' : '#FFF5F5', borderColor: '#EF4444' }]}>
            <Ionicons name="warning-outline" size={18} color="#EF4444" />
            <Text style={[styles.errorText, { color: '#EF4444' }]}>{error}</Text>
          </View>
        )}

        {/* LiveKit не настроен — инструкция */}
        {!process.env.EXPO_PUBLIC_LIVEKIT_URL && (
          <View style={[styles.setupCard, { backgroundColor: cardBg, borderColor }]}>
            <Ionicons name="information-circle-outline" size={24} color={colors.primary} />
            <Text style={[styles.setupTitle, { color: colors.text }]}>Настройте LiveKit</Text>
            <Text style={[styles.setupDesc, { color: muted }]}>
              Для активации голосовых комнат нужно добавить LiveKit Cloud в .env
            </Text>
            <View style={[styles.setupSteps, { backgroundColor: subBg, borderColor }]}>
              <Text style={[styles.setupStep, { color: colors.text }]}>1. Зайди на cloud.livekit.io</Text>
              <Text style={[styles.setupStep, { color: colors.text }]}>2. Создай бесплатный проект</Text>
              <Text style={[styles.setupStep, { color: colors.text }]}>3. Скопируй WebSocket URL</Text>
              <Text style={[styles.setupStep, { color: colors.text }]}>4. Добавь в .env:</Text>
              <Text style={[styles.setupCode, { color: '#79C0FF' }]}>EXPO_PUBLIC_LIVEKIT_URL=wss://...</Text>
              <Text style={[styles.setupStep, { color: colors.text }]}>5. Добавь секреты в Supabase:</Text>
              <Text style={[styles.setupCode, { color: '#79C0FF' }]}>LIVEKIT_API_KEY=...</Text>
              <Text style={[styles.setupCode, { color: '#79C0FF' }]}>LIVEKIT_API_SECRET=...</Text>
            </View>
          </View>
        )}

        {/* Список комнат */}
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Активные комнаты {rooms.length > 0 ? `(${rooms.length})` : ''}
        </Text>

        {loadingRooms ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 32 }} />
        ) : rooms.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="mic-off-outline" size={56} color={muted} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>Нет активных комнат</Text>
            <Text style={[styles.emptyDesc, { color: muted }]}>
              Создайте первую голосовую комнату и пригласите команду
            </Text>
            <Pressable
              style={[styles.emptyBtn, { backgroundColor: colors.primary }]}
              onPress={() => setShowCreateModal(true)}
            >
              <Text style={styles.emptyBtnText}>Создать комнату</Text>
            </Pressable>
          </View>
        ) : (
          rooms.map((room) => (
            <View key={room.id} style={[styles.roomCard, { backgroundColor: cardBg, borderColor }]}>
              <View style={styles.roomCardLeft}>
                <View style={[styles.roomIcon, { backgroundColor: colors.primary + '20' }]}>
                  <Ionicons name="volume-high" size={22} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={[styles.roomName, { color: colors.text }]}>{room.name}</Text>
                    {room.is_private && (
                      <Ionicons name="lock-closed" size={13} color="#FBBF24" />
                    )}
                  </View>
                  <Text style={[styles.roomTopic, { color: muted }]}>{room.topic}</Text>
                  <View style={styles.roomMeta}>
                    <Ionicons name="people-outline" size={12} color={muted} />
                    <Text style={[styles.roomMetaText, { color: muted }]}>
                      {room.participants_count || 0} участников
                    </Text>
                    <Text style={[styles.roomCreator, { color: muted }]}>
                      · {room.created_by}
                    </Text>
                  </View>
                </View>
              </View>
              <Pressable
                style={[
                  styles.joinBtn,
                  {
                    backgroundColor: isConnected && activeRoomName === room.name
                      ? '#EF4444'
                      : colors.primary
                  }
                ]}
                onPress={() => {
                  if (isConnected && activeRoomName === room.name) {
                    leaveRoom();
                  } else {
                    handleJoinRoom(room);
                  }
                }}
                disabled={isConnecting}
              >
                {isConnecting ? (
                  <ActivityIndicator size="small" color="#000" />
                ) : (
                  <Text style={styles.joinBtnText}>
                    {isConnected && activeRoomName === room.name ? 'Выйти' : 'Войти'}
                  </Text>
                )}
              </Pressable>
            </View>
          ))
        )}
      </ScrollView>

      {/* Create Room Modal */}
      <Modal visible={showCreateModal} transparent animationType="fade" onRequestClose={() => setShowCreateModal(false)}>
        <View style={styles.modalOverlay}>
          {/* Клавиатура не должна накрывать поля модалки на телефонах
              (три TextInput + autoFocus). */}
          <KeyboardAvoidingView
            behavior="padding"
            style={{ width: '100%', alignItems: 'center' }}
          >
          <View style={[styles.modalBox, { backgroundColor: cardBg, borderColor }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Новая голосовая комната</Text>

            <Text style={[styles.inputLabel, { color: muted }]}>Название</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor, backgroundColor: subBg }]}
              value={newRoomName}
              onChangeText={setNewRoomName}
              placeholder="Например: Стендап команды"
              placeholderTextColor={muted}
              autoFocus
            />

            <Text style={[styles.inputLabel, { color: muted }]}>Тема (необязательно)</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor, backgroundColor: subBg }]}
              value={newRoomTopic}
              onChangeText={setNewRoomTopic}
              placeholder="О чём будем говорить?"
              placeholderTextColor={muted}
            />

            <Text style={[styles.inputLabel, { color: muted }]}>🔒 Код доступа (необязательно)</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor, backgroundColor: subBg }]}
              value={newRoomCode}
              onChangeText={setNewRoomCode}
              placeholder="Оставьте пустым для открытой комнаты"
              placeholderTextColor={muted}
              secureTextEntry
              maxLength={20}
            />
            <Text style={{ color: muted, fontSize: 11, marginTop: -4, marginBottom: 8 }}>
              Если указать код — войти смогут только знающие его
            </Text>

            <View style={styles.modalBtns}>
              <Pressable style={[styles.modalCancelBtn, { borderColor }]} onPress={() => setShowCreateModal(false)}>
                <Text style={{ color: muted, fontWeight: '600' }}>Отмена</Text>
              </Pressable>
              <Pressable
                style={[
                  styles.modalConfirmBtn,
                  { backgroundColor: colors.primary, opacity: isCreatingRoom ? 0.5 : 1 },
                ]}
                disabled={isCreatingRoom}
                onPress={handleCreateRoom}
              >
                {isCreatingRoom ? (
                  <ActivityIndicator color="#0A0A14" />
                ) : (
                  <Text style={{ color: '#000', fontWeight: '700' }}>Создать и войти</Text>
                )}
              </Pressable>
            </View>
          </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* Access Code Modal */}
      <Modal visible={showCodeModal} transparent animationType="fade" onRequestClose={() => setShowCodeModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, { backgroundColor: cardBg, borderColor }]}>
            <View style={{ alignItems: 'center', marginBottom: 16 }}>
              <Ionicons name="lock-closed" size={32} color="#FBBF24" />
              <Text style={[styles.modalTitle, { color: colors.text, marginTop: 8 }]}>Закрытая комната</Text>
              <Text style={{ color: muted, textAlign: 'center', marginTop: 4 }}>
                Введите код доступа для входа в «{pendingRoom?.name}»
              </Text>
            </View>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor, backgroundColor: subBg, textAlign: 'center', fontSize: 20, letterSpacing: 4 }]}
              value={enteredCode}
              onChangeText={setEnteredCode}
              placeholder="••••"
              placeholderTextColor={muted}
              secureTextEntry
              maxLength={20}
              autoFocus
              onSubmitEditing={handleCodeSubmit}
            />
            <View style={styles.modalBtns}>
              <Pressable style={[styles.modalCancelBtn, { borderColor }]} onPress={() => { setShowCodeModal(false); setPendingRoom(null); }}>
                <Text style={{ color: muted, fontWeight: '600' }}>Отмена</Text>
              </Pressable>
              <Pressable
                style={[styles.modalConfirmBtn, { backgroundColor: '#FBBF24' }]}
                onPress={handleCodeSubmit}
              >
                <Text style={{ color: '#000', fontWeight: '700' }}>Войти</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 20, paddingBottom: 80 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 },
  headerTitleBlock: { flex: 1, marginRight: 12 },
  title: { fontSize: 24, fontWeight: Layout.fontWeight.bold },
  subtitle: { fontSize: 13, marginTop: 2 },
  // Квадратная иконка-кнопка: подпись «Создать» рядом с заголовком
  // не помещалась в 390px и наезжала на него.
  createBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  activeRoom: { borderRadius: Layout.radius.xl, padding: Layout.spacing.lg, marginBottom: Layout.spacing.lg },
  activeRoomHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Layout.spacing.md },
  activeRoomTitleRow: { flexDirection: 'row', alignItems: 'center', gap: Layout.spacing.sm },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#10B981' },
  activeRoomName: { fontSize: 16, fontWeight: Layout.fontWeight.bold },
  connLabel: { fontSize: 12, fontWeight: Layout.fontWeight.semibold },
  // flexGrow:0 — иначе горизонтальный ScrollView растягивается на свободное
  // место колонки и ряд участников «висит» в пустоте (как было в звонках).
  participantsRow: { marginBottom: 14, flexGrow: 0, flexShrink: 0 },
  participantItem: { alignItems: 'center', marginRight: Layout.spacing.lg, width: 56 },
  participantAvatar: {
    width: 48, height: 48, borderRadius: 24,
    alignItems: 'center', justifyContent: 'center',
    position: 'relative',
  },
  mutedIcon: {
    position: 'absolute', bottom: 0, right: 0,
    backgroundColor: '#EF4444', borderRadius: Layout.radius.button,
    width: 16, height: 16, alignItems: 'center', justifyContent: 'center',
  },
  participantName: { fontSize: 11, marginTop: Layout.spacing.xs, textAlign: 'center' },
  controls: { flexDirection: 'row', gap: Layout.spacing.md },
  controlBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: Layout.radius.button, paddingVertical: Layout.spacing.md, gap: Layout.spacing.sm },
  controlLabel: { fontSize: 13, fontWeight: Layout.fontWeight.semibold },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: Layout.spacing.sm, borderRadius: Layout.radius.button, borderWidth: StyleSheet.hairlineWidth, padding: Layout.spacing.md, marginBottom: Layout.spacing.lg },
  errorText: { flex: 1, fontSize: 13, fontWeight: Layout.fontWeight.regular },
  setupCard: { borderRadius: Layout.radius.xl, padding: Layout.spacing.lg, marginBottom: Layout.spacing['2xl'], gap: Layout.spacing.sm },
  setupTitle: { fontSize: 15, fontWeight: Layout.fontWeight.bold },
  setupDesc: { fontSize: 13, lineHeight: 18, fontWeight: Layout.fontWeight.regular },
  setupSteps: { borderRadius: 12, padding: Layout.spacing.md, gap: Layout.spacing.xs },
  setupStep: { fontSize: 13, fontWeight: Layout.fontWeight.regular },
  setupCode: { fontSize: 12, fontFamily: 'monospace' },
  sectionTitle: { fontSize: 16, fontWeight: Layout.fontWeight.bold, marginBottom: Layout.spacing.md },
  emptyState: { alignItems: 'center', paddingVertical: 28, gap: Layout.spacing.xs },
  emptyTitle: { fontSize: 16, fontWeight: Layout.fontWeight.semibold, marginTop: Layout.spacing.xs },
  emptyDesc: { fontSize: 14, textAlign: 'center', lineHeight: 19, paddingHorizontal: 24, fontWeight: Layout.fontWeight.regular },
  emptyBtn: { marginTop: Layout.spacing.md, paddingHorizontal: Layout.spacing.xl, paddingVertical: Layout.spacing.md, borderRadius: Layout.radius.button },
  emptyBtnText: { color: '#08192B', fontWeight: Layout.fontWeight.semibold, fontSize: 15 },
  roomCard: { flexDirection: 'row', alignItems: 'center', borderRadius: Layout.radius.xl, padding: Layout.spacing.lg, marginBottom: Layout.spacing.md, gap: Layout.spacing.md },
  roomCardLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Layout.spacing.md },
  roomIcon: { width: 44, height: 44, borderRadius: Layout.radius.card, alignItems: 'center', justifyContent: 'center' },
  roomName: { fontSize: 15, fontWeight: Layout.fontWeight.bold },
  roomTopic: { fontSize: 12, marginTop: Layout.spacing.xs },
  roomMeta: { flexDirection: 'row', alignItems: 'center', marginTop: Layout.spacing.xs, gap: Layout.spacing.xs },
  roomMetaText: { fontSize: 11, fontWeight: Layout.fontWeight.regular },
  roomCreator: { fontSize: 11, fontWeight: Layout.fontWeight.regular },
  joinBtn: { paddingHorizontal: Layout.spacing.lg, paddingVertical: Layout.spacing.sm, borderRadius: Layout.radius.button, minWidth: 72, alignItems: 'center' },
  joinBtnText: { color: '#000', fontWeight: Layout.fontWeight.bold, fontSize: 14 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: Layout.spacing['2xl'] },
  modalBox: { width: '100%', maxWidth: 380, borderRadius: Layout.radius.modal, borderWidth: StyleSheet.hairlineWidth, padding: Layout.spacing.xl, gap: Layout.spacing.md },
  modalTitle: { fontSize: 17, fontWeight: Layout.fontWeight.bold, marginBottom: Layout.spacing.xs },
  inputLabel: { fontSize: 12, fontWeight: Layout.fontWeight.semibold, textTransform: 'uppercase' },
  input: { height: 44, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, paddingHorizontal: Layout.spacing.md, fontSize: 14 },
  modalBtns: { flexDirection: 'row', gap: Layout.spacing.md, marginTop: Layout.spacing.sm },
  modalCancelBtn: { flex: 1, height: 42, borderWidth: StyleSheet.hairlineWidth, borderRadius: Layout.radius.button, justifyContent: 'center', alignItems: 'center' },
  modalConfirmBtn: { flex: 1, height: 42, borderRadius: Layout.radius.button, justifyContent: 'center', alignItems: 'center' },
});
