// ============================================================
// IconButton — Pressable icon with ripple/opacity feedback
// ============================================================

import React from 'react';
import {
  Pressable,
  StyleSheet,
  type ViewStyle,
  type StyleProp,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';

interface IconButtonProps {
  name: keyof typeof Ionicons.glyphMap;
  size?: number;
  color?: string;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  hitSlop?: number;
}

export function IconButton({
  name,
  size = 24,
  color,
  onPress,
  style,
  hitSlop = 8,
}: IconButtonProps) {
  const { colors } = useAppTheme();
  const iconColor = color ?? colors.icon;

  return (
    <Pressable
      onPress={onPress}
      hitSlop={hitSlop}
      style={({ pressed }) => [
        styles.button,
        { opacity: pressed ? 0.6 : 1 },
        style,
      ]}
    >
      <Ionicons name={name} size={size} color={iconColor} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    padding: Layout.spacing.xs,
    borderRadius: Layout.radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
