// ============================================================
// Badge — Unread count badge
// ============================================================

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Colors } from '@/constants/Colors';
import { Layout } from '@/constants/Layout';

interface BadgeProps {
  count: number;
  size?: 'sm' | 'md';
  /** Цвет фона. По умолчанию — красный; для замьюченных чатов передаётся серый. */
  color?: string;
}

export function Badge({ count, size = 'md', color }: BadgeProps) {
  if (count <= 0) return null;

  const displayText = count > 99 ? '99+' : String(count);
  const isSm = size === 'sm';
  // Пилюля непрочитанных Telegram (tweb _badge.scss): высота 22px,
  // горизонтальный паддинг 7, радиус 11, шрифт 14 bold.
  const minSize = 22;
  const fontSize = isSm ? 14 : Layout.fontSize.sm;
  const paddingH = displayText.length > 1 ? (isSm ? 7 : 6) : 0;

  return (
    <View
      style={[
        styles.badge,
        {
          minWidth: minSize,
          height: minSize,
          borderRadius: minSize / 2,
          paddingHorizontal: paddingH,
          backgroundColor: color ?? Colors.palette.error,
        },
      ]}
    >
      <Text style={[styles.text, { fontSize }]}>{displayText}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    color: '#FFFFFF',
    fontWeight: '700',
    textAlign: 'center',
  },
});
