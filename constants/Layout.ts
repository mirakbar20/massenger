// ============================================================
// Messenger App — Layout & Spacing Constants
// ============================================================

import { Dimensions, Platform } from 'react-native';

const { width, height } = Dimensions.get('window');

export const Layout = {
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

  // Border radius
  radius: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    '2xl': 24,
    full: 9999,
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

  // Font weights
  fontWeight: {
    regular: '400' as const,
    medium: '500' as const,
    semibold: '600' as const,
    bold: '700' as const,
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

  // Input
  inputHeight: 48,
  chatInputMinHeight: 44,
  chatInputMaxHeight: 120,

  // Web responsive breakpoints
  breakpoints: {
    sm: 640,
    md: 768,
    lg: 1024,
    xl: 1280,
  },
} as const;

export default Layout;
