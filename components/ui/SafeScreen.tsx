// ============================================================
// SafeScreen — themed, inset-aware screen container
// ============================================================
//
// Replaces React Native's deprecated `SafeAreaView` (which only insets the top
// on iOS and mishandles Android notches / gesture bars). Uses real per-edge
// insets from react-native-safe-area-context, fills the themed background, and
// optionally caps + centers content on tablets so screens don't stretch
// edge-to-edge on large displays.

import React from 'react';
import { View, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { Edge, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useResponsive } from '@/hooks/useResponsive';

interface SafeScreenProps {
  children: React.ReactNode;
  /** Which sides receive inset padding. Default: top + bottom. */
  edges?: Edge[];
  style?: StyleProp<ViewStyle>;
  /** Override the themed background (e.g. for full-bleed call screens). */
  backgroundColor?: string;
  /** Cap width and center the content on tablets (forms, auth, settings). */
  centered?: boolean;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center' },
  inner: { flex: 1, width: '100%' },
});

export function SafeScreen({
  children,
  edges = ['top', 'bottom'],
  style,
  backgroundColor,
  centered = false,
}: SafeScreenProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const { contentMaxWidth, isTablet } = useResponsive();

  const pad: ViewStyle = {
    paddingTop: edges.includes('top') ? insets.top : 0,
    paddingBottom: edges.includes('bottom') ? insets.bottom : 0,
    paddingLeft: edges.includes('left') ? insets.left : 0,
    paddingRight: edges.includes('right') ? insets.right : 0,
  };

  const bg = backgroundColor ?? colors.background;

  if (centered && isTablet) {
    return (
      <View style={[styles.flex, { backgroundColor: bg }, pad]}>
        <View style={styles.center}>
          <View style={[styles.inner, { maxWidth: contentMaxWidth }, style]}>{children}</View>
        </View>
      </View>
    );
  }

  return <View style={[styles.flex, { backgroundColor: bg }, pad, style]}>{children}</View>;
}

export default SafeScreen;
