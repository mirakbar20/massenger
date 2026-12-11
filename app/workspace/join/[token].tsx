import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { supabase } from '@/lib/supabase';
import { savePendingWorkspaceInvite } from '@/lib/workspaceInvite';

type State = 'joining' | 'joined' | 'error';

export default function JoinWorkspaceScreen() {
  const { colors } = useAppTheme();
  const params = useLocalSearchParams<{ token?: string }>();
  const [state, setState] = useState<State>('joining');
  const [message, setMessage] = useState('Принимаем приглашение…');

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const token = typeof params.token === 'string' ? params.token : '';
      if (!token) {
        setState('error');
        setMessage('В ссылке нет токена приглашения.');
        return;
      }
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        await savePendingWorkspaceInvite(token);
        router.replace('/(auth)/login');
        return;
      }
      const { error } = await supabase.rpc('join_workspace_by_invite', { p_token: token });
      if (cancelled) return;
      if (error) {
        setState('error');
        setMessage(error.message || 'Приглашение недействительно или истекло.');
        return;
      }
      setState('joined');
      setMessage('Вы присоединились к рабочему пространству.');
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [params.token]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.card}>
        {state === 'joining' ? (
          <ActivityIndicator size="large" color={colors.primary} />
        ) : (
          <Ionicons
            name={state === 'joined' ? 'checkmark-circle' : 'alert-circle'}
            size={46}
            color={state === 'joined' ? colors.success : '#EF4444'}
          />
        )}
        <Text style={[styles.title, { color: colors.text }]}>
          {state === 'joined' ? 'Готово' : state === 'error' ? 'Не удалось' : 'Приглашение'}
        </Text>
        <Text style={[styles.message, { color: colors.textSecondary }]}>{message}</Text>

        {state !== 'joining' && (
          <Pressable
            style={[styles.button, { backgroundColor: colors.primary }]}
            onPress={() => router.replace(state === 'joined' ? '/projects' : '/(tabs)/chats')}
          >
            <Text style={styles.buttonText}>
              {state === 'joined' ? 'Открыть проекты' : 'Перейти в чаты'}
            </Text>
          </Pressable>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Layout.spacing.lg },
  card: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    gap: 12,
    padding: Layout.spacing.xl,
    borderRadius: Layout.radius.xl,
  },
  title: { fontSize: 20, fontWeight: Layout.fontWeight.bold },
  message: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
  button: {
    marginTop: 8,
    borderRadius: Layout.radius.md,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  buttonText: { color: '#fff', fontSize: 14, fontWeight: Layout.fontWeight.bold },
});
