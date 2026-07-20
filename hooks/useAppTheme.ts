// ============================================================
// useAppTheme — Custom hook for theme-aware colors
// ============================================================

import { useMemo } from 'react';
import { useColorScheme } from 'react-native';
import { Colors } from '@/constants/Colors';
import { useThemeStore } from '@/store/useThemeStore';

export function useAppTheme() {
  const systemTheme = useColorScheme() ?? 'light';
  const customTheme = useThemeStore((state) => state.theme);

  const isDark =
    customTheme === 'dark' ||
    customTheme === 'neon' ||
    customTheme === 'ocean' ||
    (customTheme === 'system' && systemTheme === 'dark');

  // Memoize so `colors` keeps a stable identity across renders. This hook is
  // called in almost every component (every message bubble / list row); a
  // fresh object each render defeated React.memo everywhere downstream.
  const colors = useMemo(() => {
    const customColors: any = { ...Colors[isDark ? 'dark' : 'light'] };

    if (customTheme === 'neon') {
      customColors.background = '#09090b';
      customColors.surface = '#18181b';
      customColors.primary = '#22d3ee'; // cyan
    } else if (customTheme === 'ocean') {
      customColors.background = '#0f172a';
      customColors.surface = '#1e293b';
      customColors.primary = '#38bdf8'; // light blue
    } else if (customTheme === 'sunset') {
      customColors.background = '#fffbeb';
      customColors.surface = '#fef3c7';
      customColors.primary = '#f59e0b'; // amber
    }

    return customColors;
  }, [customTheme, isDark]);

  return {
    theme: customTheme,
    colors,
    isDark,
  };
}
