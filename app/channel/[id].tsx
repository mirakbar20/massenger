import React, { useCallback, useState } from 'react';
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
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useResponsive } from '@/hooks/useResponsive';
import { Layout } from '@/constants/Layout';
import { Avatar, GlobalSidebar } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { useChatStore } from '@/store/useChatStore';
import { useOrgStore } from '@/store/useOrgStore';
import { platformAlert } from '@/lib/platformAlert';

const USERNAME_PATTERN = /^[a-z0-9_]{3,32}$/;
const SUBSCRIBER_PAGE_SIZE = 500;
const SUBSCRIBER_SAFETY_LIMIT = 5000;
const SCHEDULED_CONTENT_MAX = 4000;
const SCHEDULED_LOCAL_DATETIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;
const SCHEDULED_ISO_WITH_ZONE_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i;

function formatLocalDateTimeInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function parseScheduledPublishAt(value: string): Date | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (SCHEDULED_ISO_WITH_ZONE_PATTERN.test(trimmed)) {
    const zonedDate = new Date(trimmed);
    return Number.isNaN(zonedDate.getTime()) ? null : zonedDate;
  }

  const match = SCHEDULED_LOCAL_DATETIME_PATTERN.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hours = Number(match[4]);
  const minutes = Number(match[5]);
  const seconds = match[6] ? Number(match[6]) : 0;

  if (month < 1 || month > 12 || hours > 23 || minutes > 59 || seconds > 59) {
    return null;
  }

  const localDate = new Date(year, month - 1, day, hours, minutes, seconds, 0);
  if (
    localDate.getFullYear() !== year ||
    localDate.getMonth() !== month - 1 ||
    localDate.getDate() !== day ||
    localDate.getHours() !== hours ||
    localDate.getMinutes() !== minutes ||
    localDate.getSeconds() !== seconds
  ) {
    return null;
  }

  return localDate;
}

function formatScheduledPublishAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

interface ChannelRecord {
  id: string;
  type: string;
  name: string | null;
  username: string | null;
  description: string | null;
  avatar_url: string | null;
  is_private: boolean | null;
  workspace_id: string | null;
  created_at: string;
}

interface SubscriberProfile {
  id: string;
  username: string | null;
  full_name: string | null;
  avatar_url: string | null;
}

interface SubscriberRow {
  user_id: string;
  role: string | null;
  joined_at: string | null;
  profile: SubscriberProfile | SubscriberProfile[] | null;
}

interface Subscriber {
  id: string;
  name: string;
  username: string;
  avatar?: string;
  role: string;
}

interface ChannelAnalytics {
  totalPosts: number;
  postsLast7Days: number;
  lastPostAt: string | null;
}

interface ScheduledChannelPost {
  id: string;
  content: string;
  publish_at: string;
}

function describeError(error: unknown, fallback: string): string {
  const message =
    error instanceof Error
      ? error.message
      : error && typeof error === 'object' && 'message' in error
        ? String((error as { message?: unknown }).message || '')
        : '';

  if (/duplicate key|unique/i.test(message)) return 'Этот @username уже занят.';
  if (/not authenticated|jwt/i.test(message)) return 'Нужно войти в аккаунт.';
  if (/scheduled_channel_posts_content_length/i.test(message)) {
    return 'Текст поста должен быть от 1 до 4000 символов.';
  }
  if (/only pending scheduled posts|clients may only cancel/i.test(message)) {
    return 'Этот пост уже нельзя изменить.';
  }
  if (/row-level security/i.test(message)) {
    return 'Недостаточно прав для управления отложенными постами.';
  }
  if (/admins cannot leave/i.test(message)) {
    return 'Администратор не может покинуть канал. Удалите канал или передайте права другому участнику.';
  }
  if (/admins cannot be removed/i.test(message)) return 'Администратора нельзя удалить из канала.';
  if (/only channel admins|permission denied|42501/i.test(message)) {
    return 'Недостаточно прав для этого действия.';
  }
  if (/not found|not a subscriber/i.test(message)) return 'Канал или подписчик не найден.';
  return message || fallback;
}

function membersLabel(count: number): string {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} подписчик`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${count} подписчика`;
  return `${count} подписчиков`;
}

function normalizeSubscriber(row: SubscriberRow): Subscriber {
  const profile = Array.isArray(row.profile) ? row.profile[0] : row.profile;
  const username = profile?.username || '';
  return {
    id: row.user_id,
    name: profile?.full_name || username || 'Подписчик',
    username,
    avatar: profile?.avatar_url || undefined,
    role: (row.role || 'member').toLowerCase(),
  };
}

function isAdminRole(role: string | undefined): boolean {
  return role === 'admin' || role === 'owner';
}

function formatAnalyticsDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export default function ChannelSettingsScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const chatId = id;
  const { colors } = useAppTheme();
  const { showGlobalSidebar, contentMaxWidth } = useResponsive();
  const insets = useSafeAreaInsets();
  const user = useAuthStore((state) => state.user);
  const fetchChats = useChatStore((state) => state.fetchChats);
  const workspaces = useOrgStore((state) => state.workspaces);
  const activeWorkspaceId = useOrgStore((state) => state.activeWorkspaceId);
  const fetchWorkspaces = useOrgStore((state) => state.fetchWorkspaces);

  const [channel, setChannel] = useState<ChannelRecord | null>(null);
  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionKey, setActionKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [isPrivate, setIsPrivate] = useState(false);
  const [privacySaving, setPrivacySaving] = useState(false);
  const [workspaceSaving, setWorkspaceSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [analytics, setAnalytics] = useState<ChannelAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [scheduledPosts, setScheduledPosts] = useState<ScheduledChannelPost[]>([]);
  const [scheduledPostsLoading, setScheduledPostsLoading] = useState(false);
  const [scheduledPostsRefreshing, setScheduledPostsRefreshing] = useState(false);
  const [scheduledPostsError, setScheduledPostsError] = useState<string | null>(null);
  const [scheduledModalOpen, setScheduledModalOpen] = useState(false);
  const [scheduledContent, setScheduledContent] = useState('');
  const [scheduledPublishAt, setScheduledPublishAt] = useState('');
  const [scheduledFormError, setScheduledFormError] = useState<string | null>(null);
  const [scheduledSaving, setScheduledSaving] = useState(false);
  const [cancelingScheduledId, setCancelingScheduledId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [description, setDescription] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');

  const loadAnalytics = useCallback(async () => {
    if (!chatId) return;

    setAnalyticsLoading(true);
    setAnalyticsError(null);

    try {
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

      const [totalResult, recentResult, lastResult] = await Promise.all([
        supabase
          .from('messages')
          .select('id', { count: 'exact', head: true })
          .eq('chat_id', chatId)
          .is('deleted_at', null),
        supabase
          .from('messages')
          .select('id', { count: 'exact', head: true })
          .eq('chat_id', chatId)
          .is('deleted_at', null)
          .gte('created_at', sevenDaysAgo),
        supabase
          .from('messages')
          .select('created_at')
          .eq('chat_id', chatId)
          .is('deleted_at', null)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      if (totalResult.error) throw totalResult.error;
      if (recentResult.error) throw recentResult.error;
      if (lastResult.error) throw lastResult.error;

      setAnalytics({
        totalPosts: totalResult.count ?? 0,
        postsLast7Days: recentResult.count ?? 0,
        lastPostAt: lastResult.data?.created_at ?? null,
      });
    } catch (analyticsLoadError) {
      setAnalytics(null);
      setAnalyticsError(
        describeError(analyticsLoadError, 'Не удалось загрузить аналитику канала.'),
      );
    } finally {
      setAnalyticsLoading(false);
    }
  }, [chatId]);

  const loadScheduledPosts = useCallback(
    async (mode: 'initial' | 'refresh' = 'initial') => {
      if (!chatId) return;

      if (mode === 'initial') setScheduledPostsLoading(true);
      else setScheduledPostsRefreshing(true);
      setScheduledPostsError(null);

      try {
        const { data, error: scheduledError } = await supabase
          .from('scheduled_channel_posts')
          .select('id, content, publish_at')
          .eq('chat_id', chatId)
          .eq('status', 'pending')
          .order('publish_at', { ascending: true })
          .limit(200);

        if (scheduledError) throw scheduledError;

        setScheduledPosts((data || []) as ScheduledChannelPost[]);
      } catch (scheduledLoadError) {
        setScheduledPostsError(
          describeError(
            scheduledLoadError,
            'Не удалось загрузить отложенные посты.',
          ),
        );
      } finally {
        setScheduledPostsLoading(false);
        setScheduledPostsRefreshing(false);
      }
    },
    [chatId],
  );

  const loadChannel = useCallback(
    async (mode: 'initial' | 'refresh' = 'initial') => {
      if (!chatId) {
        setLoading(false);
        setError('Канал не найден.');
        return;
      }

      if (mode === 'initial') setLoading(true);
      else setRefreshing(true);
      setError(null);

      try {
        const channelResult = await supabase
          .from('chats')
          .select('id, type, name, username, description, avatar_url, is_private, workspace_id, created_at')
          .eq('id', chatId)
          .eq('type', 'channel')
          .maybeSingle();

        if (channelResult.error) throw channelResult.error;
        if (!channelResult.data) throw new Error('Канал не найден или недоступен.');

        const rows: SubscriberRow[] = [];
        for (
          let from = 0;
          from < SUBSCRIBER_SAFETY_LIMIT;
          from += SUBSCRIBER_PAGE_SIZE
        ) {
          const { data, error: subscribersError } = await supabase
            .from('chat_participants')
            .select('user_id, role, joined_at, profile:profiles(id, username, full_name, avatar_url)')
            .eq('chat_id', chatId)
            .order('joined_at', { ascending: true })
            .order('user_id', { ascending: true })
            .range(from, from + SUBSCRIBER_PAGE_SIZE - 1);

          if (subscribersError) throw subscribersError;

          const page = (data || []) as unknown as SubscriberRow[];
          rows.push(...page);
          if (page.length < SUBSCRIBER_PAGE_SIZE) break;
        }

        const record = channelResult.data as ChannelRecord;
        const normalizedSubscribers = rows
          .map(normalizeSubscriber)
          .filter((item) => Boolean(item.id));
        const viewer = normalizedSubscribers.find((item) => item.id === user?.id);

        setChannel(record);
        setSubscribers(normalizedSubscribers);
        setName(record.name || '');
        setUsername(record.username || '');
        setDescription(record.description || '');
        setAvatarUrl(record.avatar_url || '');
        setIsPrivate(Boolean(record.is_private));
        setFormError(null);

        if (isAdminRole(viewer?.role)) {
          void loadAnalytics();
          void loadScheduledPosts();
        } else {
          setAnalytics(null);
          setAnalyticsError(null);
          setScheduledPosts([]);
          setScheduledPostsError(null);
          setScheduledPostsLoading(false);
        }
      } catch (loadError) {
        setError(describeError(loadError, 'Не удалось загрузить канал.'));
        if (mode === 'initial') {
          setChannel(null);
          setSubscribers([]);
          setAnalytics(null);
          setAnalyticsError(null);
          setScheduledPosts([]);
          setScheduledPostsError(null);
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [chatId, loadAnalytics, loadScheduledPosts, user?.id],
  );

  useFocusEffect(
    useCallback(() => {
      void loadChannel('initial');
      void fetchWorkspaces();
    }, [fetchWorkspaces, loadChannel]),
  );

  const currentSubscriber = subscribers.find((item) => item.id === user?.id);
  const isMember = Boolean(currentSubscriber);
  const isAdmin = isAdminRole(currentSubscriber?.role);
  const channelTitle = channel?.name || (channel?.username ? `@${channel.username}` : 'Канал');
  const inviteLink = chatId ? Linking.createURL(`/channel/join/${chatId}`) : null;
  const activeWorkspace = workspaces.find((workspace) => workspace.id === activeWorkspaceId) || null;
  const boundWorkspace = workspaces.find((workspace) => workspace.id === channel?.workspace_id) || null;
  const canBindWorkspace =
    Boolean(activeWorkspace) &&
    (activeWorkspace?.role === 'owner' || activeWorkspace?.role === 'admin');

  const handleUsernameChange = (value: string) => {
    const clean = value
      .replace(/^@+/, '')
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '')
      .slice(0, 32);
    setUsername(clean);
    setFormError(null);
  };

  const handleSave = async () => {
    if (!chatId || !isAdmin || saving) return;

    const trimmedName = name.trim();
    const cleanUsername = username.trim().toLowerCase();
    const trimmedDescription = description.trim();
    const trimmedAvatar = avatarUrl.trim();

    if (!trimmedName) {
      setFormError('Введите название канала.');
      return;
    }
    if (trimmedName.length > 80) {
      setFormError('Название должно быть не длиннее 80 символов.');
      return;
    }
    if (cleanUsername && !USERNAME_PATTERN.test(cleanUsername)) {
      setFormError('Username: 3–32 символа, только a-z, 0-9 и _.');
      return;
    }
    if (trimmedDescription.length > 500) {
      setFormError('Описание должно быть не длиннее 500 символов.');
      return;
    }
    if (trimmedAvatar && !/^https?:\/\//i.test(trimmedAvatar)) {
      setFormError('Ссылка на аватар должна начинаться с http:// или https://');
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const { error: updateError } = await supabase.rpc('update_channel', {
        p_chat_id: chatId,
        p_name: trimmedName,
        p_username: cleanUsername || null,
        p_description: trimmedDescription || null,
        p_avatar_url: trimmedAvatar || null,
      });
      if (updateError) throw updateError;

      setChannel((previous) =>
        previous
          ? {
              ...previous,
              name: trimmedName,
              username: cleanUsername || null,
              description: trimmedDescription || null,
              avatar_url: trimmedAvatar || null,
            }
          : previous,
      );
      setUsername(cleanUsername);
      setDescription(trimmedDescription);
      setAvatarUrl(trimmedAvatar);
      await fetchChats();
      platformAlert('Сохранено', 'Информация о канале обновлена.');
    } catch (saveError) {
      setFormError(describeError(saveError, 'Не удалось сохранить изменения.'));
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePrivate = async (nextValue: boolean) => {
    if (!chatId || !isAdmin || privacySaving) return;

    setIsPrivate(nextValue);
    setPrivacySaving(true);
    setFormError(null);
    try {
      const { error: privacyError } = await supabase.rpc('set_channel_private', {
        p_chat_id: chatId,
        p_private: nextValue,
      });
      if (privacyError) throw privacyError;

      setChannel((previous) =>
        previous ? { ...previous, is_private: nextValue } : previous,
      );
    } catch (privacyError) {
      setIsPrivate(!nextValue);
      setFormError(
        describeError(privacyError, 'Не удалось изменить приватность канала.'),
      );
    } finally {
      setPrivacySaving(false);
    }
  };

  const performBindWorkspace = async () => {
    if (!chatId || !activeWorkspaceId || workspaceSaving) return;

    setWorkspaceSaving(true);
    setFormError(null);
    try {
      const { error: workspaceError } = await supabase.rpc('set_chat_workspace', {
        p_chat_id: chatId,
        p_workspace_id: activeWorkspaceId,
      });
      if (workspaceError) throw workspaceError;

      setChannel((previous) =>
        previous ? { ...previous, workspace_id: activeWorkspaceId } : previous,
      );
      platformAlert(
        'Workspace привязан',
        'Новые вложения канала будут учитываться в лимите хранилища этого workspace.',
      );
    } catch (workspaceError) {
      setFormError(
        describeError(workspaceError, 'Не удалось привязать канал к workspace.'),
      );
    } finally {
      setWorkspaceSaving(false);
    }
  };

  const handleBindWorkspace = () => {
    if (!activeWorkspace || !canBindWorkspace || workspaceSaving) return;
    const bindingText = channel?.workspace_id
      ? `Канал будет учитываться в хранилище «${activeWorkspace.name}» вместо «${boundWorkspace?.name || 'другого workspace'}».`
      : `Вложения канала начнут учитываться в хранилище «${activeWorkspace.name}».`;
    platformAlert(
      'Привязать канал к workspace?',
      `${bindingText} Это влияет только на учёт лимита вложений.`,
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Привязать',
          onPress: () => { void performBindWorkspace(); },
        },
      ],
    );
  };

  const handleCopyInviteLink = async () => {
    if (!inviteLink) return;
    await Clipboard.setStringAsync(inviteLink);
    platformAlert(
      'Ссылка скопирована',
      'Отправьте её тем, кого хотите пригласить в канал.',
    );
  };

  const removeSubscriber = async (subscriber: Subscriber) => {
    if (!chatId) return;
    setActionKey(`remove:${subscriber.id}`);
    try {
      const { error: removeError } = await supabase.rpc('remove_channel_member', {
        p_chat_id: chatId,
        p_user_id: subscriber.id,
      });
      if (removeError) throw removeError;

      setSubscribers((previous) => previous.filter((item) => item.id !== subscriber.id));
      await fetchChats();
    } catch (removeError) {
      platformAlert(
        'Не удалось удалить подписчика',
        describeError(removeError, 'Повторите попытку позже.'),
      );
    } finally {
      setActionKey(null);
    }
  };

  const handleRemoveSubscriber = (subscriber: Subscriber) => {
    if (actionKey) return;
    platformAlert(
      'Удалить подписчика',
      `Удалить ${subscriber.name} из канала?`,
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: () => {
            void removeSubscriber(subscriber);
          },
        },
      ],
    );
  };

  const leaveChannel = async () => {
    if (!chatId) return;
    setActionKey('leave');
    try {
      const { error: leaveError } = await supabase.rpc('leave_channel', {
        p_chat_id: chatId,
      });
      if (leaveError) throw leaveError;

      await fetchChats();
      router.replace('/(tabs)/chats');
    } catch (leaveError) {
      platformAlert(
        'Не удалось покинуть канал',
        describeError(leaveError, 'Повторите попытку позже.'),
      );
    } finally {
      setActionKey(null);
    }
  };

  const handleLeaveChannel = () => {
    if (actionKey) return;
    platformAlert(
      'Покинуть канал',
      'Вы уверены, что хотите покинуть канал? Сообщения канала больше не будут доступны.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Покинуть',
          style: 'destructive',
          onPress: () => {
            void leaveChannel();
          },
        },
      ],
    );
  };

  const deleteChannel = async () => {
    if (!chatId) return;
    setActionKey('delete');
    try {
      const { error: deleteError } = await supabase.rpc('delete_channel', {
        p_chat_id: chatId,
      });
      if (deleteError) throw deleteError;

      await fetchChats();
      router.replace('/(tabs)/chats');
    } catch (deleteError) {
      platformAlert(
        'Не удалось удалить канал',
        describeError(deleteError, 'Повторите попытку позже.'),
      );
    } finally {
      setActionKey(null);
    }
  };

  const handleDeleteChannel = () => {
    if (actionKey) return;
    platformAlert(
      'Удалить канал',
      'Канал будет удалён вместе со всеми сообщениями и подписчиками. Это действие необратимо.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: () => {
            void deleteChannel();
          },
        },
      ],
    );
  };

  const openScheduledPostModal = () => {
    setScheduledContent('');
    setScheduledPublishAt(
      formatLocalDateTimeInput(new Date(Date.now() + 60 * 60 * 1000)),
    );
    setScheduledFormError(null);
    setScheduledModalOpen(true);
  };

  const closeScheduledPostModal = () => {
    if (scheduledSaving) return;
    setScheduledModalOpen(false);
    setScheduledFormError(null);
  };

  const handleCreateScheduledPost = async () => {
    if (!chatId || !user?.id || scheduledSaving) return;

    const content = scheduledContent.trim();
    if (!content) {
      setScheduledFormError('Введите текст поста.');
      return;
    }
    if (content.length > SCHEDULED_CONTENT_MAX) {
      setScheduledFormError('Текст поста должен быть не длиннее 4000 символов.');
      return;
    }

    const publishDate = parseScheduledPublishAt(scheduledPublishAt);
    if (!publishDate) {
      setScheduledFormError(
        'Укажите дату и время в формате ГГГГ-ММ-ДД ЧЧ:ММ или ISO.',
      );
      return;
    }
    if (publishDate.getTime() <= Date.now()) {
      setScheduledFormError('Время публикации должно быть в будущем.');
      return;
    }

    setScheduledSaving(true);
    setScheduledFormError(null);
    try {
      const { data, error: createError } = await supabase
        .from('scheduled_channel_posts')
        .insert({
          chat_id: chatId,
          author_id: user.id,
          content,
          publish_at: publishDate.toISOString(),
        })
        .select('id, content, publish_at')
        .single();

      if (createError) throw createError;
      if (!data) throw new Error('Не удалось создать отложенный пост.');

      const createdPost = data as ScheduledChannelPost;
      setScheduledPosts((previous) =>
        [...previous, createdPost].sort(
          (left, right) =>
            new Date(left.publish_at).getTime() -
            new Date(right.publish_at).getTime(),
        ),
      );
      setScheduledModalOpen(false);
      setScheduledContent('');
      setScheduledPublishAt('');
      platformAlert(
        'Пост запланирован',
        `Публикация: ${formatScheduledPublishAt(createdPost.publish_at)}.`,
      );
    } catch (createScheduledError) {
      setScheduledFormError(
        describeError(
          createScheduledError,
          'Не удалось запланировать пост. Повторите попытку позже.',
        ),
      );
    } finally {
      setScheduledSaving(false);
    }
  };

  const cancelScheduledPost = async (post: ScheduledChannelPost) => {
    if (!chatId || cancelingScheduledId) return;

    setCancelingScheduledId(post.id);
    try {
      const { data, error: cancelError } = await supabase
        .from('scheduled_channel_posts')
        .update({ status: 'canceled' })
        .eq('id', post.id)
        .eq('chat_id', chatId)
        .eq('status', 'pending')
        .select('id');

      if (cancelError) throw cancelError;
      if (!data || data.length === 0) {
        throw new Error('Пост уже отправлен или отменён.');
      }

      setScheduledPosts((previous) =>
        previous.filter((item) => item.id !== post.id),
      );
    } catch (cancelScheduledError) {
      platformAlert(
        'Не удалось отменить пост',
        describeError(cancelScheduledError, 'Повторите попытку позже.'),
      );
      void loadScheduledPosts('refresh');
    } finally {
      setCancelingScheduledId(null);
    }
  };

  const handleCancelScheduledPost = (post: ScheduledChannelPost) => {
    if (cancelingScheduledId) return;
    platformAlert(
      'Отменить отложенный пост',
      'Пост не будет опубликован в канале.',
      [
        { text: 'Назад', style: 'cancel' },
        {
          text: 'Отменить пост',
          style: 'destructive',
          onPress: () => {
            void cancelScheduledPost(post);
          },
        },
      ],
    );
  };

  const renderSubscriber = ({ item }: { item: Subscriber }) => {
    const isRowAdmin = isAdminRole(item.role);
    const isCurrentUser = item.id === user?.id;
    const removing = actionKey === `remove:${item.id}`;

    return (
      <View style={[styles.subscriberRow, { borderBottomColor: colors.border }]}>
        <Avatar uri={item.avatar} name={item.name} size="md" />
        <View style={styles.subscriberInfo}>
          <Text style={[styles.subscriberName, { color: colors.text }]} numberOfLines={1}>
            {item.name}
            {isCurrentUser ? ' (Вы)' : ''}
          </Text>
          {item.username ? (
            <Text style={[styles.subscriberUsername, { color: colors.textSecondary }]} numberOfLines={1}>
              @{item.username}
            </Text>
          ) : null}
          {isRowAdmin ? (
            <View style={[styles.roleBadge, { backgroundColor: colors.primary + '18' }]}>
              <Ionicons name="shield-checkmark" size={11} color={colors.primary} />
              <Text style={[styles.roleBadgeText, { color: colors.primary }]}>Админ</Text>
            </View>
          ) : null}
        </View>

        {isAdmin && !isCurrentUser && !isRowAdmin ? (
          <Pressable
            onPress={() => handleRemoveSubscriber(item)}
            disabled={Boolean(actionKey)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Удалить подписчика ${item.name}`}
            style={({ pressed }) => [styles.removeButton, { opacity: pressed || removing ? 0.55 : 1 }]}
          >
            {removing ? (
              <ActivityIndicator size="small" color={colors.error} />
            ) : (
              <Ionicons name="person-remove-outline" size={20} color={colors.error} />
            )}
          </Pressable>
        ) : null}
      </View>
    );
  };

  const listHeader = channel ? (
    <View>
      {error ? (
        <View
          style={[
            styles.errorBanner,
            { backgroundColor: colors.error + '18', borderColor: colors.error + '55' },
          ]}
        >
          <Text style={{ color: colors.error, flex: 1, fontSize: 13 }}>{error}</Text>
        </View>
      ) : null}

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.channelTop}>
          <Avatar uri={channel.avatar_url || undefined} name={channelTitle} size="xl" />
          <View style={styles.channelTopInfo}>
            <View style={styles.channelNameRow}>
              <Ionicons name="megaphone" size={15} color={colors.primary} />
              <Text style={[styles.channelName, { color: colors.text }]} numberOfLines={2}>
                {channelTitle}
              </Text>
            </View>
            {channel.username ? (
              <Text style={[styles.channelUsername, { color: colors.primary }]} numberOfLines={1}>
                @{channel.username}
              </Text>
            ) : null}
            <Text style={[styles.channelMeta, { color: colors.textSecondary }]}>
              {isMember
                ? membersLabel(subscribers.length)
                : channel.username
                  ? 'Публичный канал'
                  : 'Приватный канал'}
            </Text>
            {isAdmin ? (
              <View
                style={[
                  styles.privacyStatus,
                  {
                    backgroundColor: isPrivate
                      ? colors.primary + '18'
                      : colors.surfaceSecondary,
                  },
                ]}
              >
                <Ionicons
                  name={isPrivate ? 'lock-closed' : 'globe-outline'}
                  size={12}
                  color={isPrivate ? colors.primary : colors.textSecondary}
                />
                <Text
                  style={[
                    styles.privacyStatusText,
                    { color: isPrivate ? colors.primary : colors.textSecondary },
                  ]}
                  numberOfLines={2}
                >
                  {isPrivate
                    ? 'Приватный канал — скрыт из поиска'
                    : 'Публичный канал — виден в поиске'}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {!isMember ? (
          <View
            style={[
              styles.infoBanner,
              { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
            ]}
          >
            <Ionicons name="information-circle-outline" size={18} color={colors.textSecondary} />
            <Text style={[styles.infoBannerText, { color: colors.textSecondary }]}>
              Вы не подписаны на этот канал. Управление и список подписчиков доступны участникам.
            </Text>
          </View>
        ) : null}

        {isAdmin ? (
          <View style={styles.form}>
            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Название</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBackground, color: colors.text }]}
              placeholder="Название канала"
              placeholderTextColor={colors.textTertiary}
              value={name}
              onChangeText={(value) => {
                setName(value);
                setFormError(null);
              }}
              maxLength={80}
              editable={!saving}
            />

            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Username</Text>
            <View style={[styles.usernameInputWrap, { backgroundColor: colors.inputBackground }]}>
              <Text style={[styles.usernamePrefix, { color: colors.textTertiary }]}>@</Text>
              <TextInput
                style={[styles.usernameInput, { color: colors.text }]}
                placeholder="channel_username"
                placeholderTextColor={colors.textTertiary}
                value={username}
                onChangeText={handleUsernameChange}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={32}
                editable={!saving}
              />
            </View>
            <Text style={[styles.fieldHint, { color: colors.textTertiary }]}>
              3–32 символа: a-z, 0-9 и _. Оставьте пустым, чтобы скрыть канал из поиска.
            </Text>

            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Описание</Text>
            <TextInput
              style={[
                styles.input,
                styles.descriptionInput,
                { backgroundColor: colors.inputBackground, color: colors.text },
              ]}
              placeholder="О чём этот канал (необязательно)"
              placeholderTextColor={colors.textTertiary}
              value={description}
              onChangeText={(value) => {
                setDescription(value);
                setFormError(null);
              }}
              multiline
              maxLength={500}
              editable={!saving}
            />
            <Text style={[styles.fieldHint, { color: colors.textTertiary }]}>
              {description.length}/500
            </Text>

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
              editable={!saving}
            />

            <View
              style={[
                styles.privacyToggleRow,
                { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
              ]}
            >
              <View style={styles.privacyToggleInfo}>
                <Text style={[styles.privacyToggleTitle, { color: colors.text }]}>
                  Приватный канал
                </Text>
                <Text style={[styles.privacyToggleHint, { color: colors.textSecondary }]}>
                  Канал не показывается в публичном поиске. Вступить можно только по
                  ссылке-приглашению.
                </Text>
              </View>
              <Switch
                value={isPrivate}
                onValueChange={(value) => {
                  void handleTogglePrivate(value);
                }}
                disabled={privacySaving || saving}
                trackColor={{ false: colors.border, true: colors.primary + '80' }}
                thumbColor={isPrivate ? colors.primary : colors.surface}
              />
            </View>

            <View
              style={[
                styles.workspaceRow,
                { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
              ]}
            >
              <View style={styles.workspaceInfo}>
                <Text style={[styles.workspaceTitle, { color: colors.text }]}>
                  Workspace и оплата
                </Text>
                <Text style={[styles.workspaceHint, { color: colors.textSecondary }]}>
                  {channel.workspace_id
                    ? `Вложения учитываются в «${boundWorkspace?.name || 'привязанном workspace'}».`
                    : 'Канал не привязан. Для вложений действует общий лимит пользователя.'}
                </Text>
              </View>
              {isAdmin && canBindWorkspace && channel.workspace_id !== activeWorkspaceId ? (
                <Pressable
                  onPress={handleBindWorkspace}
                  disabled={workspaceSaving || saving || privacySaving}
                  accessibilityRole="button"
                  accessibilityLabel={`Привязать канал к workspace ${activeWorkspace?.name || ''}`}
                  accessibilityState={{ disabled: workspaceSaving || saving || privacySaving, busy: workspaceSaving }}
                  style={({ pressed }) => [
                    styles.workspaceButton,
                    {
                      borderColor: colors.primary,
                      opacity: pressed || workspaceSaving ? 0.6 : 1,
                    },
                  ]}
                >
                  {workspaceSaving ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Text style={[styles.workspaceButtonText, { color: colors.primary }]}>
                      Привязать
                    </Text>
                  )}
                </Pressable>
              ) : null}
            </View>

            <Pressable
              onPress={() => void handleCopyInviteLink()}
              disabled={!inviteLink}
              accessibilityRole="button"
              accessibilityLabel="Скопировать ссылку-приглашение"
              style={({ pressed }) => [
                styles.inviteButton,
                {
                  borderColor: colors.primary,
                  opacity: pressed || !inviteLink ? 0.55 : 1,
                },
              ]}
            >
              <Ionicons name="link-outline" size={18} color={colors.primary} />
              <Text style={[styles.inviteButtonText, { color: colors.primary }]}>
                Скопировать ссылку-приглашение
              </Text>
            </Pressable>

            {formError ? (
              <Text style={[styles.formError, { color: colors.error }]}>{formError}</Text>
            ) : null}

            <Pressable
              onPress={() => void handleSave()}
              disabled={saving || !name.trim()}
              accessibilityRole="button"
              accessibilityLabel="Сохранить изменения канала"
              style={[
                styles.saveButton,
                {
                  backgroundColor: colors.primary,
                  opacity: saving || !name.trim() ? 0.55 : 1,
                },
              ]}
            >
              {saving ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : (
                <Text style={[styles.saveButtonText, { color: colors.onPrimary }]}>
                  Сохранить изменения
                </Text>
              )}
            </Pressable>
          </View>
        ) : (
          <View style={styles.readonlyInfo}>
            {channel.description ? (
              <Text style={[styles.readonlyDescription, { color: colors.text }]}>
                {channel.description}
              </Text>
            ) : (
              <Text style={[styles.readonlyDescription, { color: colors.textSecondary }]}>
                Описание не указано.
              </Text>
            )}
          </View>
        )}
      </View>

      {isAdmin ? (
        <View
          style={[
            styles.analyticsCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.analyticsHeader}>
            <Ionicons name="stats-chart" size={16} color={colors.primary} />
            <Text style={[styles.analyticsTitle, { color: colors.text }]}>Аналитика</Text>
          </View>

          {analyticsLoading && !analytics ? (
            <View style={styles.analyticsState}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={[styles.analyticsStateText, { color: colors.textSecondary }]}>
                Считаем статистику…
              </Text>
            </View>
          ) : analyticsError ? (
            <View style={styles.analyticsState}>
              <Ionicons name="alert-circle-outline" size={16} color={colors.error} />
              <Text style={[styles.analyticsStateText, { color: colors.error }]}>
                {analyticsError}
              </Text>
              <Pressable
                onPress={() => void loadAnalytics()}
                disabled={analyticsLoading}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Повторить загрузку аналитики"
                style={({ pressed }) => [
                  styles.analyticsRetry,
                  {
                    borderColor: colors.primary,
                    opacity: pressed || analyticsLoading ? 0.6 : 1,
                  },
                ]}
              >
                {analyticsLoading ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Text style={[styles.analyticsRetryText, { color: colors.primary }]}>
                    Повторить
                  </Text>
                )}
              </Pressable>
            </View>
          ) : !analytics ? (
            <View style={styles.analyticsState}>
              <Ionicons name="bar-chart-outline" size={16} color={colors.textSecondary} />
              <Text style={[styles.analyticsStateText, { color: colors.textSecondary }]}>
                Данных пока нет.
              </Text>
            </View>
          ) : (
            <View style={styles.analyticsGrid}>
              <View style={[styles.analyticsCell, { backgroundColor: colors.surfaceSecondary }]}>
                <Text style={[styles.analyticsValue, { color: colors.text }]}>
                  {subscribers.length}
                </Text>
                <Text style={[styles.analyticsLabel, { color: colors.textSecondary }]}>
                  Подписчики
                </Text>
              </View>
              <View style={[styles.analyticsCell, { backgroundColor: colors.surfaceSecondary }]}>
                <Text style={[styles.analyticsValue, { color: colors.text }]}>
                  {analytics.totalPosts}
                </Text>
                <Text style={[styles.analyticsLabel, { color: colors.textSecondary }]}>
                  Всего постов
                </Text>
              </View>
              <View style={[styles.analyticsCell, { backgroundColor: colors.surfaceSecondary }]}>
                <Text style={[styles.analyticsValue, { color: colors.text }]}>
                  {analytics.postsLast7Days}
                </Text>
                <Text style={[styles.analyticsLabel, { color: colors.textSecondary }]}>
                  За 7 дней
                </Text>
              </View>
              <View style={[styles.analyticsCell, { backgroundColor: colors.surfaceSecondary }]}>
                <Text style={[styles.analyticsValue, { color: colors.text }]} numberOfLines={1}>
                  {formatAnalyticsDate(analytics.lastPostAt)}
                </Text>
                <Text style={[styles.analyticsLabel, { color: colors.textSecondary }]}>
                  Последний пост
                </Text>
              </View>
              <View style={[styles.analyticsCell, { backgroundColor: colors.surfaceSecondary }]}>
                <Text style={[styles.analyticsValue, { color: colors.text }]} numberOfLines={1}>
                  {formatAnalyticsDate(channel.created_at)}
                </Text>
                <Text style={[styles.analyticsLabel, { color: colors.textSecondary }]}>
                  Создан
                </Text>
              </View>
            </View>
          )}
        </View>
      ) : null}

      {isAdmin ? (
        <View
          style={[
            styles.scheduledCard,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.scheduledHeader}>
            <View style={styles.scheduledTitleRow}>
              <Ionicons name="time-outline" size={16} color={colors.primary} />
              <Text style={[styles.scheduledTitle, { color: colors.text }]}>
                Отложенные посты
              </Text>
            </View>
            <Pressable
              onPress={() => void loadScheduledPosts('refresh')}
              disabled={scheduledPostsLoading || scheduledPostsRefreshing}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Обновить отложенные посты"
              style={({ pressed }) => [
                styles.scheduledRefresh,
                {
                  opacity:
                    pressed || scheduledPostsLoading || scheduledPostsRefreshing
                      ? 0.55
                      : 1,
                },
              ]}
            >
              {scheduledPostsRefreshing ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Ionicons name="refresh" size={18} color={colors.primary} />
              )}
            </Pressable>
          </View>

          {scheduledPostsLoading && scheduledPosts.length === 0 ? (
            <View style={styles.scheduledState}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={[styles.scheduledStateText, { color: colors.textSecondary }]}>
                Загружаем отложенные посты…
              </Text>
            </View>
          ) : scheduledPostsError ? (
            <View style={styles.scheduledState}>
              <Ionicons name="alert-circle-outline" size={16} color={colors.error} />
              <Text style={[styles.scheduledStateText, { color: colors.error }]}>
                {scheduledPostsError}
              </Text>
              <Pressable
                onPress={() => void loadScheduledPosts('refresh')}
                disabled={scheduledPostsRefreshing}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Повторить загрузку отложенных постов"
                style={({ pressed }) => [
                  styles.analyticsRetry,
                  {
                    borderColor: colors.primary,
                    opacity: pressed || scheduledPostsRefreshing ? 0.6 : 1,
                  },
                ]}
              >
                {scheduledPostsRefreshing ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Text style={[styles.analyticsRetryText, { color: colors.primary }]}>
                    Повторить
                  </Text>
                )}
              </Pressable>
            </View>
          ) : scheduledPosts.length === 0 ? (
            <View style={styles.scheduledState}>
              <Ionicons name="calendar-outline" size={16} color={colors.textSecondary} />
              <Text style={[styles.scheduledStateText, { color: colors.textSecondary }]}>
                Нет запланированных постов.
              </Text>
            </View>
          ) : (
            <View style={styles.scheduledList}>
              {scheduledPosts.map((post) => {
                const canceling = cancelingScheduledId === post.id;
                return (
                  <View
                    key={post.id}
                    style={[
                      styles.scheduledItem,
                      { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                    ]}
                  >
                    <View style={styles.scheduledItemBody}>
                      <Text
                        style={[styles.scheduledItemContent, { color: colors.text }]}
                        numberOfLines={2}
                      >
                        {post.content}
                      </Text>
                      <View style={styles.scheduledItemMeta}>
                        <Ionicons
                          name="alarm-outline"
                          size={12}
                          color={colors.textSecondary}
                        />
                        <Text
                          style={[
                            styles.scheduledItemTime,
                            { color: colors.textSecondary },
                          ]}
                        >
                          {formatScheduledPublishAt(post.publish_at)}
                        </Text>
                      </View>
                    </View>
                    <Pressable
                      onPress={() => handleCancelScheduledPost(post)}
                      disabled={canceling || Boolean(cancelingScheduledId)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Отменить отложенный пост"
                      style={({ pressed }) => [
                        styles.scheduledCancel,
                        { opacity: pressed || canceling ? 0.55 : 1 },
                      ]}
                    >
                      {canceling ? (
                        <ActivityIndicator size="small" color={colors.error} />
                      ) : (
                        <Ionicons
                          name="close-circle-outline"
                          size={20}
                          color={colors.error}
                        />
                      )}
                    </Pressable>
                  </View>
                );
              })}
            </View>
          )}

          <Pressable
            onPress={openScheduledPostModal}
            disabled={scheduledPostsLoading}
            accessibilityRole="button"
            accessibilityLabel="Запланировать пост"
            style={({ pressed }) => [
              styles.scheduledCreateButton,
              {
                borderColor: colors.primary,
                opacity: pressed || scheduledPostsLoading ? 0.55 : 1,
              },
            ]}
          >
            <Ionicons name="add-circle-outline" size={18} color={colors.primary} />
            <Text style={[styles.scheduledCreateButtonText, { color: colors.primary }]}>
              Запланировать пост
            </Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
          ПОДПИСЧИКИ ({subscribers.length})
        </Text>
      </View>
    </View>
  ) : null;

  const listFooter = channel ? (
    <View style={[styles.footer, { paddingBottom: insets.bottom + Layout.spacing.lg }]}>
      {isMember && !isAdmin ? (
        <Pressable
          onPress={handleLeaveChannel}
          disabled={Boolean(actionKey)}
          accessibilityRole="button"
          accessibilityLabel="Покинуть канал"
          style={({ pressed }) => [
            styles.leaveButton,
            { borderColor: colors.error, opacity: pressed || actionKey ? 0.6 : 1 },
          ]}
        >
          {actionKey === 'leave' ? (
            <ActivityIndicator size="small" color={colors.error} />
          ) : (
            <>
              <Ionicons name="exit-outline" size={20} color={colors.error} />
              <Text style={[styles.dangerButtonText, { color: colors.error }]}>Покинуть канал</Text>
            </>
          )}
        </Pressable>
      ) : null}

      {isAdmin ? (
        <View style={{ gap: Layout.spacing.md }}>
          <View
            style={[
              styles.adminNote,
              { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
            ]}
          >
            <Ionicons name="lock-closed-outline" size={16} color={colors.textSecondary} />
            <Text style={[styles.adminNoteText, { color: colors.textSecondary }]}>
              Администратор не может покинуть канал. Удалите канал или передайте права другому
              участнику.
            </Text>
          </View>

          <Pressable
            onPress={handleDeleteChannel}
            disabled={Boolean(actionKey)}
            accessibilityRole="button"
            accessibilityLabel="Удалить канал"
            style={({ pressed }) => [
              styles.deleteButton,
              {
                backgroundColor: colors.error + '18',
                borderColor: colors.error + '55',
                opacity: pressed || actionKey ? 0.6 : 1,
              },
            ]}
          >
            {actionKey === 'delete' ? (
              <ActivityIndicator size="small" color={colors.error} />
            ) : (
              <>
                <Ionicons name="trash-outline" size={20} color={colors.error} />
                <Text style={[styles.dangerButtonText, { color: colors.error }]}>Удалить канал</Text>
              </>
            )}
          </Pressable>
        </View>
      ) : null}
    </View>
  ) : null;

  const listEmpty = (
    <View style={styles.emptyState}>
      <Ionicons
        name={isMember ? 'people-outline' : 'lock-closed-outline'}
        size={38}
        color={colors.textTertiary}
      />
      <Text style={[styles.emptyTitle, { color: colors.text }]}>
        {isMember ? 'Пока нет подписчиков' : 'Список подписчиков недоступен'}
      </Text>
      <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
        {isMember
          ? 'Подписчики появятся здесь, когда вступят в канал.'
          : 'Список видят только участники канала.'}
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
              <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
                Канал
              </Text>
              <Pressable
                onPress={() => void loadChannel('refresh')}
                disabled={refreshing || loading}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Обновить данные канала"
                style={[styles.refreshButton, { opacity: refreshing || loading ? 0.5 : 1 }]}
              >
                {refreshing ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Ionicons name="refresh" size={22} color={colors.primary} />
                )}
              </Pressable>
            </View>

            {loading && !channel ? (
              <View style={styles.stateContainer}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={[styles.stateText, { color: colors.textSecondary }]}>
                  Загружаем канал…
                </Text>
              </View>
            ) : error && !channel ? (
              <View style={styles.stateContainer}>
                <Ionicons name="cloud-offline-outline" size={38} color={colors.error} />
                <Text style={[styles.stateTitle, { color: colors.text }]}>
                  Не удалось загрузить канал
                </Text>
                <Text style={[styles.stateText, { color: colors.textSecondary }]}>{error}</Text>
                <Pressable
                  onPress={() => void loadChannel('initial')}
                  style={[styles.retryButton, { backgroundColor: colors.primary }]}
                  accessibilityRole="button"
                >
                  <Text style={{ color: colors.onPrimary, fontWeight: Layout.fontWeight.semibold }}>
                    Повторить
                  </Text>
                </Pressable>
              </View>
            ) : !channel ? (
              <View style={styles.stateContainer}>
                <Ionicons name="megaphone-outline" size={40} color={colors.textTertiary} />
                <Text style={[styles.stateTitle, { color: colors.text }]}>Канал не найден</Text>
                <Text style={[styles.stateText, { color: colors.textSecondary }]}>
                  Возможно, канал был удалён или доступ к нему ограничен.
                </Text>
              </View>
            ) : (
              <KeyboardAvoidingView
                style={{ flex: 1 }}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
              >
                <FlatList
                  data={subscribers}
                  keyExtractor={(item) => item.id}
                  renderItem={renderSubscriber}
                  ListHeaderComponent={listHeader}
                  ListFooterComponent={listFooter}
                  ListEmptyComponent={listEmpty}
                  contentContainerStyle={[
                    styles.listContent,
                    { maxWidth: contentMaxWidth, width: '100%', alignSelf: 'center' },
                  ]}
                  keyboardShouldPersistTaps="handled"
                  refreshing={refreshing}
                  onRefresh={() => void loadChannel('refresh')}
                  showsVerticalScrollIndicator={false}
                />
              </KeyboardAvoidingView>
            )}
          </View>
        </View>
      </SafeAreaView>

      <Modal
        visible={scheduledModalOpen}
        transparent
        animationType="fade"
        onRequestClose={closeScheduledPostModal}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalBackdrop}
        >
          <Pressable style={StyleSheet.absoluteFill} onPress={closeScheduledPostModal} />
          <View
            style={[
              styles.modalCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                Отложенный пост
              </Text>
              <Pressable
                onPress={closeScheduledPostModal}
                hitSlop={10}
                disabled={scheduledSaving}
                accessibilityRole="button"
                accessibilityLabel="Закрыть"
              >
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </Pressable>
            </View>

            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
              Текст поста
            </Text>
            <TextInput
              style={[
                styles.input,
                styles.scheduledTextInput,
                { backgroundColor: colors.inputBackground, color: colors.text },
              ]}
              placeholder="Что опубликовать?"
              placeholderTextColor={colors.textTertiary}
              value={scheduledContent}
              onChangeText={(value) => {
                setScheduledContent(value);
                setScheduledFormError(null);
              }}
              multiline
              maxLength={SCHEDULED_CONTENT_MAX}
              editable={!scheduledSaving}
            />
            <Text style={[styles.fieldHint, { color: colors.textTertiary }]}>
              {scheduledContent.length}/{SCHEDULED_CONTENT_MAX}
            </Text>

            <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
              Дата и время публикации
            </Text>
            <TextInput
              style={[
                styles.input,
                { backgroundColor: colors.inputBackground, color: colors.text },
              ]}
              placeholder="2026-12-31 18:30"
              placeholderTextColor={colors.textTertiary}
              value={scheduledPublishAt}
              onChangeText={(value) => {
                setScheduledPublishAt(value);
                setScheduledFormError(null);
              }}
              autoCapitalize="none"
              autoCorrect={false}
              editable={!scheduledSaving}
            />
            <Text style={[styles.fieldHint, { color: colors.textTertiary }]}>
              Локальное время: ГГГГ-ММ-ДД ЧЧ:ММ или ISO (2026-12-31T18:30:00Z).
            </Text>

            {scheduledFormError ? (
              <Text style={[styles.formError, { color: colors.error }]}>
                {scheduledFormError}
              </Text>
            ) : null}

            <View style={styles.modalActions}>
              <Pressable
                onPress={closeScheduledPostModal}
                disabled={scheduledSaving}
                accessibilityRole="button"
                accessibilityLabel="Отмена"
                style={[styles.modalButton, { backgroundColor: colors.surfaceSecondary }]}
              >
                <Text style={{ color: colors.text, fontWeight: Layout.fontWeight.semibold }}>
                  Отмена
                </Text>
              </Pressable>
              <Pressable
                onPress={() => void handleCreateScheduledPost()}
                disabled={
                  scheduledSaving ||
                  !scheduledContent.trim() ||
                  !scheduledPublishAt.trim()
                }
                accessibilityRole="button"
                accessibilityLabel="Запланировать пост"
                style={[
                  styles.modalButton,
                  {
                    backgroundColor: colors.primary,
                    opacity:
                      scheduledSaving ||
                      !scheduledContent.trim() ||
                      !scheduledPublishAt.trim()
                        ? 0.55
                        : 1,
                  },
                ]}
              >
                {scheduledSaving ? (
                  <ActivityIndicator size="small" color={colors.onPrimary} />
                ) : (
                  <Text
                    style={{
                      color: colors.onPrimary,
                      fontWeight: Layout.fontWeight.semibold,
                    }}
                  >
                    Запланировать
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
  refreshButton: {
    width: 36,
    alignItems: 'flex-end',
  },
  listContent: {
    paddingHorizontal: Layout.spacing.md,
    paddingTop: Layout.spacing.md,
  },
  card: {
    borderRadius: Layout.radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Layout.spacing.lg,
    marginBottom: Layout.spacing.lg,
  },
  channelTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.md,
  },
  channelTopInfo: {
    flex: 1,
    minWidth: 0,
  },
  channelNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  channelName: {
    flex: 1,
    fontSize: 20,
    fontWeight: Layout.fontWeight.bold,
  },
  channelUsername: {
    fontSize: 13,
    marginTop: 2,
  },
  channelMeta: {
    fontSize: 12,
    marginTop: 2,
  },
  privacyStatus: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: Layout.radius.chip,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginTop: 6,
  },
  privacyStatusText: {
    flexShrink: 1,
    fontSize: 11,
    fontWeight: Layout.fontWeight.semibold,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.md,
    padding: Layout.spacing.md,
    marginTop: Layout.spacing.md,
  },
  infoBannerText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  form: {
    marginTop: Layout.spacing.sm,
  },
  readonlyInfo: {
    marginTop: Layout.spacing.md,
  },
  readonlyDescription: {
    fontSize: 15,
    lineHeight: 21,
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
  descriptionInput: {
    minHeight: 88,
    textAlignVertical: 'top',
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
  privacyToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.md,
    padding: Layout.spacing.md,
    marginTop: Layout.spacing.lg,
  },
  privacyToggleInfo: {
    flex: 1,
    minWidth: 0,
  },
  privacyToggleTitle: {
    fontSize: 14,
    fontWeight: Layout.fontWeight.semibold,
  },
  privacyToggleHint: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  workspaceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.md,
    padding: Layout.spacing.md,
    marginTop: Layout.spacing.sm,
  },
  workspaceInfo: {
    flex: 1,
    minWidth: 0,
  },
  workspaceTitle: {
    fontSize: 14,
    fontWeight: Layout.fontWeight.semibold,
  },
  workspaceHint: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  workspaceButton: {
    minWidth: 84,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.button,
    paddingHorizontal: Layout.spacing.sm,
  },
  workspaceButtonText: {
    fontSize: 13,
    fontWeight: Layout.fontWeight.semibold,
  },
  inviteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Layout.spacing.sm,
    borderRadius: Layout.radius.button,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: Layout.spacing.md,
    marginTop: Layout.spacing.md,
  },
  inviteButtonText: {
    fontSize: 14,
    fontWeight: Layout.fontWeight.semibold,
  },
  formError: {
    fontSize: 13,
    marginTop: Layout.spacing.md,
  },
  saveButton: {
    marginTop: Layout.spacing.lg,
    borderRadius: Layout.radius.button,
    paddingVertical: Layout.spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonText: {
    fontSize: 15,
    fontWeight: Layout.fontWeight.semibold,
  },
  analyticsCard: {
    borderRadius: Layout.radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Layout.spacing.lg,
    marginBottom: Layout.spacing.lg,
  },
  analyticsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: Layout.spacing.md,
  },
  analyticsTitle: {
    fontSize: 15,
    fontWeight: Layout.fontWeight.semibold,
  },
  analyticsState: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Layout.spacing.sm,
  },
  analyticsStateText: {
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  analyticsRetry: {
    paddingHorizontal: Layout.spacing.sm,
    paddingVertical: 2,
    borderRadius: Layout.radius.chip,
    borderWidth: StyleSheet.hairlineWidth,
  },
  analyticsRetryText: {
    fontSize: 12,
    fontWeight: Layout.fontWeight.semibold,
  },
  analyticsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Layout.spacing.sm,
  },
  analyticsCell: {
    flexGrow: 1,
    flexBasis: '30%',
    borderRadius: Layout.radius.md,
    paddingVertical: Layout.spacing.sm,
    paddingHorizontal: Layout.spacing.sm,
  },
  analyticsValue: {
    fontSize: 16,
    fontWeight: Layout.fontWeight.bold,
  },
  analyticsLabel: {
    fontSize: 11,
    marginTop: 2,
  },
  scheduledCard: {
    borderRadius: Layout.radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Layout.spacing.lg,
    marginBottom: Layout.spacing.lg,
  },
  scheduledHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Layout.spacing.md,
  },
  scheduledTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  scheduledTitle: {
    fontSize: 15,
    fontWeight: Layout.fontWeight.semibold,
  },
  scheduledRefresh: {
    padding: 2,
  },
  scheduledState: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Layout.spacing.sm,
  },
  scheduledStateText: {
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  scheduledList: {
    gap: Layout.spacing.sm,
  },
  scheduledItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.md,
    padding: Layout.spacing.md,
  },
  scheduledItemBody: {
    flex: 1,
    minWidth: 0,
  },
  scheduledItemContent: {
    fontSize: 14,
    lineHeight: 19,
  },
  scheduledItemMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  scheduledItemTime: {
    fontSize: 11,
  },
  scheduledCancel: {
    padding: Layout.spacing.xs,
  },
  scheduledCreateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Layout.spacing.sm,
    borderRadius: Layout.radius.button,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: Layout.spacing.md,
    marginTop: Layout.spacing.md,
  },
  scheduledCreateButtonText: {
    fontSize: 14,
    fontWeight: Layout.fontWeight.semibold,
  },
  scheduledTextInput: {
    minHeight: 96,
    textAlignVertical: 'top',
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
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Layout.spacing.sm,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: Layout.fontWeight.semibold,
  },
  subscriberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.md,
    paddingVertical: Layout.spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  subscriberInfo: {
    flex: 1,
    minWidth: 0,
  },
  subscriberName: {
    fontSize: 15,
    fontWeight: Layout.fontWeight.semibold,
  },
  subscriberUsername: {
    fontSize: 12,
    marginTop: 1,
  },
  roleBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Layout.radius.chip,
    marginTop: 4,
  },
  roleBadgeText: {
    fontSize: 11,
    fontWeight: Layout.fontWeight.semibold,
  },
  removeButton: {
    padding: Layout.spacing.xs,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Layout.spacing.xl,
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
  footer: {
    marginTop: Layout.spacing.lg,
    gap: Layout.spacing.md,
  },
  leaveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Layout.spacing.sm,
    padding: Layout.spacing.md,
    borderRadius: Layout.radius.chip,
    borderWidth: StyleSheet.hairlineWidth,
  },
  adminNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Layout.spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.md,
    padding: Layout.spacing.md,
  },
  adminNoteText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Layout.spacing.sm,
    padding: Layout.spacing.md,
    borderRadius: Layout.radius.chip,
    borderWidth: StyleSheet.hairlineWidth,
  },
  dangerButtonText: {
    fontSize: 15,
    fontWeight: Layout.fontWeight.semibold,
  },
  errorBanner: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.md,
    padding: Layout.spacing.md,
    marginBottom: Layout.spacing.sm,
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
});
