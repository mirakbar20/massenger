import { useState, useEffect } from 'react';
import { useSettingsStore } from '@/store/useSettingsStore';
import { Layout } from '@/constants/Layout';

const MIN_TEXT_SIZE = 12;
const MAX_TEXT_SIZE = 24;
const BASE_TEXT_SIZE = 16;

export function useDynamicType() {
  const textSize = useSettingsStore(s => s.textSize);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const clamped = Math.max(MIN_TEXT_SIZE, Math.min(MAX_TEXT_SIZE, textSize));
    const newScale = clamped / BASE_TEXT_SIZE;
    setScale(newScale);
    // Sync with Layout constants
    Layout.fontScale = newScale;
  }, [textSize]);

  return {
    scale,
    textSize,
    baseFontSize: BASE_TEXT_SIZE,
    scaled: (base: number) => Math.round(base * scale),
    // Preset getters
    xs: () => Math.round(12 * scale),
    sm: () => Math.round(14 * scale),
    md: () => Math.round(16 * scale),
    lg: () => Math.round(18 * scale),
    xl: () => Math.round(20 * scale),
    '2xl': () => Math.round(24 * scale),
    '3xl': () => Math.round(28 * scale),
    '4xl': () => Math.round(32 * scale),
  };
}