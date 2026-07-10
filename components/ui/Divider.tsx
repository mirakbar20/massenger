// ============================================================
// Divider — Horizontal line separator
// ============================================================

import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useAppTheme } from '@/hooks/useAppTheme';

interface DividerProps {
  marginLeft?: number;
}

export function Divider({ marginLeft = 0 }: DividerProps) {
  const { colors } = useAppTheme();

  return (
    <View
      style={[
        styles.divider,
        { backgroundColor: colors.divider, marginLeft },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  divider: {
    height: StyleSheet.hairlineWidth,
  },
});
