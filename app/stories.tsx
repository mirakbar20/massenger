// ============================================================
// Stories / Status — 24-hour text statuses
// ============================================================
//
// Lists active stories grouped by author, opens the full-screen
// StoryViewer, and creates text statuses with a background color and an
// optional HTTPS image URL. All data comes from Supabase (no mocks).
// ============================================================

import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Avatar, GlobalSidebar } from '@/components/ui';
import {
  StoryViewer,
  formatStoryTime,
  getStoryTextColor,
  type StoryItem,
} from '@/components/ui/StoryViewer';
import { useResponsive } from '@/hooks/useResponsive';
import { useAuthStore } from '@/store/useAuthStore';
import { supabase } from '@/lib/supabase';

const STORY_BACKGROUNDS = [
  '#2AABEE',
  '#6C5CE7',
  '#E17055',
  '#00B894',
  '#FDCB6E',
  '#E84393',
  '#34495E',
  '#111827',
];

const HTTPS_URL_PATTERN = /^https:\/\/\S+$/i;

interface StoryGroup {
  userId: string;
  authorName: string;
  authorUsername: string | null;
  authorAvatar: string | null;
  stories: StoryItem[];
}

function describeError(error: unknown, fallback: string): string {
  const message =
    error instanceof Error
      ? error.message
      : error && typeof error === 'object' && 'message' in error
        ? String((error as { message?: unknown }).message || '')
        : '';
  if (/row-level security|permission denied/i.test(message)) {
    return 'Нет прав на это действие.';
  }
  if (/not authenticated|jwt/i.test(message)) return 'Нужно войти в аккаунт.';
  if (/content_length|violates check constraint/i.test(message)) {
    return 'Текст статуса должен быть от 1 до 500 символов.';
  }
  return message || fallback;
}

