import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useResponsive } from '@/hooks/useResponsive';
import { Layout } from '@/constants/Layout';
import { Avatar, GlobalSidebar } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { platformAlert } from '@/lib/platformAlert';

const MAX_COMMENT_LENGTH = 2000;

interface ProfileRecord {
  id: string;
  username: string | null;
  full_name: string | null;
  avatar_url: string | null;
}

interface ParentMessageRecord {
  id: string;
  chat_id: string;
  sender_id: string;
  content: string | null;
  type: string | null;
  created_at: string;
  deleted_at: string | null;
}

interface ChannelRecord {
  id: string;
  type: string;
  name: string | null;
  username: string | null;
}

interface CommentRecord {
  id: string;
  message_id: string;
  chat_id: string;
  author_id: string;
  content: string;
  created_at: string;
}

interface ParentPost {
  id: string;
  chatId: string;
  senderName: string;
  senderAvatar?: string;
  content: string;
  type: string;
  createdAt: string;
}

interface ChannelComment {
  id: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatar?: string;
  content: string;
  createdAt: string;
}

interface CurrentAuthor {
  name?: string;
  username?: string;
  avatar?: string;
}

function describeError(error: unknown, fallback: string): string {
  const message =
    error instanceof Error
      ? error.message
      : error && typeof error === 'object' && 'message' in error
        ? String((error as { message?: unknown }).message || '')
        : '';

  if (/row-level security|permission denied|42501/i.test(message)) {
    return 'Недостаточно прав для этого действия.';
  }
  if (/violates check constraint|char_length|content_length/i.test(message)) {
    return 'Комментарий должен содержать от 1 до 2000 символов.';
  }
  if (/not authenticated|jwt|not a chat member/i.test(message)) {
    return 'Нужно войти в аккаунт и быть подписчиком канала.';
  }
  return message || fallback;
}

function formatCommentTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const time = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return time;
  return `${date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })}, ${time}`;
}

function formatPostDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const day = date.toLocaleDateString('ru-RU', { day: '2-digit', month: 'long' });
  const time = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return `${day}, ${time}`;
}

