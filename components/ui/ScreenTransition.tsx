import React from 'react';
import { Platform, StyleSheet } from 'react-native';
import Animated, { FadeIn, FadeInRight, FadeInUp } from 'react-native-reanimated';
import { useAnimationsDisabled } from '@/hooks/useReduceMotion';

type ScreenTransitionProps = {
  children: React.ReactNode;
  /** `right` mirrors a native push; use `fade` for non-directional screens. */
  direction?: 'right' | 'up' | 'fade';
};

/**
 * Web has no native stack transition, so route screens fade/slide in on mount.
 * Native builds keep the platform stack animation and skip this wrapper.
 */
export function ScreenTransition({ children, direction = 'right' }: ScreenTransitionProps) {
  const animationsDisabled = useAnimationsDisabled();

  if (Platform.OS !== 'web' || animationsDisabled) {
    return <>{children}</>;
  }

  const entering =
    direction === 'up'
      ? FadeInUp.duration(220)
      : direction === 'fade'
        ? FadeIn.duration(180)
        : FadeInRight.duration(220);

  return (
    <Animated.View style={styles.fill} entering={entering}>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
});

export default ScreenTransition;
