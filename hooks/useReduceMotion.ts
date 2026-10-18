import { useState, useEffect } from 'react';
import { AccessibilityInfo } from 'react-native';
import { useSettingsStore } from '@/store/useSettingsStore';

let cachedSystemReduce = false;

export function useSystemReduceMotion(): boolean {
  const [reduce, setReduce] = useState(cachedSystemReduce);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      cachedSystemReduce = v;
      setReduce(v);
    });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => sub.remove();
  }, []);
  return reduce;
}

/**
 * True if ALL animations should be disabled:
 * system "Reduce Motion" OR user's "reduceAnimations" setting.
 */
export function useAnimationsDisabled(): boolean {
  const systemReduce = useSystemReduceMotion();
  const userReduce = useSettingsStore((s) => s.reduceAnimations);
  return systemReduce || userReduce;
}