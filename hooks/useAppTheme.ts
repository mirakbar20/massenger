// ============================================================
// useAppTheme — Custom hook for theme-aware colors + dynamic type
// ============================================================

import { useColorScheme } from 'react-native';
import { Colors } from '@/constants/Colors';
import { useThemeStore } from '@/store/useThemeStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useDynamicType } from '@/hooks/useDynamicType';

export function useAppTheme() {
  const systemTheme = useColorScheme() ?? 'light';
  const customTheme = useThemeStore((state) => state.theme);
  const textSize = useSettingsStore((state) => state.textSize);
  const { scale, xs, sm, md, lg, xl, '2xl': xx2l, '3xl': xx3l, '4xl': xx4l } = useDynamicType();
  
  const isDark = 
    customTheme === 'dark' || 
    customTheme === 'neon' || 
    customTheme === 'ocean' || 
    (customTheme === 'system' && systemTheme === 'dark');

  const baseColors = Colors[isDark ? 'dark' : 'light'];

  let customColors: any = { ...baseColors };

  if (customTheme === 'neon') {
    customColors.background = '#09090b';
    customColors.surface = '#18181b';
    customColors.primary = '#22d3ee';
  } else if (customTheme === 'ocean') {
    customColors.background = '#0f172a';
    customColors.surface = '#1e293b';
    customColors.primary = '#38bdf8';
  } else if (customTheme === 'sunset') {
    customColors.background = '#fffbeb';
    customColors.surface = '#fef3c7';
    customColors.primary = '#f59e0b';
  }

  return {
    theme: customTheme,
    colors: customColors,
    isDark,
    textSize,
    fontScale: scale,
    fontSizes: { xs, sm, md, lg, xl, '2xl': xx2l, '3xl': xx3l, '4xl': xx4l },
  };
}
