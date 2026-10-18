import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useAuthStore } from '@/store/useAuthStore';
import { useChatStore } from '@/store/useChatStore';
import { supabase } from '@/lib/supabase';

export default function JoinGroupScreen() {
  const { colors } = useAppTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const user = useAuthStore((state) => state.user);
  const fetchChats = useChatStore((state) => state.fetchChats);
  const [status, setStatus] = useState<'loading' | 'auth' | 'error'>('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!id) {
      setStatus('error');
      setError('Некорректная ссылка приглашения.');
      return;
    }
    if (!user) {
      setStatus('auth');
      return;
    }

    let cancelled = false;
    const join = async () => {
      setStatus('loading');
      const { error: joinError } = await supabase.rpc('join_chat_by_invite', { p_chat_id: id });
      if (cancelled) return;
      if (joinError) {
        setStatus('error');
        setError(joinError.message || 'Не удалось присоединиться к группе.');
        return;
      }
      await fetchChats();
      if (!cancelled) router.replace(`/chat/${id}`);
    };
    join().catch((joinError: any) => {
      if (!cancelled) {
        setStatus('error');
        setError(joinError?.message || 'Не удалось присоединиться к группе.');
      }
    });
    return () => { cancelled = true; };
  }, [id, user?.id, fetchChats]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={[styles.iconCircle, { backgroundColor: colors.primary + '18' }]}>
          <Ionicons name={status === 'error' ? 'warning-outline' : 'people-outline'} size={34} color={status === 'error' ? '#EF4444' : colors.primary} />
        </View>
        {status === 'loading' && (
          <>
            <Text style={[styles.title, { color: colors.text }]}>Вступаем в группу…</Text>
            <ActivityIndicator color={colors.primary} style={styles.loader} />
          </>
        )}
        {status === 'auth' && (
          <>
            <Text style={[styles.title, { color: colors.text }]}>Войдите, чтобы вступить</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>После входа снова откройте ссылку приглашения.</Text>
            <Pressable style={[styles.button, { backgroundColor: colors.primary }]} onPress={() => router.replace('/(auth)/login')}>
              <Text style={styles.buttonText}>Войти</Text>
            </Pressable>
          </>
        )}
        {status === 'error' && (
          <>
            <Text style={[styles.title, { color: colors.text }]}>Не удалось вступить</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{error}</Text>
            <Pressable style={[styles.button, { backgroundColor: colors.primary }]} onPress={() => router.replace('/(tabs)/chats')}>
              <Text style={styles.buttonText}>Вернуться к чатам</Text>
            </Pressable>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 420, alignItems: 'center', borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, padding: 24 },
  iconCircle: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  title: { fontSize: 20, fontWeight: '700', textAlign: 'center' },
  subtitle: { fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 10 },
  loader: { marginTop: 20 },
  button: { marginTop: 22, minWidth: 160, borderRadius: 12, paddingHorizontal: 20, paddingVertical: 12, alignItems: 'center' },
  buttonText: { color: '#FFF', fontSize: 15, fontWeight: '700' },
});
