import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { AppButton, AppTextInput } from '@/components/ui';
import { platformAlert } from '@/lib/platformAlert';
import { supabase } from '@/lib/supabase';

export default function ResetPasswordScreen() {
  const { colors } = useAppTheme();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [loading, setLoading] = useState(false);

  const handleReset = async () => {
    if (password.length < 6) {
      platformAlert('Новый пароль', 'Пароль должен содержать минимум 6 символов.');
      return;
    }
    if (password !== confirmation) {
      platformAlert('Новый пароль', 'Пароли не совпадают.');
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      platformAlert('Пароль изменён', 'Теперь можно войти с новым паролем.');
      router.replace('/(tabs)/chats');
    } catch (err: any) {
      if (__DEV__) console.error('[Password reset] Error:', err);
      platformAlert('Ошибка', err?.message || 'Ссылка недействительна или устарела. Запросите новую.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => router.replace('/(auth)/login')} hitSlop={12} style={styles.backButton}>
            <Ionicons name="chevron-back" size={28} color={colors.text} />
          </Pressable>

          <View style={styles.header}>
            <View style={[styles.iconCircle, { backgroundColor: colors.primary + '20' }]}>
              <Ionicons name="key-outline" size={30} color={colors.primary} />
            </View>
            <Text style={[styles.title, { color: colors.text }]}>Новый пароль</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>Придумайте новый пароль для аккаунта.</Text>
          </View>

          <View style={styles.form}>
            <AppTextInput
              label="Новый пароль"
              icon="lock-closed-outline"
              placeholder="Минимум 6 символов"
              value={password}
              onChangeText={setPassword}
              isPassword
              autoCapitalize="none"
              autoComplete="new-password"
            />
            <AppTextInput
              label="Повторите пароль"
              icon="lock-closed-outline"
              placeholder="Введите пароль ещё раз"
              value={confirmation}
              onChangeText={setConfirmation}
              isPassword
              autoCapitalize="none"
              autoComplete="new-password"
            />
            <AppButton title="Сохранить пароль" onPress={handleReset} loading={loading} disabled={!password || !confirmation} icon="checkmark-circle-outline" />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: Layout.spacing['2xl'],
    paddingTop: Layout.spacing.lg,
    paddingBottom: Layout.spacing['3xl'],
    maxWidth: 460,
    alignSelf: 'center',
    width: '100%',
  },
  backButton: { width: 40, height: 40, justifyContent: 'center', marginBottom: Layout.spacing['2xl'] },
  header: { alignItems: 'center', marginBottom: Layout.spacing['3xl'] },
  iconCircle: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: Layout.spacing.lg },
  title: { fontSize: Layout.fontSize['2xl'], fontWeight: Layout.fontWeight.bold },
  subtitle: { textAlign: 'center', fontSize: Layout.fontSize.md, marginTop: Layout.spacing.sm, lineHeight: 22 },
  form: { gap: Layout.spacing.md },
});
