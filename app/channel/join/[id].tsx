import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { useChatStore } from '@/store/useChatStore';

type JoinState =
  | 'checking'
  | 'joining'
  | 'joined'
  | 'already'
  | 'invalid'
  | 'not-channel'
  | 'auth'
  | 'error';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function describeJoinError(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : error && typeof error === 'object' && 'message' in error
        ? String((error as { message?: unknown }).message || '')
        : '';
  return message || 'Не удалось вступить в канал. Повторите попытку позже.';
}

export default function JoinChannelScreen() {
  const { colors } = useAppTheme();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = typeof params.id === 'string' ? params.id : null;
  const user = useAuthStore((state) => state.user);
  const isInitialized = useAuthStore((state) => state.isInitialized);
  const userId = user?.id;
  const fetchChats = useChatStore((state) => state.fetchChats);

  const [state, setState] = useState<JoinState>('checking');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!isInitialized) return;
    if (!id || !UUID_PATTERN.test(id)) {
      setState('invalid');
      return;
    }
    if (!userId) {
      setState('auth');
      return;
    }

    let cancelled = false;
    let redirectTimer: ReturnType<typeof setTimeout> | null = null;

    const run = async () => {
      setState('checking');
      setError('');

      try {
        const { data: chatRow, error: chatError } = await supabase
          .from('chats')
          .select('id, type')
          .eq('id', id)
          .maybeSingle();
        if (cancelled) return;
        if (chatError) throw chatError;

        // A visible row of another type is a valid chat, just not a channel.
        if (chatRow && chatRow.type !== 'channel') {
          setState('not-channel');
          return;
        }

        const { data: membership, error: membershipError } = await supabase
          .from('chat_participants')
          .select('chat_id')
          .eq('chat_id', id)
          .eq('user_id', userId)
          .maybeSingle();
        if (cancelled) return;
        if (membershipError) throw membershipError;

        if (membership) {
          setState('already');
          return;
        }

        setState('joining');
        const { error: joinError } = await supabase.rpc('join_channel', {
          p_chat_id: id,
        });
        if (cancelled) return;
        if (joinError) {
          const message = joinError.message || '';
          if (/not a channel/i.test(message)) {
            setState('not-channel');
          } else if (
            /channel not found|invalid input syntax|not joinable/i.test(message)
          ) {
            setState('invalid');
          } else {
            setError(describeJoinError(joinError));
            setState('error');
          }
          return;
        }

        await fetchChats();
        if (cancelled) return;

        setState('joined');
        redirectTimer = setTimeout(() => {
          router.replace(`/chat/${id}` as any);
        }, 700);
      } catch (joinError) {
        if (cancelled) return;
        setError(describeJoinError(joinError));
        setState('error');
      }
    };

    void run();

    return () => {
      cancelled = true;
      if (redirectTimer) clearTimeout(redirectTimer);
    };
  }, [attempt, fetchChats, id, isInitialized, userId]);

  const openChat = () => {
    if (!id) return;
    router.replace(`/chat/${id}` as any);
  };

  const goToChannels = () => {
    router.replace('/channels' as any);
  };

  const isLoading = state === 'checking' || state === 'joining';
  const isError = state === 'invalid' || state === 'not-channel' || state === 'error';

  const iconName = state === 'joined' || state === 'already'
    ? 'checkmark-circle'
    : isError
      ? 'alert-circle'
      : state === 'auth'
        ? 'log-in-outline'
        : 'megaphone';

  const iconColor = state === 'joined' || state === 'already'
    ? colors.success
    : state === 'auth'
      ? colors.primary
      : isError
        ? colors.error
        : colors.primary;

  const title =
    state === 'joined'
      ? 'Готово'
      : state === 'already'
        ? 'Вы уже участник'
        : state === 'invalid'
          ? 'Ссылка недействительна'
          : state === 'not-channel'
            ? 'Это не канал'
            : state === 'auth'
              ? 'Войдите, чтобы вступить'
              : state === 'error'
                ? 'Не удалось вступить'
                : state === 'joining'
                  ? 'Вступаем в канал…'
                  : 'Проверяем ссылку…';

  const subtitle =
    state === 'joined'
      ? 'Вы вступили в канал. Открываем его…'
      : state === 'already'
        ? 'Вы уже подписаны на этот канал.'
        : state === 'invalid'
          ? 'Канал не найден или ссылка повреждена.'
          : state === 'not-channel'
            ? 'Ссылка ведёт на другой тип чата. Вступить можно только в канал.'
            : state === 'auth'
              ? 'Войдите в аккаунт и снова откройте ссылку-приглашение.'
              : state === 'error'
                ? error
                : state === 'joining'
                  ? 'Добавляем вас в подписчики канала.'
                  : 'Проверяем приглашение…';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View
          style={[
            styles.iconCircle,
            {
              backgroundColor:
                state === 'joined' || state === 'already'
                  ? colors.success + '18'
                  : isError
                    ? colors.error + '18'
                    : colors.primary + '18',
            },
          ]}
        >
          {isLoading ? (
            <ActivityIndicator size="large" color={colors.primary} />
          ) : (
            <Ionicons name={iconName} size={36} color={iconColor} />
          )}
        </View>

        <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{subtitle}</Text>

        {state === 'already' ? (
          <Pressable
            onPress={openChat}
            accessibilityRole="button"
            accessibilityLabel="Открыть канал"
            style={[styles.button, { backgroundColor: colors.primary }]}
          >
            <Text style={[styles.buttonText, { color: colors.onPrimary }]}>Открыть канал</Text>
          </Pressable>
        ) : null}

        {state === 'auth' ? (
          <Pressable
            onPress={() => router.replace('/(auth)/login')}
            accessibilityRole="button"
            accessibilityLabel="Войти"
            style={[styles.button, { backgroundColor: colors.primary }]}
          >
            <Text style={[styles.buttonText, { color: colors.onPrimary }]}>Войти</Text>
          </Pressable>
        ) : null}

        {state === 'error' ? (
          <Pressable
            onPress={() => setAttempt((value) => value + 1)}
            accessibilityRole="button"
            accessibilityLabel="Повторить попытку"
            style={[styles.button, { backgroundColor: colors.primary }]}
          >
            <Text style={[styles.buttonText, { color: colors.onPrimary }]}>Повторить</Text>
          </Pressable>
        ) : null}

        {state === 'invalid' || state === 'not-channel' ? (
          <Pressable
            onPress={goToChannels}
            accessibilityRole="button"
            accessibilityLabel="Перейти к каналам"
            style={[styles.button, { backgroundColor: colors.primary }]}
          >
            <Text style={[styles.buttonText, { color: colors.onPrimary }]}>К каналам</Text>
          </Pressable>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Layout.spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.xl,
    padding: Layout.spacing.xl,
  },
  iconCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Layout.spacing.md,
  },
  title: {
    fontSize: 20,
    fontWeight: Layout.fontWeight.bold,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: Layout.spacing.sm,
  },
  button: {
    marginTop: Layout.spacing.lg,
    minWidth: 170,
    borderRadius: Layout.radius.button,
    paddingHorizontal: Layout.spacing.lg,
    paddingVertical: Layout.spacing.md,
    alignItems: 'center',
  },
  buttonText: {
    fontSize: 15,
    fontWeight: Layout.fontWeight.semibold,
  },
});
