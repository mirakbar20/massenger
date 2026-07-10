// ============================================================
// SocialButton — Google / Apple sign-in buttons
// ============================================================

import React from 'react';
import {
  Pressable,
  Text,
  StyleSheet,
  View,
  Image,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';

type SocialProvider = 'google' | 'apple';

interface SocialButtonProps {
  provider: SocialProvider;
  onPress?: () => void;
}

export function SocialButton({ provider, onPress }: SocialButtonProps) {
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
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
        pressed && styles.pressed,
      ]}
    >
      <Ionicons name={icon} size={22} color={iconColor} style={styles.icon} />
      <Text style={[styles.text, { color: colors.text }]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 52,
    borderRadius: Layout.radius.lg,
    borderWidth: 1,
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
