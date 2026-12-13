import React from 'react';
import { StyleProp, StyleSheet, View, ViewProps, ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { useAppTheme } from '@/hooks/useAppTheme';

interface GlassSurfaceProps extends ViewProps {
  children: React.ReactNode;
  intensity?: number;
  style?: StyleProp<ViewStyle>;
}

/** A reusable translucent surface that stays readable on both themes. */
export function GlassSurface({ children, intensity = 34, style, ...props }: GlassSurfaceProps) {
  const { isDark } = useAppTheme();

  // Радиус берём из style вызывающего экрана, иначе — компактный по умолчанию.
  // Раньше tint всегда рисовался с 24, и панели выглядели «толще», чем в компактном стиле.
  const flatStyle = StyleSheet.flatten(style);
  const radius = typeof flatStyle?.borderRadius === 'number' ? flatStyle.borderRadius : 14;

  return (
    <View {...props} style={[styles.container, { borderRadius: radius }, style]}>
      <BlurView
        intensity={intensity}
        tint={isDark ? 'dark' : 'light'}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          styles.tint,
          { borderRadius: radius, backgroundColor: isDark ? 'rgba(20, 20, 38, 0.62)' : 'rgba(255, 255, 255, 0.62)' },
        ]}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
  },
  tint: {},
});
