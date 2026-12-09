import React from 'react';
import {
  Pressable,
  Text,
  View,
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
  disabled?: boolean;
  badge?: string;
}

export function SocialButton({ provider, onPress, loading = false, disabled = false, badge }: SocialButtonProps) {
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
  const isInteractive = !loading && !disabled;

  return (
    <Pressable
      onPress={isInteractive ? onPress : undefined}
      disabled={!isInteractive}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
        pressed && isInteractive && styles.pressed,
        loading && { opacity: 0.7 },
        disabled && { opacity: 0.5 },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={iconColor} style={styles.icon} />
      ) : (
        <Ionicons name={icon} size={22} color={disabled ? colors.textTertiary : iconColor} style={styles.icon} />
      )}
      <Text style={[styles.text, { color: disabled ? colors.textTertiary : colors.text }]}>
        {loading ? 'Загрузка...' : title}
      </Text>
      {badge ? (
        <View style={[styles.badge, { backgroundColor: colors.primary }]}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      ) : null}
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
  badge: {
    position: 'absolute',
    top: -8,
    right: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
});
