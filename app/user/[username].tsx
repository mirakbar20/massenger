import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { randomUUID } from 'expo-crypto';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useAuthStore } from '@/store/useAuthStore';
import { supabase } from '@/lib/supabase';

export default function UserDeepLinkScreen() {
  const { colors } = useAppTheme();
  const { username } = useLocalSearchParams<{ username?: string }>();
  const user = useAuthStore((state) => state.user);
  const isInitialized = useAuthStore((state) => state.isInitialized);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isInitialized) return;
    if (!username) {
      setError('В ссылке не указан пользователь.');
      return;
    }
    if (!user) {
      setError('Войдите в аккаунт, чтобы открыть диалог.');
      return;
    }

    let cancelled = false;
    const openChat = async () => {
      try {
        // Expo Router already decodes dynamic params. Decoding again breaks
        // usernames that legitimately contain percent-encoded characters and
        // throws on malformed sequences such as %E0%A4%A.
        const cleanUsername = String(username).replace(/^@/, '').trim();
        if (!cleanUsername) {
          setError('В ссылке не указан пользователь.');
          return;
        }

        const { data: profile, error: profileError } = await supabase
          .from('profiles')
          .select('id, username')
          .eq('username', cleanUsername)
          .maybeSingle();

        if (cancelled) return;
        if (profileError || !profile) {
          setError('Пользователь не найден.');
          return;
        }

        if (profile.id === user.id) {
          router.replace('/(tabs)/profile');
          return;
        }

        const { data: chatId, error: chatError } = await supabase.rpc('create_dm_chat', {
          p_chat_id: randomUUID(),
          p_recipient_id: profile.id,
        });

        if (cancelled) return;
        if (chatError || !chatId) {
          setError('Не удалось открыть диалог. Попробуйте позже.');
          return;
        }

        router.replace(`/chat/${chatId}`);
      } catch (error) {
        if (!cancelled) {
          setError('Не удалось открыть диалог по этой ссылке.');
          if (__DEV__) console.warn('[DeepLink] open chat failed:', error);
        }
      }
    };

    void openChat();
    return () => {
      cancelled = true;
    };
  }, [username, user?.id, isInitialized]);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {error ? (
        <>
          <Ionicons name="person-circle-outline" size={56} color={colors.textSecondary} />
          <Text style={[styles.errorTitle, { color: colors.text }]}>{error}</Text>
          <Pressable
            style={[styles.button, { backgroundColor: colors.primary }]}
            onPress={() => router.replace('/(tabs)/chats')}
          >
            <Text style={styles.buttonText}>Перейти к чатам</Text>
          </Pressable>
        </>
      ) : (
        <>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
            Открываем диалог…
          </Text>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 16,
  },
  loadingText: {
    fontSize: 15,
  },
  errorTitle: {
    fontSize: 17,
    fontWeight: '600',
    textAlign: 'center',
  },
  button: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
});
