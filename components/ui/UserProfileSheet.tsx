import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Modal,
  TextInput,
  Dimensions,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Avatar } from './Avatar';
import { supabase } from '@/lib/supabase';
import { fetchPresence, type PresenceEntry } from '@/lib/presence';
import { fetchChatMediaCounts, type ChatMediaCounts } from '@/lib/chatMediaGallery';
import { useAuthStore } from '@/store/useAuthStore';
import { useChatStore } from '@/store/useChatStore';
import { useCallStore } from '@/store/useCallStore';
import { useOrgStore } from '@/store/useOrgStore';
import { pluralRu } from '@/utils';
import { router } from 'expo-router';
import { platformAlert } from '@/lib/platformAlert';

interface UserProfileProps {
  visible: boolean;
  onClose: () => void;
  userId: string;
  userName?: string;
  userAvatar?: string;
  onStartCall?: (type: 'voice' | 'video') => Promise<void>;
  chatId?: string;
}

interface UserData {
  id: string;
  username: string;
  full_name: string;
  avatar_url: string;
  bio: string;
  privacy_settings?: {
    lastSeen?: 'all' | 'contacts' | 'none';
    readReceipts?: boolean;
    groupInvites?: 'all' | 'contacts' | 'none';
  } | null;
}

const REPORT_REASONS = [
  { key: 'spam', label: 'Спам или реклама', icon: 'alert-circle-outline' as const },
  { key: 'harassment', label: 'Травля или угрозы', icon: 'hand-left-outline' as const },
  { key: 'illegal', label: 'Незаконный контент', icon: 'warning-outline' as const },
  { key: 'copyright', label: 'Авторские права', icon: 'ribbon-outline' as const },
  { key: 'other', label: 'Другое', icon: 'ellipsis-horizontal' as const },
];

