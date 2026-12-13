// ============================================================
// Channels — public channel discovery and creation
// ============================================================

import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Avatar, GlobalSidebar, SearchBar } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useChatStore } from '@/store/useChatStore';
import { useOrgStore } from '@/store/useOrgStore';
import { useResponsive } from '@/hooks/useResponsive';
import { platformAlert } from '@/lib/platformAlert';

interface PublicChannel {
  id: string;
  name: string | null;
  username: string | null;
  avatar_url: string | null;
  members_count: number;
  is_member: boolean;
  created_at: string;
}

const USERNAME_PATTERN = /^[a-z0-9_]{3,32}$/;

function describeError(error: unknown, fallback: string): string {
  const message =
    error instanceof Error
      ? error.message
      : error && typeof error === 'object' && 'message' in error
        ? String((error as { message?: unknown }).message || '')
        : '';
  if (/duplicate key|unique/i.test(message)) return 'Этот @username уже занят.';
  if (/not authenticated|jwt/i.test(message)) return 'Нужно войти в аккаунт.';
  return message || fallback;
}

function membersLabel(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} подписчик`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${count} подписчика`;
  return `${count} подписчиков`;
}

export default function ChannelsScreen() {
  const { colors } = useAppTheme();
  const { showGlobalSidebar } = useResponsive();
  const fetchChats = useChatStore((state) => state.fetchChats);
  const ensureChat = useChatStore((state) => state.ensureChat);
  const activeWorkspaceId = useOrgStore((state) => state.activeWorkspaceId);

  const [channels, setChannels] = useState<PublicChannel[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [joiningId, setJoiningId] = useState<string | null>(null);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);

  const queryRef = useRef(query);
  queryRef.current = query;

  const fetchChannels = useCallback(async (search: string) => {
    setLoading(true);
    setError(null);
    try {
      const { data, error: rpcError } = await supabase.rpc('list_public_channels', {
        p_search: search.trim() || null,
      });
      if (rpcError) throw rpcError;
      const rows = ((data || []) as PublicChannel[]).map((row) => ({
        ...row,
        members_count: Number(row.members_count) || 0,
        is_member: Boolean(row.is_member),
      }));
      setChannels(rows);
    } catch (fetchError) {
      setError(describeError(fetchError, 'Не удалось загрузить список каналов.'));
      setChannels([]);
    } finally {
      setLoading(false);
    }
  }, []);

  // Debounced search + refresh whenever the screen gains focus.
  useFocusEffect(
    useCallback(() => {
      const timer = setTimeout(() => {
        void fetchChannels(queryRef.current);
      }, queryRef.current.trim() ? 300 : 0);
      return () => clearTimeout(timer);
    }, [fetchChannels, query]),
  );

  const handleOpenChannel = async (channel: PublicChannel) => {
    await ensureChat(channel.id);
    router.push(`/chat/${channel.id}`);
  };

  const handleJoinChannel = async (channel: PublicChannel) => {
    if (joiningId) return;
    setJoiningId(channel.id);
    try {
      const { error: joinError } = await supabase.rpc('join_channel', {
        p_chat_id: channel.id,
      });
      if (joinError) throw joinError;

      setChannels((current) =>
        current.map((item) =>
          item.id === channel.id
            ? {
                ...item,
                is_member: true,
                members_count: item.members_count + (item.is_member ? 0 : 1),
              }
            : item,
        ),
      );

      await fetchChats();
      router.push(`/chat/${channel.id}`);
    } catch (joinError) {
      platformAlert('Не удалось вступить', describeError(joinError, 'Повторите попытку позже.'));
    } finally {
      setJoiningId(null);
    }
  };

  const resetForm = () => {
    setName('');
    setUsername('');
    setAvatarUrl('');
    setIsPrivate(false);
    setFormError(null);
  };

  const closeCreateModal = () => {
    if (creating) return;
    setIsCreateOpen(false);
    resetForm();
  };

  const handleUsernameChange = (value: string) => {
    const clean = value
      .replace(/^@+/, '')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, 32);
    setUsername(clean);
    setFormError(null);
  };

  const handleCreate = async () => {
    if (creating) return;

    const trimmedName = name.trim();
    const cleanUsername = username.trim().toLowerCase();
    const trimmedAvatar = avatarUrl.trim();

    if (!trimmedName) {
      setFormError('Введите название канала.');
      return;
    }
    if (!USERNAME_PATTERN.test(cleanUsername)) {
      setFormError('Username: 3–32 символа, только a-z, 0-9 и _.');
      return;
    }
    if (trimmedAvatar && !/^https:\/\//i.test(trimmedAvatar)) {
      setFormError('Ссылка на аватар должна начинаться с https://');
      return;
    }

    setCreating(true);
    setFormError(null);
    try {
      // Give a clear message before the unique constraint fires. RLS may hide
      // non-public rows, in which case create_channel still enforces uniqueness.
      const { data: existing } = await supabase
        .from('chats')
        .select('id')
        .eq('username', cleanUsername)
        .limit(1)
        .maybeSingle();
      if (existing) {
        setFormError('Этот @username уже занят.');
        return;
      }

      const channelId = randomUUID();
      const { error: createError } = await supabase.rpc('create_channel', {
        p_chat_id: channelId,
        p_name: trimmedName,
        p_username: cleanUsername,
        p_avatar_url: trimmedAvatar || null,
      });
      if (createError) throw createError;

      let privacyFailed = false;
      if (isPrivate) {
        const { error: privacyError } = await supabase.rpc('set_channel_private', {
          p_chat_id: channelId,
          p_private: true,
        });
        privacyFailed = Boolean(privacyError);
      }

      if (activeWorkspaceId) {
        const { error: workspaceError } = await supabase.rpc('set_chat_workspace', {
          p_chat_id: channelId,
          p_workspace_id: activeWorkspaceId,
        });
        if (workspaceError) {
          console.warn('Channel workspace binding failed:', workspaceError.message);
        }
      }

      await fetchChats();
      setIsCreateOpen(false);
      resetForm();
      if (privacyFailed) {
        platformAlert(
          'Канал создан',
          'Не удалось включить приватность. Откройте настройки канала и включите её ещё раз.',
        );
      }
      router.push(`/chat/${channelId}`);
    } catch (createError) {
      setFormError(describeError(createError, 'Не удалось создать канал.'));
    } finally {
      setCreating(false);
    }
  };

  const renderChannel = ({ item }: { item: PublicChannel }) => {
    const title = item.name || item.username || 'Канал';
    const isJoining = joiningId === item.id;

    return (
      <Pressable
        onPress={item.is_member ? () => void handleOpenChannel(item) : undefined}
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${membersLabel(item.members_count)}`}
        style={({ pressed }) => [
          styles.channelRow,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
          pressed && item.is_member && styles.channelRowPressed,
        ]}
      >
        <Avatar uri={item.avatar_url || undefined} name={title} size="md" />

        <View style={styles.channelInfo}>
          <View style={styles.channelTitleRow}>
            <Ionicons name="megaphone" size={14} color={colors.primary} />
            <Text style={[styles.channelTitle, { color: colors.text }]} numberOfLines={1}>
              {title}
            </Text>
          </View>
          {item.username ? (
            <Text style={[styles.channelUsername, { color: colors.primary }]} numberOfLines={1}>
              @{item.username}
            </Text>
          ) : null}
          <Text style={[styles.channelMembers, { color: colors.textSecondary }]} numberOfLines={1}>
            {membersLabel(item.members_count)}
          </Text>
        </View>

        {item.is_member ? (
          <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
        ) : (
          <Pressable
            onPress={(event) => {
              event.stopPropagation();
              void handleJoinChannel(item);
            }}
            disabled={isJoining}
            accessibilityRole="button"
            accessibilityLabel={`Вступить в канал ${title}`}
            style={[
              styles.joinButton,
              { backgroundColor: colors.primary, opacity: isJoining ? 0.7 : 1 },
            ]}
          >
            {isJoining ? (
              <ActivityIndicator size="small" color={colors.onPrimary} />
            ) : (
              <Text style={[styles.joinButtonText, { color: colors.onPrimary }]}>Вступить</Text>
            )}
          </Pressable>
        )}
      </Pressable>
    );
  };

  const initialLoading = loading && channels.length === 0;
  const showErrorState = Boolean(error) && channels.length === 0;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <View style={{ flex: 1, flexDirection: 'row' }}>
          {showGlobalSidebar && <GlobalSidebar />}

          <View style={styles.main}>
            <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
              <Pressable onPress={() => router.back()} style={styles.backButton} hitSlop={12}>
                <Ionicons name="chevron-back" size={26} color={colors.primary} />
              </Pressable>
              <Text style={[styles.headerTitle, { color: colors.text }]}>Каналы</Text>
              <Pressable
                onPress={() => setIsCreateOpen(true)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Создать канал"
                style={styles.createHeaderButton}
              >
                <Ionicons name="add-circle-outline" size={26} color={colors.primary} />
              </Pressable>
            </View>

            <View style={styles.content}>
              <View style={styles.searchWrap}>
                <SearchBar
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Поиск по названию или @username"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>

              {initialLoading ? (
                <View style={styles.stateContainer}>
                  <ActivityIndicator size="large" color={colors.primary} />
                  <Text style={[styles.stateText, { color: colors.textSecondary }]}>
                    Загружаем каналы…
                  </Text>
                </View>
              ) : showErrorState ? (
                <View style={styles.stateContainer}>
                  <Ionicons name="cloud-offline-outline" size={38} color={colors.error} />
                  <Text style={[styles.stateTitle, { color: colors.text }]}>
                    Не удалось загрузить каналы
                  </Text>
                  <Text style={[styles.stateText, { color: colors.textSecondary }]}>{error}</Text>
                  <Pressable
                    onPress={() => void fetchChannels(query)}
                    style={[styles.retryButton, { backgroundColor: colors.primary }]}
                  >
                    <Text style={{ color: colors.onPrimary, fontWeight: Layout.fontWeight.semibold }}>
                      Повторить
                    </Text>
                  </Pressable>
                </View>
              ) : (
                <FlatList
                  data={channels}
                  keyExtractor={(item) => item.id}
                  renderItem={renderChannel}
                  refreshing={loading}
                  onRefresh={() => void fetchChannels(query)}
                  contentContainerStyle={styles.listContent}
                  keyboardShouldPersistTaps="handled"
                  ItemSeparatorComponent={() => <View style={{ height: Layout.spacing.sm }} />}
                  ListHeaderComponent={
                    error ? (
                      <View style={[styles.errorBanner, { backgroundColor: colors.error + '18', borderColor: colors.error + '55' }]}>
                        <Text style={{ color: colors.error, flex: 1, fontSize: 13 }}>{error}</Text>
                      </View>
                    ) : null
                  }
                  ListEmptyComponent={
                    !loading ? (
                      <View style={styles.stateContainer}>
                        <Ionicons name="megaphone-outline" size={40} color={colors.textTertiary} />
                        <Text style={[styles.stateTitle, { color: colors.text }]}>
                          {query.trim() ? 'Каналы не найдены' : 'Публичных каналов пока нет'}
                        </Text>
                        <Text style={[styles.stateText, { color: colors.textSecondary }]}>
                          {query.trim()
                            ? 'Попробуйте изменить поисковый запрос.'
                            : 'Создайте первый канал и приглашайте подписчиков.'}
                        </Text>
                        {!query.trim() && (
                          <Pressable
                            onPress={() => setIsCreateOpen(true)}
                            style={[styles.retryButton, { backgroundColor: colors.primary }]}
                          >
                            <Text style={{ color: colors.onPrimary, fontWeight: Layout.fontWeight.semibold }}>
                              Создать канал
                            </Text>
                          </Pressable>
                        )}
                      </View>
                    ) : null
                  }
                />
              )}
            </View>
          </View>
        </View>
      </SafeAreaView>

      <Modal
        visible={isCreateOpen}
        transparent
        animationType="fade"
        onRequestClose={closeCreateModal}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <Pressable style={StyleSheet.absoluteFill} onPress={closeCreateModal} />
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Создать канал</Text>
              <Pressable onPress={closeCreateModal} hitSlop={10} disabled={creating}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </Pressable>
            </View>

            <View style={styles.previewRow}>
              <Avatar uri={avatarUrl.trim() || undefined} name={name.trim() || 'К'} size="md" />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.previewName, { color: colors.text }]} numberOfLines={1}>
                  {name.trim() || 'Название канала'}
                </Text>
                <Text style={[styles.previewUsername, { color: colors.textSecondary }]} numberOfLines={1}>
                  {username ? `@${username}` : '@username'}
                </Text>
              </View>
            </View>

            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Название</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, color: colors.text }]}
              placeholder="Например, Продуктовые новости"
              placeholderTextColor={colors.textTertiary}
              value={name}
              onChangeText={(value) => {
                setName(value);
                setFormError(null);
              }}
              maxLength={80}
              editable={!creating}
            />

            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Username</Text>
            <View style={[styles.usernameInputWrap, { backgroundColor: colors.inputBackground }]}>
              <Text style={[styles.usernamePrefix, { color: colors.textTertiary }]}>@</Text>
              <TextInput
                style={[styles.usernameInput, { color: colors.text }]}
                placeholder="product_news"
                placeholderTextColor={colors.textTertiary}
                value={username}
                onChangeText={handleUsernameChange}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={32}
                editable={!creating}
              />
            </View>
            <Text style={[styles.fieldHint, { color: colors.textTertiary }]}>
              3–32 символа: a-z, 0-9 и _
            </Text>

            <View
              style={[
                styles.toggleRow,
                { backgroundColor: colors.inputBackground, borderColor: colors.border },
              ]}
            >
              <View style={styles.toggleInfo}>
                <Text style={[styles.toggleTitle, { color: colors.text }]}>Приватный канал</Text>
                <Text style={[styles.toggleHint, { color: colors.textSecondary }]}>
                  Не показывается в поиске. Вступить можно только по ссылке-приглашению.
                </Text>
              </View>
              <Switch
                value={isPrivate}
                onValueChange={(value) => {
                  setIsPrivate(value);
                  setFormError(null);
                }}
                disabled={creating}
                trackColor={{ false: colors.border, true: colors.primary + '80' }}
                thumbColor={isPrivate ? colors.primary : colors.surface}
              />
            </View>

            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
              Ссылка на аватар (необязательно)
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, color: colors.text }]}
              placeholder="https://example.com/avatar.png"
              placeholderTextColor={colors.textTertiary}
              value={avatarUrl}
              onChangeText={(value) => {
                setAvatarUrl(value);
                setFormError(null);
              }}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              editable={!creating}
            />

            {formError ? (
              <Text style={[styles.formError, { color: colors.error }]}>{formError}</Text>
            ) : null}

            <View style={styles.modalActions}>
              <Pressable
                onPress={closeCreateModal}
                disabled={creating}
                style={[styles.modalButton, { backgroundColor: colors.surfaceSecondary }]}
              >
                <Text style={{ color: colors.text, fontWeight: Layout.fontWeight.semibold }}>
                  Отмена
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void handleCreate()}
                disabled={creating || !name.trim() || !username.trim()}
                style={[
                  styles.modalButton,
                  {
                    backgroundColor: colors.primary,
                    opacity: creating || !name.trim() || !username.trim() ? 0.55 : 1,
                  },
                ]}
              >
                {creating ? (
                  <ActivityIndicator size="small" color={colors.onPrimary} />
                ) : (
                  <Text style={{ color: colors.onPrimary, fontWeight: Layout.fontWeight.semibold }}>
                    Создать
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  main: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.md,
    height: Platform.OS === 'ios' ? 48 : 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backButton: {
    width: 36,
  },
  headerTitle: {
    flex: 1,
    fontSize: 18,
    fontWeight: Layout.fontWeight.bold,
  },
  createHeaderButton: {
    width: 36,
    alignItems: 'flex-end',
  },
  content: {
    flex: 1,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    paddingHorizontal: Layout.spacing.md,
  },
  searchWrap: {
    paddingVertical: Layout.spacing.md,
  },
  listContent: {
    paddingBottom: Layout.spacing.xl,
    flexGrow: 1,
  },
  channelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.md,
    padding: Layout.spacing.md,
    borderRadius: Layout.radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  channelRowPressed: {
    opacity: 0.72,
  },
  channelInfo: {
    flex: 1,
    minWidth: 0,
  },
  channelTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  channelTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: Layout.fontWeight.semibold,
  },
  channelUsername: {
    fontSize: 13,
    marginTop: 1,
  },
  channelMembers: {
    fontSize: 12,
    marginTop: 2,
  },
  joinButton: {
    minWidth: 92,
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.sm,
    borderRadius: Layout.radius.chip,
    alignItems: 'center',
    justifyContent: 'center',
  },
  joinButtonText: {
    fontSize: 13,
    fontWeight: Layout.fontWeight.semibold,
  },
  stateContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Layout.spacing.xl,
    paddingHorizontal: Layout.spacing.lg,
    gap: Layout.spacing.sm,
  },
  stateTitle: {
    fontSize: 17,
    fontWeight: Layout.fontWeight.semibold,
    textAlign: 'center',
    marginTop: Layout.spacing.xs,
  },
  stateText: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 320,
  },
  retryButton: {
    marginTop: Layout.spacing.md,
    paddingHorizontal: Layout.spacing.lg,
    paddingVertical: Layout.spacing.sm,
    borderRadius: Layout.radius.chip,
  },
  errorBanner: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.md,
    padding: Layout.spacing.md,
    marginBottom: Layout.spacing.sm,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Layout.spacing.md,
  },
  modalCard: {
    width: '100%',
    maxWidth: 440,
    borderRadius: Layout.radius.modal,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Layout.spacing.lg,
    ...Layout.shadow[4],
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Layout.spacing.md,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: Layout.fontWeight.bold,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.md,
    marginBottom: Layout.spacing.md,
  },
  previewName: {
    fontSize: 16,
    fontWeight: Layout.fontWeight.semibold,
  },
  previewUsername: {
    fontSize: 13,
    marginTop: 1,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: Layout.fontWeight.semibold,
    marginBottom: 6,
    marginTop: Layout.spacing.sm,
  },
  input: {
    borderRadius: Layout.radius.md,
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Platform.OS === 'web' ? 12 : 10,
    fontSize: 15,
  },
  usernameInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Layout.radius.md,
    paddingHorizontal: Layout.spacing.md,
  },
  usernamePrefix: {
    fontSize: 15,
    marginRight: 2,
  },
  usernameInput: {
    flex: 1,
    paddingVertical: Platform.OS === 'web' ? 12 : 10,
    fontSize: 15,
  },
  fieldHint: {
    fontSize: 11,
    marginTop: 4,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.md,
    padding: Layout.spacing.md,
    marginTop: Layout.spacing.md,
  },
  toggleInfo: {
    flex: 1,
    minWidth: 0,
  },
  toggleTitle: {
    fontSize: 14,
    fontWeight: Layout.fontWeight.semibold,
  },
  toggleHint: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  formError: {
    fontSize: 13,
    marginTop: Layout.spacing.md,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Layout.spacing.sm,
    marginTop: Layout.spacing.lg,
  },
  modalButton: {
    minWidth: 110,
    paddingHorizontal: Layout.spacing.lg,
    paddingVertical: Layout.spacing.md,
    borderRadius: Layout.radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
