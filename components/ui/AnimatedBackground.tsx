import React, { useEffect } from 'react';
import { StyleSheet, ViewStyle } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
  interpolateColor,
} from 'react-native-reanimated';
import type { ChatSentiment } from '@/utils/sentiment';
import { useAppTheme } from '@/hooks/useAppTheme';

interface AnimatedBackgroundProps {
  sentiment: ChatSentiment;
  children: React.ReactNode;
  style?: ViewStyle;
}

const SENTIMENT_COLORS = {
  neutral: { light: '#F5F5F5', dark: '#000000' },
  chill: { light: '#E0F2F1', dark: '#004D40' },      // Сине-зеленый
  urgent: { light: '#FFEBEE', dark: '#B71C1C' },     // Красно-оранжевый (теплый)
  romantic: { light: '#F3E5F5', dark: '#4A148C' },   // Розово-фиолетовый
  energetic: { light: '#FFF8E1', dark: '#FF6F00' },  // Яркий желто-оранжевый
};

const SENTIMENT_INDEXES = {
  neutral: 0,
  chill: 1,
  urgent: 2,
  romantic: 3,
  energetic: 4,
};

export function AnimatedBackground({ sentiment, children, style }: AnimatedBackgroundProps) {
  const { isDark } = useAppTheme();
  
  // Мы анимируем индекс цвета от 0 до 4
  const colorIndex = useSharedValue(SENTIMENT_INDEXES[sentiment] || 0);

  useEffect(() => {
    // Плавный переход за 3 секунды
    colorIndex.value = withTiming(SENTIMENT_INDEXES[sentiment] || 0, {
      duration: 3000,
      easing: Easing.inOut(Easing.ease),
    });
  }, [sentiment]);

  const animatedStyle = useAnimatedStyle(() => {
    const themeKey = isDark ? 'dark' : 'light';
    
    const bgColor = interpolateColor(
      colorIndex.value,
      [0, 1, 2, 3, 4],
      [
        SENTIMENT_COLORS.neutral[themeKey],
        SENTIMENT_COLORS.chill[themeKey],
        SENTIMENT_COLORS.urgent[themeKey],
        SENTIMENT_COLORS.romantic[themeKey],
        SENTIMENT_COLORS.energetic[themeKey],
      ]
    );

    return {
      backgroundColor: bgColor,
    };
  });

  return (
    <Animated.View style={[styles.container, animatedStyle, style]}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
