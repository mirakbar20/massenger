import React from 'react';
import {
  Pressable,
  Text,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';

type SocialProvider = 'google' | 'apple';

interface SocialButtonProps {
  provider: SocialProvider;
  onPress?: () => void;
  loading?: boolean;
}

export function SocialButton({ provider, onPress, loading = false }: SocialButtonProps) {
  const { colors, isDark } = useAppTheme();

  const config = {
    google: {
      title: 'Войти через Google',
      icon: 'logo-google' as const,
      iconColor: '#4285F4',
    },
    apple: {
      title: 'Войти через Apple',
      icon: 'logo-apple' as const,
      iconColor: isDark ? '#FFFFFF' : '#000000',
    },
  };

  const { title, icon, iconColor } = config[provider];

  return (
    <Pressable
      onPress={loading ? undefined : onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
        pressed && !loading && styles.pressed,
        loading && { opacity: 0.7 },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={iconColor} style={styles.icon} />
      ) : (
        <Ionicons name={icon} size={22} color={iconColor} style={styles.icon} />
      )}
      <Text style={[styles.text, { color: colors.text }]}>{loading ? 'Загрузка...' : title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 52,
    borderRadius: Layout.radius.button,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Layout.spacing['2xl'],
    width: '100%',
  },
  pressed: {
    opacity: 0.8,
    transform: [{ scale: 0.985 }],
  },
  icon: {
    marginRight: Layout.spacing.sm,
  },
  text: {
    fontSize: Layout.fontSize.md,
    fontWeight: '600',
  },
});