function statusCount(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} статус`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) {
    return `${count} статуса`;
  }
  return `${count} статусов`;
}

function latestTime(group: StoryGroup): number {
  const last = group.stories[group.stories.length - 1];
  return last ? new Date(last.created_at).getTime() : 0;
}

function mapStoryRow(row: Record<string, any>): StoryItem {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    content: typeof row.content === 'string' ? row.content : '',
    background_color:
      typeof row.background_color === 'string' && row.background_color.length > 0
        ? row.background_color
        : '#2AABEE',
    image_url:
      typeof row.image_url === 'string' && row.image_url.length > 0
        ? row.image_url
        : null,
    created_at: String(row.created_at ?? new Date().toISOString()),
    expires_at: String(row.expires_at ?? new Date().toISOString()),
    author_name: String(row.author_name || row.author_username || 'Пользователь'),
    author_username: row.author_username ? String(row.author_username) : null,
    author_avatar: row.author_avatar ? String(row.author_avatar) : null,
    viewed: Boolean(row.viewed),
    view_count: Number(row.view_count) || 0,
  };
}

export default function StoriesScreen() {
  const { colors } = useAppTheme();
  const { showGlobalSidebar } = useResponsive();
  const user = useAuthStore((state) => state.user);
  const profile = useAuthStore((state) => state.profile);

  const currentUserId = user?.id ?? null;
  const ownDisplayName =
    profile?.name || user?.email?.split('@')[0] || 'Пользователь';

  const [stories, setStories] = useState<StoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [backgroundColor, setBackgroundColor] = useState(STORY_BACKGROUNDS[0]);

  const [viewerStories, setViewerStories] = useState<StoryItem[] | null>(null);
  const [viewerIndex, setViewerIndex] = useState(0);

  const fetchStories = useCallback(async (mode: 'initial' | 'refresh' = 'initial') => {
    if (mode === 'initial') setLoading(true);
    else setRefreshing(true);
    setError(null);
    try {
      const { data, error: rpcError } = await supabase.rpc('get_active_stories');
      if (rpcError) throw rpcError;
      const rows = Array.isArray(data) ? data : [];
      setStories(rows.map((row) => mapStoryRow(row as Record<string, any>)));
    } catch (fetchError) {
      setError(describeError(fetchError, 'Не удалось загрузить статусы.'));
    } finally {
      if (mode === 'initial') setLoading(false);
      else setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void fetchStories();
    }, [fetchStories]),
  );

  const { ownGroup, otherGroups } = useMemo(() => {
    const map = new Map<string, StoryGroup>();
    for (const story of stories) {
      const existing = map.get(story.user_id);
      if (existing) {
        existing.stories.push(story);
      } else {
        map.set(story.user_id, {
          userId: story.user_id,
          authorName: story.author_name,
          authorUsername: story.author_username,
          authorAvatar: story.author_avatar,
          stories: [story],
        });
      }
    }

    const groups = Array.from(map.values()).map((group) => ({
      ...group,
      stories: [...group.stories].sort(
        (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
      ),
    }));

    const own = currentUserId
      ? groups.find((group) => group.userId === currentUserId) ?? null
      : null;
    const others = groups
      .filter((group) => group.userId !== currentUserId)
      .sort((a, b) => latestTime(b) - latestTime(a));

    return { ownGroup: own, otherGroups: others };
  }, [stories, currentUserId]);

  const openCreate = () => {
    setFormError(null);
    setCreateOpen(true);
  };

  const closeCreate = () => {
    if (creating) return;
    setCreateOpen(false);
    setFormError(null);
  };

  const openGroup = (group: StoryGroup) => {
    if (group.stories.length === 0) return;
    const firstUnviewed = group.stories.findIndex(
      (story) => !story.viewed && story.user_id !== currentUserId,
    );
    setViewerIndex(firstUnviewed >= 0 ? firstUnviewed : 0);
    setViewerStories(group.stories);
  };

  const handleViewed = useCallback((storyId: string) => {
    setStories((current) =>
      current.map((story) =>
        story.id === storyId ? { ...story, viewed: true } : story,
      ),
    );
    setViewerStories((current) =>
      current
        ? current.map((story) =>
            story.id === storyId ? { ...story, viewed: true } : story,
          )
        : current,
    );
  }, []);

  const handleDeleted = useCallback((storyId: string) => {
    setStories((current) => current.filter((story) => story.id !== storyId));
    setViewerStories((current) => {
      if (!current) return current;
      const remaining = current.filter((story) => story.id !== storyId);
      return remaining.length > 0 ? remaining : null;
    });
  }, []);

  const handlePublish = async () => {
    const trimmed = text.trim();
    if (!trimmed) {
      setFormError('Введите текст статуса.');
      return;
    }
    if (trimmed.length > 500) {
      setFormError('Максимум 500 символов.');
      return;
    }
    const image = imageUrl.trim();
    if (image && (!HTTPS_URL_PATTERN.test(image) || image.length > 2048)) {
      setFormError('Ссылка должна начинаться с https://, не содержать пробелов и быть не длиннее 2048 символов.');
      return;
    }
    if (!currentUserId) {
      setFormError('Нужно войти в аккаунт.');
      return;
    }

    setCreating(true);
    setFormError(null);
    try {
      const { error: insertError } = await supabase.from('stories').insert({
        user_id: currentUserId,
        content: trimmed,
        background_color: backgroundColor,
        image_url: image || null,
      });
      if (insertError) throw insertError;

      setCreateOpen(false);
      setText('');
      setImageUrl('');
      setBackgroundColor(STORY_BACKGROUNDS[0]);
      await fetchStories('refresh');
    } catch (publishError) {
      setFormError(describeError(publishError, 'Не удалось опубликовать статус.'));
    } finally {
      setCreating(false);
    }
  };

  const renderGroup = (group: StoryGroup) => {
    const allViewed = group.stories.every((story) => story.viewed);
    const latest = group.stories[group.stories.length - 1];
    return (
      <Pressable
        key={group.userId}
        style={[styles.groupRow, { backgroundColor: colors.surface }]}
        onPress={() => openGroup(group)}
        accessibilityRole="button"
        accessibilityLabel={`Открыть статусы ${group.authorName}`}
      >
        <View
          style={[
            styles.ring,
            { borderColor: allViewed ? colors.border : colors.primary },
          ]}
        >
          <Avatar
            uri={group.authorAvatar || undefined}
            name={group.authorName}
            size="md"
          />
        </View>
        <View style={styles.groupInfo}>
          <Text style={[styles.groupName, { color: colors.text }]} numberOfLines={1}>
            {group.authorName}
          </Text>
          <Text
            style={[styles.groupMeta, { color: colors.textSecondary }]}
            numberOfLines={1}
          >
            {statusCount(group.stories.length)}
            {latest ? ` · ${formatStoryTime(latest.created_at)}` : ''}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
      </Pressable>
    );
  };

  const previewImage =
    HTTPS_URL_PATTERN.test(imageUrl.trim()) && imageUrl.trim().length <= 2048;
  const initialLoading = loading && stories.length === 0;
  const showErrorState = Boolean(error) && stories.length === 0;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <SafeAreaView style={styles.flex} edges={['top']}>
        <View style={styles.shell}>
          {showGlobalSidebar && <GlobalSidebar />}

          <View style={styles.main}>
            <View
              style={[
                styles.header,
                { backgroundColor: colors.surface, borderBottomColor: colors.border },
              ]}
            >
              <Pressable
                onPress={() => router.back()}
                style={styles.backButton}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Назад"
              >
                <Ionicons name="chevron-back" size={26} color={colors.primary} />
              </Pressable>
              <Text style={[styles.headerTitle, { color: colors.text }]}>Статусы</Text>
              <Pressable
                onPress={openCreate}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Добавить статус"
              >
                <Ionicons
                  name="add-circle-outline"
                  size={26}
                  color={colors.primary}
                />
              </Pressable>
            </View>

            <View style={styles.content}>
              <ScrollView
                contentContainerStyle={styles.listContent}
                refreshControl={
                  <RefreshControl
                    refreshing={refreshing}
                    onRefresh={() => void fetchStories('refresh')}
                    tintColor={colors.primary}
                    colors={[colors.primary]}
                  />
                }
              >
              {error && stories.length > 0 ? (
                <View
                  style={[
                    styles.errorBanner,
                    {
                      backgroundColor: colors.error + '18',
                      borderColor: colors.error + '55',
                    },
                  ]}
                >
                  <Text style={{ color: colors.error, flex: 1, fontSize: 13 }}>
                    {error}
                  </Text>
                </View>
              ) : null}

              <Pressable
                style={[styles.createCard, { backgroundColor: colors.surface }]}
                onPress={openCreate}
                accessibilityRole="button"
                accessibilityLabel="Добавить статус"
              >
                <View style={[styles.createIcon, { backgroundColor: colors.primary }]}>
                  <Ionicons name="add" size={28} color="#FFFFFF" />
                </View>
                <View style={styles.groupInfo}>
                  <Text style={[styles.groupName, { color: colors.text }]}>
                    Добавить статус
                  </Text>
                  <Text
                    style={[styles.groupMeta, { color: colors.textSecondary }]}
                    numberOfLines={2}
                  >
                    Текст, цвет и фото. Видно 24 часа.
                  </Text>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={20}
                  color={colors.textTertiary}
                />
              </Pressable>

              {ownGroup ? (
                <View style={styles.section}>
                  {renderGroup(ownGroup)}
                </View>
              ) : null}

              {initialLoading ? (
                <View style={styles.stateContainer}>
                  <ActivityIndicator size="large" color={colors.primary} />
                  <Text style={[styles.stateText, { color: colors.textSecondary }]}>
                    Загружаем статусы…
                  </Text>
                </View>
              ) : showErrorState ? (
                <View style={styles.stateContainer}>
                  <Ionicons
                    name="cloud-offline-outline"
                    size={38}
                    color={colors.error}
                  />
                  <Text style={[styles.stateTitle, { color: colors.text }]}>
                    Не удалось загрузить статусы
                  </Text>
                  <Text style={[styles.stateText, { color: colors.textSecondary }]}>
                    {error}
                  </Text>
                  <Pressable
                    onPress={() => void fetchStories()}
                    style={[styles.retryButton, { backgroundColor: colors.primary }]}
                  >
                    <Text
                      style={{
                        color: '#FFFFFF',
                        fontWeight: Layout.fontWeight.semibold,
                      }}
                    >
                      Повторить
                    </Text>
                  </Pressable>
                </View>
              ) : otherGroups.length === 0 ? (
                ownGroup ? (
                  <Text style={[styles.subtleHint, { color: colors.textTertiary }]}>
                    Других активных статусов пока нет.
                  </Text>
                ) : (
                  <View style={styles.stateContainer}>
                    <Ionicons
                      name="sparkles-outline"
                      size={40}
                      color={colors.textTertiary}
                    />
                    <Text style={[styles.stateTitle, { color: colors.text }]}>
                      Пока нет активных статусов
                    </Text>
                    <Text style={[styles.stateText, { color: colors.textSecondary }]}>
                      Создайте первый статус — он исчезнет через 24 часа.
                    </Text>
                    <Pressable
                      onPress={openCreate}
                      style={[styles.retryButton, { backgroundColor: colors.primary }]}
                    >
                      <Text
                        style={{
                          color: '#FFFFFF',
                          fontWeight: Layout.fontWeight.semibold,
                        }}
                      >
                        Добавить статус
                      </Text>
                    </Pressable>
                  </View>
                )
              ) : (
                <View style={styles.section}>
                  <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
                    Активные статусы
                  </Text>
                  {otherGroups.map(renderGroup)}
                </View>
              )}
              </ScrollView>
            </View>
          </View>
        </View>
      </SafeAreaView>

      <Modal
        visible={createOpen}
        transparent
        animationType="fade"
        onRequestClose={closeCreate}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <Pressable style={StyleSheet.absoluteFill} onPress={closeCreate} />
          <View
            style={[
              styles.modalCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                Новый статус
              </Text>
              <Pressable onPress={closeCreate} disabled={creating} hitSlop={10}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </Pressable>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View style={[styles.preview, { backgroundColor }]}>
                {previewImage ? (
                  <>
                    <Image
                      source={{ uri: imageUrl.trim() }}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                    />
                    <View style={[StyleSheet.absoluteFill, styles.previewScrim]} />
                  </>
                ) : null}
                <Text
                  style={[
                    styles.previewText,
                    { color: previewImage ? '#FFFFFF' : getStoryTextColor(backgroundColor) },
                  ]}
                  numberOfLines={3}
                >
                  {text.trim() || 'Ваш статус'}
                </Text>
              </View>

              <TextInput
                style={[
                  styles.textArea,
                  {
                    backgroundColor: colors.inputBackground,
                    color: colors.text,
                    borderColor: colors.border,
                  },
                ]}
                value={text}
                onChangeText={(value) => {
                  setText(value);
                  setFormError(null);
                }}
                placeholder="Что у вас происходит?"
                placeholderTextColor={colors.textTertiary}
                multiline
                maxLength={500}
                textAlignVertical="top"
                editable={!creating}
              />
              <Text style={[styles.counter, { color: colors.textTertiary }]}>
                {text.length}/500
              </Text>

              <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
                Фон
              </Text>
              <View style={styles.swatchRow}>
                {STORY_BACKGROUNDS.map((color) => {
                  const selected = color === backgroundColor;
                  return (
                    <Pressable
                      key={color}
                      onPress={() => setBackgroundColor(color)}
                      style={[
                        styles.swatch,
                        { backgroundColor: color },
                        selected && styles.swatchSelected,
                      ]}
                      accessibilityRole="button"
                      accessibilityLabel={`Цвет фона ${color}`}
                      accessibilityState={{ selected }}
                    >
                      {selected ? (
                        <Ionicons
                          name="checkmark"
                          size={16}
                          color={getStoryTextColor(color)}
                        />
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>

              <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
                Ссылка на изображение (необязательно)
              </Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.inputBackground,
                    color: colors.text,
                    borderColor: colors.border,
                  },
                ]}
                value={imageUrl}
                onChangeText={(value) => {
                  setImageUrl(value);
                  setFormError(null);
                }}
                placeholder="https://example.com/photo.jpg"
                placeholderTextColor={colors.textTertiary}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                editable={!creating}
              />
              <Text style={[styles.fieldHint, { color: colors.textTertiary }]}>
                Только HTTPS, до 2048 символов. Изображение загружается с внешнего хоста — он получит IP-адрес зрителя.
              </Text>

              {formError ? (
                <Text style={[styles.formError, { color: colors.error }]}>
                  {formError}
                </Text>
              ) : null}

              <View style={styles.modalActions}>
                <Pressable
                  onPress={closeCreate}
                  disabled={creating}
                  style={[styles.modalButton, { backgroundColor: colors.surfaceSecondary }]}
                >
                  <Text style={{ color: colors.text, fontWeight: '600' }}>
                    Отмена
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => void handlePublish()}
                  disabled={creating || !text.trim()}
                  style={[
                    styles.modalButton,
                    {
                      backgroundColor: colors.primary,
                      opacity: creating || !text.trim() ? 0.6 : 1,
                    },
                  ]}
                >
                  {creating ? (
                    <ActivityIndicator color="#FFFFFF" size="small" />
                  ) : (
                    <Text style={{ color: '#FFFFFF', fontWeight: '600' }}>
                      Опубликовать
                    </Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {viewerStories ? (
        <StoryViewer
          visible
          stories={viewerStories}
          initialIndex={viewerIndex}
          currentUserId={currentUserId ?? ''}
          onClose={() => setViewerStories(null)}
          onViewed={handleViewed}
          onDeleted={handleDeleted}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  shell: { flex: 1, flexDirection: 'row' },
  main: { flex: 1 },
  content: {
    flex: 1,
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backButton: {
    width: 40,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  listContent: {
    padding: Layout.spacing.lg,
    paddingBottom: Layout.spacing['4xl'],
    gap: Layout.spacing.md,
  },
  errorBanner: {
    borderWidth: 1,
    borderRadius: Layout.radius.md,
    padding: Layout.spacing.md,
    flexDirection: 'row',
  },
  createCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.md,
    padding: Layout.spacing.lg,
    borderRadius: Layout.radius.xl,
    ...Layout.shadow[1],
  },
  createIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.md,
    padding: Layout.spacing.md,
    borderRadius: Layout.radius.xl,
    ...Layout.shadow[1],
  },
  ring: {
    borderWidth: 2,
    borderRadius: Layout.radius.full,
    padding: 2,
  },
  groupInfo: {
    flex: 1,
    minWidth: 0,
  },
  groupName: {
    fontSize: 16,
    fontWeight: '600',
  },
  groupMeta: {
    fontSize: 13,
    marginTop: 2,
  },
  section: {
    gap: Layout.spacing.sm,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: Layout.spacing.sm,
  },
  subtleHint: {
    fontSize: 13,
    textAlign: 'center',
    marginTop: Layout.spacing.sm,
  },
  stateContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Layout.spacing['4xl'],
    gap: Layout.spacing.sm,
  },
  stateTitle: {
    fontSize: 17,
    fontWeight: '600',
    textAlign: 'center',
  },
  stateText: {
    fontSize: 14,
    textAlign: 'center',
    paddingHorizontal: Layout.spacing.lg,
  },
  retryButton: {
    marginTop: Layout.spacing.md,
    paddingHorizontal: Layout.spacing.xl,
    paddingVertical: Layout.spacing.md,
    borderRadius: Layout.radius.button,
  },
  modalBackdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Layout.spacing.lg,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  modalCard: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '90%',
    borderRadius: Layout.radius.modal,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Layout.spacing.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Layout.spacing.md,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  preview: {
    height: 140,
    borderRadius: Layout.radius.lg,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Layout.spacing.lg,
    marginBottom: Layout.spacing.md,
  },
  previewScrim: {
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  previewText: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '600',
    textAlign: 'center',
  },
  textArea: {
    minHeight: 96,
    borderRadius: Layout.radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Layout.spacing.md,
    paddingTop: Layout.spacing.md,
    paddingBottom: Layout.spacing.md,
    fontSize: 15,
  },
  counter: {
    fontSize: 12,
    textAlign: 'right',
    marginTop: 4,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: Layout.spacing.md,
    marginBottom: Layout.spacing.sm,
  },
  swatchRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Layout.spacing.sm,
  },
  swatch: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchSelected: {
    borderWidth: 3,
    borderColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  input: {
    height: 46,
    borderRadius: Layout.radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Layout.spacing.md,
    fontSize: 15,
  },
  fieldHint: {
    fontSize: 12,
    marginTop: 4,
  },
  formError: {
    fontSize: 13,
    marginTop: Layout.spacing.md,
  },
  modalActions: {
    flexDirection: 'row',
    gap: Layout.spacing.md,
    marginTop: Layout.spacing.lg,
  },
  modalButton: {
    flex: 1,
    height: 46,
    borderRadius: Layout.radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