function getPostPreview(content: string, type: string): string {
  const normalizedType = (type || 'text').toLowerCase();
  const labels: Record<string, string> = {
    image: 'Фото',
    video: 'Видео',
    voice: 'Голосовое сообщение',
    file: 'Файл',
    gif: 'GIF',
    sticker: 'Стикер',
    poll: 'Опрос',
    task: 'Задача',
  };

  const text = (content || '').trim();
  if (normalizedType !== 'text' && normalizedType !== 'link') {
    const label = labels[normalizedType] || 'Вложение';
    if (text && !/^https?:\/\//i.test(text)) return `${label}: ${text}`;
    return label;
  }
  return text || 'Пост без текста';
}

function normalizeComment(
  row: CommentRecord,
  profilesById: Map<string, ProfileRecord>,
  fallback?: CurrentAuthor,
): ChannelComment {
  const profile = profilesById.get(row.author_id);
  return {
    id: row.id,
    authorId: row.author_id,
    authorName: profile?.full_name || profile?.username || fallback?.name || 'Участник',
    authorUsername: profile?.username || fallback?.username || '',
    authorAvatar: profile?.avatar_url || fallback?.avatar || undefined,
    content: row.content || '',
    createdAt: row.created_at,
  };
}

export default function ChannelCommentsScreen() {
  const { messageId: messageIdParam, chatId: chatIdParam } = useLocalSearchParams<{
    messageId?: string;
    chatId?: string;
  }>();
  const messageId = typeof messageIdParam === 'string' ? messageIdParam : undefined;
  const routeChatId = typeof chatIdParam === 'string' ? chatIdParam : undefined;

  const { colors } = useAppTheme();
  const { showGlobalSidebar, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();
  const user = useAuthStore((state) => state.user);
  const profile = useAuthStore((state) => state.profile);
  const userId = user?.id;

  const listRef = useRef<FlatList<ChannelComment>>(null);
  const requestRef = useRef(0);

  const [post, setPost] = useState<ParentPost | null>(null);
  const [chatTitle, setChatTitle] = useState('');
  const [comments, setComments] = useState<ChannelComment[]>([]);
  const [membershipRole, setMembershipRole] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [composerError, setComposerError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const isMember = membershipRole !== null;
  const isAdmin = membershipRole === 'admin' || membershipRole === 'owner';

  const load = useCallback(
    async (mode: 'initial' | 'refresh' | 'focus' = 'initial') => {
      if (!messageId) {
        setLoading(false);
        setPost(null);
        setError('Пост не найден.');
        return;
      }
      if (!userId) {
        setLoading(false);
        setPost(null);
        setError('Нужно войти в аккаунт.');
        return;
      }

      const requestId = requestRef.current + 1;
      requestRef.current = requestId;

      if (mode === 'initial') setLoading(true);
      else if (mode === 'refresh') setRefreshing(true);
      setError(null);

      try {
        const { data: parentData, error: parentError } = await supabase
          .from('messages')
          .select('id, chat_id, sender_id, content, type, created_at, deleted_at')
          .eq('id', messageId)
          .maybeSingle();

        if (parentError) throw parentError;
        if (!parentData || parentData.deleted_at) {
          throw new Error('Пост не найден или был удалён.');
        }

        const parent = parentData as ParentMessageRecord;
        if (!parent.chat_id) throw new Error('Канал не найден.');
        if (routeChatId && routeChatId !== parent.chat_id) {
          throw new Error('Этот пост принадлежит другому каналу.');
        }

        const { data: channelData, error: channelError } = await supabase
          .from('chats')
          .select('id, type, name, username')
          .eq('id', parent.chat_id)
          .maybeSingle();

        if (channelError) throw channelError;
        if (!channelData || channelData.type !== 'channel') {
          throw new Error('Комментарии доступны только для постов канала.');
        }

        const [membershipResult, commentsResult] = await Promise.all([
          supabase
            .from('chat_participants')
            .select('role')
            .eq('chat_id', parent.chat_id)
            .eq('user_id', userId)
            .maybeSingle(),
          supabase
            .from('channel_comments')
            .select('id, message_id, chat_id, author_id, content, created_at')
            .eq('message_id', messageId)
            .eq('chat_id', parent.chat_id)
            .is('deleted_at', null)
            .order('created_at', { ascending: true }),
        ]);

        if (membershipResult.error) throw membershipResult.error;
        if (commentsResult.error) throw commentsResult.error;
        if (requestRef.current !== requestId) return;

        const rows = (commentsResult.data || []) as unknown as CommentRecord[];
        const profileIds = Array.from(
          new Set([parent.sender_id, ...rows.map((row) => row.author_id)].filter(Boolean)),
        );
        const profilesById = new Map<string, ProfileRecord>();

        if (profileIds.length > 0) {
          const { data: profiles, error: profilesError } = await supabase
            .from('profiles')
            .select('id, username, full_name, avatar_url')
            .in('id', profileIds);

          if (!profilesError && profiles) {
            for (const item of profiles as ProfileRecord[]) {
              profilesById.set(item.id, item);
            }
          }
        }

        if (requestRef.current !== requestId) return;

        const sender = profilesById.get(parent.sender_id);
        const channel = channelData as ChannelRecord;

        setPost({
          id: parent.id,
          chatId: parent.chat_id,
          senderName: sender?.full_name || sender?.username || 'Канал',
          senderAvatar: sender?.avatar_url || undefined,
          content: parent.content || '',
          type: parent.type || 'text',
          createdAt: parent.created_at,
        });
        setChatTitle(
          channel.name || (channel.username ? `@${channel.username}` : 'Канал'),
        );
        setMembershipRole(membershipResult.data?.role || null);
        setComments(rows.map((row) => normalizeComment(row, profilesById)));
      } catch (loadError) {
        if (requestRef.current !== requestId) return;
        setError(describeError(loadError, 'Не удалось загрузить комментарии.'));
        if (mode === 'initial') {
          setPost(null);
          setChatTitle('');
          setComments([]);
          setMembershipRole(null);
        }
      } finally {
        if (requestRef.current === requestId) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [messageId, routeChatId, userId],
  );

  useFocusEffect(
    useCallback(() => {
      void load('focus');
    }, [load]),
  );

  const handleSend = async () => {
    if (!post || !user) return;
    const content = draft.trim();
    if (!content) return;
    if (content.length > MAX_COMMENT_LENGTH) {
      setComposerError('Комментарий должен быть не длиннее 2000 символов.');
      return;
    }
    if (!isMember) {
      setComposerError('Только подписчики канала могут оставлять комментарии.');
      return;
    }
    if (sending) return;

    setSending(true);
    setComposerError(null);

    try {
      const { data, error: insertError } = await supabase
        .from('channel_comments')
        .insert({
          message_id: post.id,
          chat_id: post.chatId,
          author_id: user.id,
          content,
        })
        .select('id, message_id, chat_id, author_id, content, created_at')
        .single();

      if (insertError) throw insertError;

      const row = data as CommentRecord;
      const metadata = user.user_metadata || {};
      const inserted: ChannelComment = {
        id: row.id,
        authorId: user.id,
        authorName:
          profile?.name || metadata.full_name || metadata.username || 'Вы',
        authorUsername: profile?.username || metadata.username || '',
        authorAvatar: profile?.avatar || metadata.avatar_url || undefined,
        content: row.content,
        createdAt: row.created_at,
      };

      setDraft('');
      setComments((previous) =>
        previous.some((item) => item.id === inserted.id)
          ? previous
          : [...previous, inserted],
      );
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (sendError) {
      setComposerError(
        describeError(sendError, 'Не удалось отправить комментарий.'),
      );
    } finally {
      setSending(false);
    }
  };

  const deleteComment = async (comment: ChannelComment) => {
    if (deletingId) return;
    setDeletingId(comment.id);

    try {
      const { error: deleteError } = await supabase
        .from('channel_comments')
        .update({ deleted_at: new Date().toISOString() })
        .eq('id', comment.id);

      if (deleteError) throw deleteError;
      setComments((previous) => previous.filter((item) => item.id !== comment.id));
    } catch (deleteError) {
      platformAlert(
        'Не удалось удалить комментарий',
        describeError(deleteError, 'Повторите попытку позже.'),
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleDelete = (comment: ChannelComment) => {
    if (comment.authorId !== user?.id && !isAdmin) return;
    platformAlert(
      'Удалить комментарий',
      'Комментарий будет скрыт для всех подписчиков канала.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: () => {
            void deleteComment(comment);
          },
        },
      ],
    );
  };

  const renderComment = ({ item }: { item: ChannelComment }) => {
    const isOwn = item.authorId === user?.id;
    const canDelete = isOwn || isAdmin;
    const deleting = deletingId === item.id;

    return (
      <View style={[styles.commentRow, { borderBottomColor: colors.border }]}>
        <Avatar uri={item.authorAvatar} name={item.authorName} size="sm" />
        <View style={styles.commentBody}>
          <View style={styles.commentHeader}>
            <Text style={[styles.commentAuthor, { color: colors.text }]} numberOfLines={1}>
              {item.authorName}
              {isOwn ? ' (Вы)' : ''}
            </Text>
            <Text style={[styles.commentTime, { color: colors.textTertiary }]}>
              {formatCommentTime(item.createdAt)}
            </Text>
            <View style={{ flex: 1 }} />
            {canDelete ? (
              <Pressable
                onPress={() => handleDelete(item)}
                disabled={deleting}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Удалить комментарий ${item.authorName}`}
                style={({ pressed }) => [
                  styles.deleteButton,
                  { opacity: pressed || deleting ? 0.5 : 1 },
                ]}
              >
                {deleting ? (
                  <ActivityIndicator size="small" color={colors.error} />
                ) : (
                  <Ionicons name="trash-outline" size={16} color={colors.textTertiary} />
                )}
              </Pressable>
            ) : null}
          </View>
          {item.authorUsername && !isOwn ? (
            <Text
              style={[styles.commentUsername, { color: colors.textSecondary }]}
              numberOfLines={1}
            >
              @{item.authorUsername}
            </Text>
          ) : null}
          <Text style={[styles.commentText, { color: colors.text }]}>
            {item.content}
          </Text>
        </View>
      </View>
    );
  };

  const listHeader = post ? (
    <View>
      <View
        style={[
          styles.postCard,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <View style={styles.postHeader}>
          <Avatar uri={post.senderAvatar} name={post.senderName} size="sm" />
          <View style={styles.postHeaderText}>
            <Text
              style={[styles.postAuthor, { color: colors.text }]}
              numberOfLines={1}
            >
              {post.senderName}
            </Text>
            <Text style={[styles.postDate, { color: colors.textTertiary }]}>
              {formatPostDate(post.createdAt)}
            </Text>
          </View>
          <Ionicons name="megaphone" size={14} color={colors.primary} />
        </View>
        <Text
          style={[styles.postText, { color: colors.text }]}
          numberOfLines={6}
        >
          {getPostPreview(post.content, post.type)}
        </Text>
      </View>

      {error ? (
        <View
          style={[
            styles.errorBanner,
            { backgroundColor: colors.error + '18', borderColor: colors.error + '55' },
          ]}
        >
          <Ionicons name="alert-circle-outline" size={16} color={colors.error} />
          <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>
          <Pressable
            onPress={() => void load('refresh')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Повторить загрузку комментариев"
          >
            <Text style={[styles.retryText, { color: colors.primary }]}>
              Повторить
            </Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
          КОММЕНТАРИИ ({comments.length})
        </Text>
      </View>
    </View>
  ) : null;

  const listEmpty = (
    <View style={styles.emptyState}>
      <Ionicons
        name="chatbubble-ellipses-outline"
        size={38}
        color={colors.textTertiary}
      />
      <Text style={[styles.emptyTitle, { color: colors.text }]}>
        Комментариев пока нет
      </Text>
      <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
        {isMember
          ? 'Будьте первым, кто обсудит этот пост.'
          : 'Читать и оставлять комментарии могут только подписчики канала.'}
      </Text>
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <View style={{ flex: 1, flexDirection: 'row' }}>
          {showGlobalSidebar ? <GlobalSidebar /> : null}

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
              <View style={styles.headerText}>
                <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
                  Комментарии
                </Text>
                {chatTitle ? (
                  <Text
                    style={[styles.headerSubtitle, { color: colors.textSecondary }]}
                    numberOfLines={1}
                  >
                    {chatTitle}
                  </Text>
                ) : null}
              </View>
              <Pressable
                onPress={() => void load('refresh')}
                disabled={refreshing || loading}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Обновить комментарии"
                style={[styles.refreshButton, { opacity: refreshing || loading ? 0.5 : 1 }]}
              >
                {refreshing ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Ionicons name="refresh" size={22} color={colors.primary} />
                )}
              </Pressable>
            </View>

            {loading && !post ? (
              <View style={styles.stateContainer}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={[styles.stateText, { color: colors.textSecondary }]}>
                  Загружаем комментарии…
                </Text>
              </View>
            ) : error && !post ? (
              <View style={styles.stateContainer}>
                <Ionicons name="cloud-offline-outline" size={40} color={colors.error} />
                <Text style={[styles.stateTitle, { color: colors.text }]}>
                  Не удалось загрузить комментарии
                </Text>
                <Text style={[styles.stateText, { color: colors.textSecondary }]}>
                  {error}
                </Text>
                <Pressable
                  onPress={() => void load('initial')}
                  style={[styles.retryButton, { backgroundColor: colors.primary }]}
                  accessibilityRole="button"
                >
                  <Text style={[styles.retryButtonText, { color: colors.onPrimary }]}>
                    Повторить
                  </Text>
                </Pressable>
              </View>
            ) : !post ? (
              <View style={styles.stateContainer}>
                <Ionicons name="megaphone-outline" size={40} color={colors.textTertiary} />
                <Text style={[styles.stateTitle, { color: colors.text }]}>
                  Пост не найден
                </Text>
                <Text style={[styles.stateText, { color: colors.textSecondary }]}>
                  Возможно, он был удалён или доступ к каналу ограничен.
                </Text>
              </View>
            ) : (
              <KeyboardAvoidingView
                style={{ flex: 1 }}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
              >
                <FlatList
                  ref={listRef}
                  data={comments}
                  keyExtractor={(item) => item.id}
                  renderItem={renderComment}
                  ListHeaderComponent={listHeader}
                  ListEmptyComponent={listEmpty}
                  contentContainerStyle={[
                    styles.listContent,
                    { maxWidth: contentMaxWidth, width: '100%', alignSelf: 'center' },
                  ]}
                  keyboardShouldPersistTaps="handled"
                  refreshing={refreshing}
                  onRefresh={() => void load('refresh')}
                  showsVerticalScrollIndicator={false}
                />

                <View
                  style={[
                    styles.composer,
                    {
                      backgroundColor: colors.surface,
                      borderTopColor: colors.border,
                      paddingBottom: Math.max(insets.bottom, Layout.spacing.sm),
                    },
                  ]}
                >
                  {isMember ? (
                    <>
                      <View
                        style={[
                          styles.composerRow,
                          {
                            backgroundColor: colors.inputBackground,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <TextInput
                          style={[styles.composerInput, { color: colors.text }]}
                          placeholder="Написать комментарий…"
                          placeholderTextColor={colors.textTertiary}
                          value={draft}
                          onChangeText={(value) => {
                            setDraft(value);
                            if (composerError) setComposerError(null);
                          }}
                          multiline
                          maxLength={MAX_COMMENT_LENGTH}
                          editable={!sending}
                          accessibilityLabel="Текст комментария"
                        />
                        <Pressable
                          onPress={() => void handleSend()}
                          disabled={!draft.trim() || sending}
                          hitSlop={6}
                          accessibilityRole="button"
                          accessibilityLabel="Отправить комментарий"
                          style={({ pressed }) => [
                            styles.sendButton,
                            {
                              backgroundColor: colors.primary,
                              opacity: !draft.trim() || sending ? 0.45 : pressed ? 0.7 : 1,
                            },
                          ]}
                        >
                          {sending ? (
                            <ActivityIndicator size="small" color={colors.onPrimary} />
                          ) : (
                            <Ionicons name="send" size={16} color={colors.onPrimary} />
                          )}
                        </Pressable>
                      </View>
                      {composerError ? (
                        <Text style={[styles.composerError, { color: colors.error }]}>
                          {composerError}
                        </Text>
                      ) : null}
                      {draft.length > 1800 ? (
                        <Text
                          style={[styles.counter, { color: colors.textTertiary }]}
                        >
                          {draft.length}/{MAX_COMMENT_LENGTH}
                        </Text>
                      ) : null}
                    </>
                  ) : (
                    <View
                      style={[
                        styles.memberNotice,
                        {
                          backgroundColor: colors.surfaceSecondary,
                          borderColor: colors.border,
                        },
                      ]}
                    >
                      <Ionicons
                        name="lock-closed-outline"
                        size={17}
                        color={colors.textSecondary}
                      />
                      <Text
                        style={[styles.memberNoticeText, { color: colors.textSecondary }]}
                      >
                        Комментировать могут только подписчики канала.
                      </Text>
                    </View>
                  )}
                </View>
              </KeyboardAvoidingView>
            )}
          </View>
        </View>
      </SafeAreaView>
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
    minHeight: 56,
    paddingVertical: Layout.spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backButton: {
    width: 36,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: Layout.fontWeight.bold,
  },
  headerSubtitle: {
    fontSize: 12,
    marginTop: 1,
  },
  refreshButton: {
    width: 36,
    alignItems: 'flex-end',
  },
  listContent: {
    paddingHorizontal: Layout.spacing.md,
    paddingTop: Layout.spacing.md,
    paddingBottom: Layout.spacing.sm,
    flexGrow: 1,
  },
  postCard: {
    borderRadius: Layout.radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Layout.spacing.lg,
    marginBottom: Layout.spacing.md,
  },
  postHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.md,
  },
  postHeaderText: {
    flex: 1,
    minWidth: 0,
  },
  postAuthor: {
    fontSize: 14,
    fontWeight: Layout.fontWeight.semibold,
  },
  postDate: {
    fontSize: 11,
    marginTop: 1,
  },
  postText: {
    fontSize: 15,
    lineHeight: 21,
    marginTop: Layout.spacing.sm,
  },
  sectionHeader: {
    marginBottom: Layout.spacing.sm,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: Layout.fontWeight.semibold,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.md,
    padding: Layout.spacing.md,
    marginBottom: Layout.spacing.sm,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  retryText: {
    fontSize: 12,
    fontWeight: Layout.fontWeight.semibold,
  },
  commentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Layout.spacing.md,
    paddingVertical: Layout.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  commentBody: {
    flex: 1,
    minWidth: 0,
  },
  commentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
  },
  commentAuthor: {
    fontSize: 14,
    fontWeight: Layout.fontWeight.semibold,
    flexShrink: 1,
  },
  commentTime: {
    fontSize: 11,
  },
  deleteButton: {
    padding: 2,
  },
  commentUsername: {
    fontSize: 11,
    marginTop: 1,
  },
  commentText: {
    fontSize: 15,
    lineHeight: 21,
    marginTop: 3,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Layout.spacing['3xl'],
    paddingHorizontal: Layout.spacing.lg,
    gap: Layout.spacing.sm,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: Layout.fontWeight.semibold,
    textAlign: 'center',
  },
  emptyText: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    maxWidth: 300,
  },
  composer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Layout.spacing.md,
    paddingTop: Layout.spacing.sm,
    gap: Layout.spacing.xs,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Layout.spacing.sm,
    borderRadius: Layout.radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.sm,
  },
  composerInput: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    maxHeight: 120,
    paddingTop: 0,
    paddingBottom: 0,
    minHeight: 22,
  },
  sendButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerError: {
    fontSize: 12,
    lineHeight: 17,
  },
  counter: {
    alignSelf: 'flex-end',
    fontSize: 11,
  },
  memberNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
    borderRadius: Layout.radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Layout.spacing.md,
  },
  memberNoticeText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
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
  retryButtonText: {
    fontWeight: Layout.fontWeight.semibold,
  },
});
