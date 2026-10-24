// ============================================================
// Messenger App — Layout & Spacing Constants
// ============================================================

import { Dimensions, Platform } from 'react-native';

const { width, height } = Dimensions.get('window');

interface LayoutType {
  window: { width: number; height: number };
  isSmallDevice: boolean;
  spacing: Record<string, number>;
  radius: Record<string, number>;
  shadow: Record<number, any>;
  fontSize: Record<string, number>;
  fontScale: number;
  getScaledFontSize: (key: string) => number;
  fontWeight: Record<string, '400' | '500' | '600' | '700'>;
  avatar: Record<string, number>;
  tabBarHeight: number;
  headerHeight: number;
  inputHeight: number;
  chatInputMinHeight: number;
  chatInputMaxHeight: number;
  breakpoints: Record<string, number>;
}

export const Layout: LayoutType = {
  window: { width, height },
  isSmallDevice: width < 375,

  // Spacing scale (4px base)
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    '2xl': 24,
    '3xl': 32,
    '4xl': 40,
    '5xl': 48,
  },

  radius: {
    xs: 4,
    sm: 8,
    md: 10,
    lg: 12,
    xl: 14,
    '2xl': 16,
    button: 10,
    chip: 10,
    card: 12,
    modal: 14,
    full: 9999,
  },

  shadow: {
    1: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 1 },
      shadowOpacity: 0.04,
      shadowRadius: 2,
      elevation: 1,
    },
    2: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.08,
      shadowRadius: 4,
      elevation: 2,
    },
    3: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.1,
      shadowRadius: 8,
      elevation: 3,
    },
    4: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.12,
      shadowRadius: 16,
      elevation: 4,
    },
    5: {
      shadowColor: '#000',
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: 0.16,
      shadowRadius: 24,
      elevation: 5,
    },
  },

  // Font sizes
  fontSize: {
    xs: 11,
    sm: 13,
    md: 15,
    lg: 17,
    xl: 20,
    '2xl': 24,
    '3xl': 30,
    '4xl': 36,
  },

  // Dynamic Type — scale all font sizes by this factor (controlled by settings/textSize)
  fontScale: 1,

  getScaledFontSize(key: string) {
    return Math.round((this.fontSize[key] || 16) * this.fontScale);
  },

  // Font weights
  fontWeight: {
    regular: '400',
    medium: '500',
    semibold: '600',
    bold: '700',
  },

  // Component sizes
  avatar: {
    sm: 32,
    md: 44,
    lg: 56,
    xl: 80,
  },

  // Tab bar
  tabBarHeight: Platform.OS === 'ios' ? 88 : 64,

  // Header
  headerHeight: Platform.OS === 'ios' ? 96 : 64,

  // Input — как в Telegram: поле поиска/ввода ~44, а не 48.
  inputHeight: 44,
  chatInputMinHeight: 44,
  chatInputMaxHeight: 120,

  // Web responsive breakpoints (also mirrored by hooks/useResponsive.ts)
  breakpoints: {
    xs: 360,
    sm: 600,
    md: 768,
    lg: 1024,
    xl: 1280,
    '2xl': 1600,
  },
};

export default Layout;
