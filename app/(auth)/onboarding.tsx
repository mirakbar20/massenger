// ============================================================
// Onboarding — Premium welcome screen with animated slides
// ============================================================

import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  useWindowDimensions,
  FlatList,
  Animated,
  Platform,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
  type ListRenderItemInfo,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Colors } from '@/constants/Colors';
import { SafeScreen, AppButton } from '@/components/ui';
import { useAuthStore } from '@/store/useAuthStore';

interface OnboardingSlide {
  id: string;
  icon: keyof typeof Ionicons.glyphMap;
  iconBg: string;
  title: string;
  subtitle: string;
}

const slides: OnboardingSlide[] = [
  {
    id: '1',
    icon: 'chatbubbles',
    iconBg: Colors.palette.primary,
    title: 'Общайся свободно',
    subtitle:
      'Мгновенные сообщения, фото и файлы — всё в одном месте. Без ограничений и задержек.',
  },
  {
    id: '2',
    icon: 'videocam',
    iconBg: Colors.palette.accent,
    title: 'Видеозвонки в HD',
    subtitle:
      'Кристально чистые видеозвонки с друзьями, коллегами и близкими. Где бы ты ни был.',
  },
  {
    id: '3',
    icon: 'shield-checkmark',
    iconBg: Colors.palette.success,
    title: 'Полная безопасность',
    subtitle:
      'Сквозное шифрование и приватность. Твои данные под надёжной защитой.',
  },
];

export default function OnboardingScreen() {
  const { colors, isDark } = useAppTheme();
  // Reactive width so the paging carousel stays aligned on rotation / tablets /
  // split-screen (Dimensions.get snapshots once and never updates).
  const { width: SCREEN_WIDTH } = useWindowDimensions();
  const [activeIndex, setActiveIndex] = useState(0);
  const flatListRef = useRef<FlatList<OnboardingSlide>>(null);
  const scrollX = useRef(new Animated.Value(0)).current;

  const handleScroll = Animated.event(
    [{ nativeEvent: { contentOffset: { x: scrollX } } }],
    { useNativeDriver: false }
  );

  const handleMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const index = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
    setActiveIndex(index);
  };

  const handleNext = () => {
    if (activeIndex < slides.length - 1) {
      flatListRef.current?.scrollToIndex({
        index: activeIndex + 1,
        animated: true,
      });
      setActiveIndex(activeIndex + 1);
    } else {
      router.replace('/(auth)/login');
    }
  };

  const handleSkip = () => {
    router.replace('/(auth)/login');
  };

  const renderSlide = ({ item }: ListRenderItemInfo<OnboardingSlide>) => (
    <View style={[styles.slide, { width: SCREEN_WIDTH }]}>
      {/* Icon circle */}
      <View
        style={[
          styles.iconCircle,
          { backgroundColor: item.iconBg + '18' },
        ]}
      >
        <View
          style={[
            styles.iconInner,
            { backgroundColor: item.iconBg + '30' },
          ]}
        >
          <Ionicons name={item.icon} size={48} color={item.iconBg} />
        </View>
      </View>

      <Text style={[styles.title, { color: colors.text }]}>{item.title}</Text>
      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
        {item.subtitle}
      </Text>
    </View>
  );

  return (
    <SafeScreen style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Skip button */}
      <View style={styles.topBar}>
        <View style={styles.topSpacer} />
        <AppButton
          title="Пропустить"
          variant="ghost"
          onPress={handleSkip}
          fullWidth={false}
          style={styles.skipButton}
        />
      </View>

      {/* Slides */}
      <FlatList
        ref={flatListRef}
        data={slides}
        renderItem={renderSlide}
        keyExtractor={(item) => item.id}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        bounces={false}
        onScroll={handleScroll}
        onMomentumScrollEnd={handleMomentumEnd}
        scrollEventThrottle={16}
        style={styles.flatList}
      />

      {/* Bottom section */}
      <View style={styles.bottomSection}>
        {/* Dot indicators */}
        <View style={styles.dots}>
          {slides.map((_, index) => {
            const inputRange = [
              (index - 1) * SCREEN_WIDTH,
              index * SCREEN_WIDTH,
              (index + 1) * SCREEN_WIDTH,
            ];

            const dotWidth = scrollX.interpolate({
              inputRange,
              outputRange: [8, 28, 8],
              extrapolate: 'clamp',
            });

            const dotOpacity = scrollX.interpolate({
              inputRange,
              outputRange: [0.3, 1, 0.3],
              extrapolate: 'clamp',
            });

            return (
              <Animated.View
                key={index}
                style={[
                  styles.dot,
                  {
                    width: dotWidth,
                    opacity: dotOpacity,
                    backgroundColor: Colors.palette.primary,
                  },
                ]}
              />
            );
          })}
        </View>

        {/* CTA Button */}
        <View style={styles.buttonContainer}>
          <AppButton
            title={activeIndex === slides.length - 1 ? 'Начать' : 'Далее'}
            onPress={handleNext}
            icon={
              activeIndex === slides.length - 1
                ? 'arrow-forward'
                : 'chevron-forward'
            }
            iconPosition="right"
          />
        </View>
      </View>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.lg,
    paddingTop: Platform.OS === 'android' ? Layout.spacing['3xl'] : Layout.spacing.sm,
  },
  topSpacer: {
    flex: 1,
  },
  skipButton: {
    paddingHorizontal: Layout.spacing.md,
    height: 40,
  },
  flatList: {
    flex: 1,
  },
  slide: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Layout.spacing['3xl'],
  },
  iconCircle: {
    width: 140,
    height: 140,
    borderRadius: 70,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Layout.spacing['3xl'],
  },
  iconInner: {
    width: 100,
    height: 100,
    borderRadius: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: Layout.fontSize['3xl'],
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: Layout.spacing.lg,
    ...Platform.select({
      web: { maxWidth: 400 },
    }),
  },
  subtitle: {
    fontSize: Layout.fontSize.md,
    textAlign: 'center',
    lineHeight: 24,
    ...Platform.select({
      web: { maxWidth: 440 },
    }),
  },
  bottomSection: {
    paddingHorizontal: Layout.spacing['2xl'],
    paddingBottom: Platform.OS === 'ios' ? Layout.spacing.lg : Layout.spacing['2xl'],
    gap: Layout.spacing['2xl'],
  },
  dots: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Layout.spacing.sm,
  },
  dot: {
    height: 8,
    borderRadius: 4,
  },
  buttonContainer: {
    gap: Layout.spacing.md,
    ...Platform.select({
      web: {
        maxWidth: 400,
        alignSelf: 'center' as const,
        width: '100%',
      },
    }),
  },
});
