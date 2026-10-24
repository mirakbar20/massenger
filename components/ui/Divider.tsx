// ============================================================
// Divider — Horizontal line separator
// ============================================================

import React from 'react';
import { View, StyleSheet, type ViewStyle, type StyleProp } from 'react-native';
import { useAppTheme } from '@/hooks/useAppTheme';

interface DividerProps {
  marginLeft?: number;
  marginRight?: number;
}

export function Divider({ marginLeft = 0, marginRight = 0 }: DividerProps) {
  const { colors } = useAppTheme();

  return (
    <View
      style={[
        styles.divider,
        { backgroundColor: colors.divider, marginLeft, marginRight },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  divider: {
    height: StyleSheet.hairlineWidth,
  },
});