export function UserProfileSheet({ visible, onClose, userId, userName, userAvatar, onStartCall, chatId }: UserProfileProps) {
  const { colors, isDark } = useAppTheme();
  // Нижний индикатор iPhone: контент шита не должен прижиматься к нему.
  const insets = useSafeAreaInsets();
  const currentUser = useAuthStore((state) => state.user);
  const currentChat = useChatStore((state) => chatId ? state.chats.find((chat) => chat.id === chatId) : undefined);
  const toggleMute = useChatStore((state) => state.toggleMute);
  const [userData, setUserData] = useState<UserData | null>(null);
  const [presence, setPresence] = useState<PresenceEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [showMoreActions, setShowMoreActions] = useState(false);
  const [showReportReasons, setShowReportReasons] = useState(false);
  const [reportReason, setReportReason] = useState<string | null>(null);
  const [reportDetails, setReportDetails] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [mediaCounts, setMediaCounts] = useState<ChatMediaCounts | null>(null);
  const [mediaCountsLoading, setMediaCountsLoading] = useState(false);

  // Contact state
  const [contact, setContact] = useState<any>(null);
  const [showEditContact, setShowEditContact] = useState(false);
  const [customName, setCustomName] = useState('');

  // Block state
  const [isBlocked, setIsBlocked] = useState(false);

  useEffect(() => {
    if (visible && userId) {
      fetchUserData();
      checkContact();
      checkBlocked();
    }
  }, [visible, userId]);

  useEffect(() => {
    if (!visible || !chatId) {
      setMediaCounts(null);
      setMediaCountsLoading(false);
      return;
    }

    let cancelled = false;
    setMediaCountsLoading(true);
    fetchChatMediaCounts(chatId)
      .then((next) => {
        if (!cancelled) setMediaCounts(next);
      })
      .catch((error) => {
        if (!cancelled && __DEV__) console.warn('[Profile] Media counts failed:', error);
      })
      .finally(() => {
        if (!cancelled) setMediaCountsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [visible, chatId]);

  const fetchUserData = async () => {
    setLoading(true);
    setPresence(null);
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, username, full_name, avatar_url, bio, privacy_settings')
        .eq('id', userId)
        .single();
      if (!error && data) {
        setUserData(data);
        const entries = await fetchPresence([userId]);
        setPresence(entries.get(userId) ?? null);
      }
    } catch (err) {
      if (__DEV__) console.warn('Failed to fetch user:', err);
    } finally {
      setLoading(false);
    }
  };

  const checkContact = async () => {
    if (!currentUser) return;
    try {
      const { data, error } = await supabase
        .from('contacts')
        .select('*')
        .eq('user_id', currentUser.id)
        .eq('contact_id', userId)
        .maybeSingle();
      if (!error && data) {
        setContact(data);
        setCustomName(data.custom_name || '');
        return;
      }
    } catch (err) {
      if (__DEV__) console.warn('Supabase checkContact error, falling back locally:', err);
    }
    // Local fallback
    try {
      const localVal = await AsyncStorage.getItem('local_contacts');
      const localContacts = localVal ? JSON.parse(localVal) : [];
      const found = localContacts.find((c: any) => c.user_id === currentUser.id && c.contact_id === userId);
      if (found) {
        setContact(found);
        setCustomName(found.custom_name || '');
      } else {
        setContact(null);
        setCustomName('');
      }
    } catch {
      setContact(null);
      setCustomName('');
    }
  };

  const checkBlocked = async () => {
    if (!currentUser) return;
    try {
      const { data, error } = await supabase
        .from('blocked_users')
        .select('id')
        .eq('user_id', currentUser.id)
        .eq('blocked_id', userId)
        .single();
      if (!error && data) {
        setIsBlocked(true);
        return;
      }
    } catch (err) {
      if (__DEV__) console.warn('Supabase checkBlocked error, falling back locally:', err);
    }
    // Local fallback
    try {
      const localVal = await AsyncStorage.getItem('local_blocked');
      const localBlocked = localVal ? JSON.parse(localVal) : [];
      setIsBlocked(localBlocked.includes(userId));
    } catch {
      setIsBlocked(false);
    }
  };

  const handleAddContact = async () => {
    if (!currentUser) return;
    let success = false;
    try {
      const { error } = await supabase
        .from('contacts')
        .insert({ user_id: currentUser.id, contact_id: userId, custom_name: customName || null });
      if (!error) success = true;
    } catch (err) {
      if (__DEV__) console.warn('Supabase handleAddContact error, falling back locally:', err);
    }

    // Local save
    try {
      const localVal = await AsyncStorage.getItem('local_contacts');
      const localContacts = localVal ? JSON.parse(localVal) : [];
      const newContact = { id: `local-c-${Date.now()}`, user_id: currentUser.id, contact_id: userId, custom_name: customName || null };
      const filtered = localContacts.filter((c: any) => !(c.user_id === currentUser.id && c.contact_id === userId));
      filtered.push(newContact);
      await AsyncStorage.setItem('local_contacts', JSON.stringify(filtered));
      success = true;
    } catch {}

    if (success) {
      checkContact();
      setShowEditContact(false);
      platformAlert('Контакт добавлен', customName ? `"${customName}" добавлен в контакты` : 'Пользователь добавлен в контакты');
    }
  };

  const handleUpdateContact = async () => {
    if (!currentUser) return;
    let success = false;
    try {
      const { error } = await supabase
        .from('contacts')
        .update({ custom_name: customName || null })
        .eq('user_id', currentUser.id)
        .eq('contact_id', userId);
      if (!error) success = true;
    } catch (err) {
      if (__DEV__) console.warn('Supabase handleUpdateContact error, falling back locally:', err);
    }

    // Local save
    try {
      const localVal = await AsyncStorage.getItem('local_contacts');
      const localContacts = localVal ? JSON.parse(localVal) : [];
      const updated = localContacts.map((c: any) => {
        if (c.user_id === currentUser.id && c.contact_id === userId) {
          return { ...c, custom_name: customName || null };
        }
        return c;
      });
      await AsyncStorage.setItem('local_contacts', JSON.stringify(updated));
      success = true;
    } catch {}

    if (success) {
      checkContact();
      setShowEditContact(false);
    }
  };

  const handleDeleteContact = async () => {
    if (!currentUser) return;
    platformAlert('Удалить контакт', 'Удалить из контактов?', [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Удалить', style: 'destructive', onPress: async () => {
          try {
            await supabase.from('contacts').delete().eq('user_id', currentUser.id).eq('contact_id', userId);
          } catch {}
          try {
            const localVal = await AsyncStorage.getItem('local_contacts');
            const localContacts = localVal ? JSON.parse(localVal) : [];
            const filtered = localContacts.filter((c: any) => !(c.user_id === currentUser.id && c.contact_id === userId));
            await AsyncStorage.setItem('local_contacts', JSON.stringify(filtered));
          } catch {}
          setContact(null);
          setCustomName('');
          setShowMoreActions(false);
        }
      }
    ]);
  };

  const handleReport = () => {
    if (!currentUser) return;
    setReportReason(null);
    setReportDetails('');
    setShowReportReasons(true);
  };

  const closeReportReasons = () => {
    setShowReportReasons(false);
    setReportReason(null);
    setReportDetails('');
  };

  const submitReport = async () => {
    if (!currentUser || !reportReason || reportSubmitting) return;
    const trimmed = reportDetails.trim();
    if (reportReason === 'copyright' && trimmed.length < 20) {
      platformAlert(
        'Добавьте сведения об авторских правах',
        'Укажите, какое произведение защищается, где размещён нарушающий материал, на каком основании вы действуете и как с вами связаться.',
      );
      return;
    }

    setReportSubmitting(true);
    try {
      const { error } = await supabase.from('user_reports').insert({
        reporter_id: currentUser.id,
        reported_user_id: userId,
        chat_id: chatId || null,
        workspace_id: useOrgStore.getState().activeWorkspaceId,
        reason: reportReason,
        details: trimmed || null,
        status: 'open',
      });
      if (error) throw error;
      platformAlert('Жалоба отправлена', 'Спасибо. Мы проверим её и примем меры, если нарушение подтвердится.');
      closeReportReasons();
    } catch (error: any) {
      const message = String(error?.message || '');
      platformAlert(
        'Не удалось отправить жалобу',
        /rate limit/i.test(message)
          ? 'Слишком много жалоб за сутки. Попробуйте позже.'
          : message || 'Попробуйте позже.',
      );
    } finally {
      setReportSubmitting(false);
    }
  };

  const handleBlock = async () => {
    if (!currentUser) return;
    platformAlert('Заблокировать', 'Заблокированный пользователь не сможет писать вам', [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Заблокировать', style: 'destructive', onPress: async () => {
          try {
            await supabase.from('blocked_users').insert({ user_id: currentUser.id, blocked_id: userId });
          } catch {}
          try {
            const localVal = await AsyncStorage.getItem('local_blocked');
            const localBlocked = localVal ? JSON.parse(localVal) : [];
            if (!localBlocked.includes(userId)) {
              localBlocked.push(userId);
              await AsyncStorage.setItem('local_blocked', JSON.stringify(localBlocked));
            }
          } catch {}
          setIsBlocked(true);
          setShowMoreActions(false);
        }
      }
    ]);
  };

  const handleUnblock = async () => {
    if (!currentUser) return;
    try {
      await supabase.from('blocked_users').delete().eq('user_id', currentUser.id).eq('blocked_id', userId);
    } catch {}
    try {
      const localVal = await AsyncStorage.getItem('local_blocked');
      const localBlocked = localVal ? JSON.parse(localVal) : [];
      const filtered = localBlocked.filter((id: string) => id !== userId);
      await AsyncStorage.setItem('local_blocked', JSON.stringify(filtered));
    } catch {}
    setIsBlocked(false);
    setShowMoreActions(false);
  };

  const handleShareContact = () => {
    setShowMoreActions(false);
    platformAlert('Поделиться контактом', `Ссылка на профиль: @${userData?.username || userId.slice(0, 8)}`);
  };

  const formatLastSeen = (lastSeen: string) => {
    if (!lastSeen) return 'давно';
    const date = new Date(lastSeen);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMin / 60);
    const diffDays = Math.floor(diffHours / 24);
    if (diffMin < 1) return 'только что';
    if (diffMin < 60) return `${diffMin} мин. назад`;
    if (diffHours < 24) return `сегодня в ${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
    if (diffDays === 1) return `вчера в ${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
    return `${date.getDate()} ${date.toLocaleDateString('ru', { month: 'short' })}`;
  };

  const displayName = contact?.custom_name || userData?.full_name || userName || 'Пользователь';
  const canSeeActivity = presence?.canSee === true;
  const isOnline = canSeeActivity && presence?.status === 'online';

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.overlay}>
        <View style={[styles.container, { backgroundColor: colors.surface }]}>
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <Pressable onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={28} color={colors.text} />
            </Pressable>
            <Text style={[styles.headerTitle, { color: colors.text }]}>Профиль</Text>
            <View style={{ width: 28 }} />
          </View>

          <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 40 + insets.bottom }]}>
            {/* Avatar + Name */}
            <View style={styles.avatarSection}>
              <Avatar uri={userData?.avatar_url || userAvatar} name={displayName} size="xl" />
              <Text style={[styles.userName, { color: colors.text }]}>{displayName}</Text>
              {contact?.custom_name && (
                <Text style={[styles.customName, { color: colors.primary }]}>{contact.custom_name}</Text>
              )}
              <Text style={[styles.userStatus, { color: isOnline ? colors.primary : colors.textSecondary }]}>
                {!canSeeActivity
                  ? 'активность скрыта'
                  : isOnline
                    ? 'В сети'
                    : `был(а) ${formatLastSeen(presence?.lastSeen || '')}`}
              </Text>
            </View>

            {/* Action Buttons */}
            <View style={styles.actionRow}>
              <Pressable style={styles.actionBtn} onPress={() => onClose()}>
                <View style={[styles.actionIcon, { backgroundColor: colors.surfaceSecondary }]}>
                  <Ionicons name="chatbubble" size={22} color={colors.primary} />
                </View>
                <Text style={[styles.actionLabel, { color: colors.text }]}>Чат</Text>
              </Pressable>
              <Pressable style={styles.actionBtn} onPress={async () => {
                if (!chatId) {
                  platformAlert('Недоступно', 'Настройка звука доступна из открытого чата.');
                  return;
                }
                const saved = await toggleMute(chatId);
                if (!saved) {
                  platformAlert('Ошибка', 'Не удалось сохранить настройку звука.');
                }
              }}>
                <View style={[styles.actionIcon, { backgroundColor: colors.surfaceSecondary }]}>
                  <Ionicons name={currentChat?.isMuted ? 'volume-mute' : 'notifications'} size={22} color={colors.primary} />
                </View>
                <Text style={[styles.actionLabel, { color: colors.text }]}>{currentChat?.isMuted ? 'Включить звук' : 'Звук'}</Text>
              </Pressable>
              <Pressable style={styles.actionBtn} onPress={async () => {
                onClose();
                if (onStartCall) {
                  await onStartCall('video');
                  return;
                }
                if (!chatId) {
                  platformAlert('Недоступно', 'Откройте личный чат с пользователем, чтобы позвонить.');
                  return;
                }
                try {
                  await useCallStore.getState().startCall(chatId, 'video');
                  const activeCall = useCallStore.getState().activeCall;
                  if (!activeCall) throw new Error('Не удалось создать звонок.');
                  router.push({
                    pathname: '/call/[id]',
                    params: {
                      id: chatId,
                      isVideo: 'true',
                      callId: activeCall.id,
                      roomName: activeCall.roomName || '',
                    },
                  });
                } catch (callError: any) {
                  platformAlert('Ошибка', callError?.message || 'Не удалось начать звонок.');
                }
              }}>
                <View style={[styles.actionIcon, { backgroundColor: colors.surfaceSecondary }]}>
                  <Ionicons name="call" size={22} color={colors.primary} />
                </View>
                <Text style={[styles.actionLabel, { color: colors.text }]}>Звонок</Text>
              </Pressable>
              <Pressable style={styles.actionBtn} onPress={() => setShowMoreActions(true)}>
                <View style={[styles.actionIcon, { backgroundColor: colors.surfaceSecondary }]}>
                  <Ionicons name="ellipsis-horizontal" size={22} color={colors.primary} />
                </View>
                <Text style={[styles.actionLabel, { color: colors.text }]}>Ещё</Text>
              </Pressable>
            </View>

            {/* Info Section */}
            <View style={[styles.infoSection, { backgroundColor: colors.surfaceSecondary }]}>
              {userData?.username ? (
                <View style={styles.infoRow}>
                  <Ionicons name="at-outline" size={20} color={colors.primary} style={styles.infoIcon} />
                  <View style={styles.infoContent}>
                    <Text style={[styles.infoValue, { color: colors.primary }]}>@{userData.username}</Text>
                    <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>Имя пользователя</Text>
                  </View>
                </View>
              ) : null}
            </View>

            {/* Shared media — real counters, tap to open the gallery.
                null = счётчики неизвестны (загрузка/сбой) → «—», не «0». */}
            {chatId ? (
              <View style={[styles.infoSection, { backgroundColor: colors.surfaceSecondary }]}>
                {([
                  { kind: 'photo' as const, icon: 'image-outline', forms: ['фотография', 'фотографии', 'фотографий'] },
                  { kind: 'video' as const, icon: 'videocam-outline', forms: ['видео', 'видео', 'видео'] },
                  { kind: 'file' as const, icon: 'document-outline', forms: ['файл', 'файла', 'файлов'] },
                  { kind: 'link' as const, icon: 'link-outline', forms: ['ссылка', 'ссылки', 'ссылок'] },
                  { kind: 'voice' as const, icon: 'mic-outline', forms: ['голосовое сообщение', 'голосовых сообщения', 'голосовых сообщений'] },
                ]).map((item) => {
                  const rawCount = mediaCounts ? mediaCounts[item.kind] : null;
                  // Пока счётчик неизвестен, показываем нейтральную форму множественного числа.
                  const label = rawCount === null ? item.forms[2] : pluralRu(rawCount, [item.forms[0], item.forms[1], item.forms[2]]);
                  return (
                  <Pressable
                    key={item.kind}
                    style={({ pressed }) => [styles.mediaRow, { opacity: pressed ? 0.7 : 1 }]}
                    onPress={() => {
                      onClose();
                      router.push(`/chat/media/${chatId}?tab=${item.kind}` as any);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Открыть общие медиа: ${rawCount ?? 0} ${label}`}
                  >
                    <Ionicons name={item.icon as any} size={20} color={colors.primary} style={styles.infoIcon} />
                    <Text style={[styles.mediaCount, { color: colors.text }]}>
                      {rawCount === null ? '—' : rawCount}
                    </Text>
                    <Text style={[styles.mediaLabel, { color: colors.textSecondary }]}>{label}</Text>
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={colors.textTertiary}
                      style={styles.mediaChevron}
                    />
                  </Pressable>
                  );
                })}
              </View>
            ) : null}
          </ScrollView>

          {/* More Actions Menu */}
          <Modal visible={showMoreActions} transparent animationType="fade">
            <Pressable style={styles.moreOverlay} onPress={() => setShowMoreActions(false)}>
              <View style={[styles.moreMenu, { backgroundColor: colors.surface }]}>
                {!contact ? (
                  <MoreAction icon="person-add-outline" label="Добавить в контакты" onPress={() => { setShowMoreActions(false); setShowEditContact(true); }} colors={colors} />
                ) : (
                  <>
                    <MoreAction icon="create-outline" label="Изменить контакт" onPress={() => { setShowMoreActions(false); setShowEditContact(true); }} colors={colors} />
                    <MoreAction icon="trash-outline" label="Удалить контакт" onPress={handleDeleteContact} colors={colors} danger />
                  </>
                )}
                <MoreAction icon="share-outline" label="Поделиться контактом" onPress={handleShareContact} colors={colors} />
                <MoreAction icon="flag-outline" label="Пожаловаться" onPress={() => { setShowMoreActions(false); handleReport(); }} colors={colors} danger />
                {!isBlocked ? (
                  <MoreAction icon="hand-left-outline" label="Заблокировать" onPress={handleBlock} colors={colors} danger />
                ) : (
                  <MoreAction icon="checkmark-circle-outline" label="Разблокировать" onPress={handleUnblock} colors={colors} />
                )}
              </View>
            </Pressable>
          </Modal>

          {/* Report reasons */}
          <Modal
            visible={showReportReasons}
            transparent
            animationType="fade"
            onRequestClose={closeReportReasons}
          >
            <KeyboardAvoidingView
              style={styles.reportKeyboard}
              behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
              <Pressable style={styles.moreOverlay} onPress={closeReportReasons}>
                <Pressable
                  style={[styles.reportSheet, { backgroundColor: colors.surface }]}
                  onPress={(event) => event.stopPropagation()}
                >
                  <ScrollView
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={styles.reportSheetContent}
                  >
                    <Text style={[styles.editTitle, { color: colors.text, textAlign: 'left', marginBottom: 10 }]}>
                      Причина жалобы
                    </Text>

                    {REPORT_REASONS.map((item) => {
                      const active = reportReason === item.key;
                      return (
                        <Pressable
                          key={item.key}
                          onPress={() => setReportReason(item.key)}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: active }}
                          style={[
                            styles.reportReasonRow,
                            {
                              borderColor: active ? colors.primary : colors.border,
                              backgroundColor: active ? colors.primary + '14' : 'transparent',
                            },
                          ]}
                        >
                          <Ionicons
                            name={item.icon}
                            size={20}
                            color={active ? colors.primary : colors.textSecondary}
                          />
                          <Text
                            style={[
                              styles.reportReasonText,
                              { color: active ? colors.primary : colors.text },
                            ]}
                          >
                            {item.label}
                          </Text>
                          {active ? (
                            <Ionicons name="checkmark-circle" size={18} color={colors.primary} />
                          ) : null}
                        </Pressable>
                      );
                    })}

                    {reportReason === 'copyright' ? (
                      <View
                        style={[
                          styles.reportHint,
                          { backgroundColor: colors.warning + '18', borderColor: colors.warning },
                        ]}
                      >
                        <Ionicons name="alert-circle-outline" size={16} color={colors.warning} />
                        <Text style={[styles.reportHintText, { color: colors.text }]}>
                          Для жалобы на авторские права укажите в комментарии произведение,
                          нарушающий материал (ссылку, чат, дату), основание прав и контакты. Без
                          этих сведений жалоба может быть возвращена.
                        </Text>
                      </View>
                    ) : null}

                    <TextInput
                      value={reportDetails}
                      onChangeText={setReportDetails}
                      placeholder={
                        reportReason === 'copyright'
                          ? 'Произведение, нарушающий материал, основание прав, контакты'
                          : 'Комментарий (необязательно)'
                      }
                      placeholderTextColor={colors.textTertiary}
                      multiline
                      maxLength={reportReason === 'copyright' ? 1500 : 500}
                      style={[
                        styles.reportInput,
                        {
                          color: colors.text,
                          borderColor: colors.border,
                          backgroundColor: colors.surfaceSecondary,
                        },
                      ]}
                    />

                    <View style={styles.reportActions}>
                      <Pressable
                        style={[styles.reportBtn, { borderWidth: 1, borderColor: colors.border }]}
                        onPress={closeReportReasons}
                      >
                        <Text style={[styles.reportBtnText, { color: colors.textSecondary }]}>
                          Отмена
                        </Text>
                      </Pressable>
                      <Pressable
                        style={[
                          styles.reportBtn,
                          {
                            backgroundColor: '#EF4444',
                            opacity: !reportReason || reportSubmitting ? 0.5 : 1,
                          },
                        ]}
                        onPress={() => void submitReport()}
                        disabled={!reportReason || reportSubmitting}
                      >
                        {reportSubmitting ? (
                          <ActivityIndicator color="#fff" />
                        ) : (
                          <Text style={[styles.reportBtnText, { color: '#fff' }]}>
                            Отправить жалобу
                          </Text>
                        )}
                      </Pressable>
                    </View>
                  </ScrollView>
                </Pressable>
              </Pressable>
            </KeyboardAvoidingView>
          </Modal>

          {/* Edit Contact Modal */}
          <Modal visible={showEditContact} transparent animationType="fade">
            <Pressable style={styles.moreOverlay} onPress={() => setShowEditContact(false)}>
              <Pressable style={[styles.editModal, { backgroundColor: colors.surface }]}>
                <Text style={[styles.editTitle, { color: colors.text }]}>
                  {contact ? 'Изменить контакт' : 'Добавить в контакты'}
                </Text>
                <TextInput
                  style={[styles.editInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceSecondary }]}
                  placeholder="Например: Мама, Папа, Алёна..."
                  placeholderTextColor={colors.textSecondary}
                  value={customName}
                  onChangeText={setCustomName}
                  autoFocus
                />
                <View style={styles.editActions}>
                  <Pressable style={[styles.editBtn, { backgroundColor: colors.surfaceSecondary }]} onPress={() => setShowEditContact(false)}>
                    <Text style={[styles.editBtnText, { color: colors.text }]}>Отмена</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.editBtn, { backgroundColor: colors.primary }]}
                    onPress={contact ? handleUpdateContact : handleAddContact}
                  >
                    <Text style={[styles.editBtnText, { color: '#FFF' }]}>Сохранить</Text>
                  </Pressable>
                </View>
              </Pressable>
            </Pressable>
          </Modal>
        </View>
      </View>
    </Modal>
  );
}

function MoreAction({ icon, label, onPress, colors, danger }: { icon: string; label: string; onPress: () => void; colors: any; danger?: boolean }) {
  return (
    <Pressable style={[styles.moreAction, { borderBottomColor: colors.border }]} onPress={onPress}>
      <Ionicons name={icon as any} size={22} color={danger ? '#FF3B30' : colors.text} />
      <Text style={[styles.moreActionText, { color: danger ? '#FF3B30' : colors.text }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  container: { height: '92%', borderTopLeftRadius: Layout.radius['2xl'], borderTopRightRadius: Layout.radius['2xl'] },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  headerTitle: { fontSize: 17, fontWeight: '600' },
  content: { paddingBottom: 40 },
  avatarSection: { alignItems: 'center', paddingVertical: 24 },
  userName: { fontSize: 22, fontWeight: 'bold', marginTop: 12 },
  customName: { fontSize: 14, marginTop: 2 },
  userStatus: { fontSize: 14, marginTop: 4 },
  actionRow: { flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: 24, marginBottom: 24 },
  actionBtn: { alignItems: 'center', gap: 8 },
  actionIcon: { width: 56, height: 56, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { fontSize: 12, fontWeight: '500' },
  infoSection: { marginHorizontal: 16, borderRadius: Layout.radius.xl, overflow: 'hidden', marginBottom: 16 },
  infoRow: { flexDirection: 'row', alignItems: 'center', padding: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  infoIcon: { marginRight: 14 },
  infoContent: { flex: 1 },
  infoValue: { fontSize: 16, fontWeight: '500' },
  infoLabel: { fontSize: 13, marginTop: 2 },
  mediaRow: { flexDirection: 'row', alignItems: 'center', padding: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  mediaCount: { fontSize: 16, fontWeight: '500', marginRight: 6, fontVariant: ['tabular-nums'] },
  mediaLabel: { fontSize: 14 },
  mediaChevron: { marginLeft: 'auto' },
  moreOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', alignItems: 'center' },
  moreMenu: { width: '90%', maxWidth: 280, borderRadius: Layout.radius.xl, overflow: 'hidden' },
  moreAction: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  moreActionText: { fontSize: 16 },
  reportKeyboard: { flex: 1 },
  reportSheet: {
    width: '92%',
    maxWidth: 400,
    maxHeight: '86%',
    borderRadius: Layout.radius.xl,
    overflow: 'hidden',
  },
  reportSheetContent: { padding: 18 },
  reportReasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: Layout.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
  },
  reportReasonText: { flex: 1, fontSize: 14, fontWeight: '500' },
  reportHint: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderRadius: Layout.radius.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 10,
  },
  reportHintText: { flex: 1, fontSize: 12, lineHeight: 17 },
  reportInput: {
    borderWidth: 1,
    borderRadius: Layout.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 76,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  reportActions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  reportBtn: {
    flex: 1,
    borderRadius: Layout.radius.md,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reportBtnText: { fontSize: 14, fontWeight: '600' },
  editModal: { width: '92%', maxWidth: 360, borderRadius: 14, padding: 24 },
  editTitle: { fontSize: 18, fontWeight: '600', marginBottom: 16, textAlign: 'center' },
  editInput: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 14, fontSize: 16, marginBottom: 16 },
  editActions: { flexDirection: 'row', gap: 12 },
  editBtn: { flex: 1, padding: 12, borderRadius: Layout.radius.button, alignItems: 'center' },
  editBtnText: { fontSize: 15, fontWeight: '600' },
});
