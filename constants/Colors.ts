// ============================================================
// Messenger App — Color Palette
// Premium, modern messenger design system
// ============================================================

const palette = {
  // Primary brand
  primary: '#6C5CE7',       // Vibrant purple
  primaryLight: '#A29BFE',  // Soft lavender
  primaryDark: '#5A4BD1',   // Deep purple

  // Accent
  accent: '#00CEC9',        // Teal/Cyan
  accentLight: '#81ECEC',   // Light cyan

  // Semantic
  success: '#00B894',       // Green
  warning: '#FDCB6E',       // Amber
  error: '#E17055',         // Coral red
  info: '#74B9FF',          // Sky blue

  // Neutrals
  white: '#FFFFFF',
  black: '#000000',

  // Grays
  gray50: '#FAFAFA',
  gray100: '#F5F5F5',
  gray200: '#EEEEEE',
  gray300: '#E0E0E0',
  gray400: '#BDBDBD',
  gray500: '#9E9E9E',
  gray600: '#757575',
  gray700: '#616161',
  gray800: '#424242',
  gray900: '#212121',
};

export const Colors = {
  palette,

  light: {
    // Backgrounds
    background: '#F8F9FE',
    surface: '#FFFFFF',
    surfaceSecondary: '#F0F1F6',
    card: '#FFFFFF',

    // Text
    text: '#1A1A2E',
    textSecondary: '#6B7280',
    textTertiary: '#9CA3AF',
    textInverse: '#FFFFFF',

    // Brand
    primary: palette.primary,
    primaryLight: palette.primaryLight,
    accent: palette.accent,

    // UI Elements
    border: '#E5E7EB',
    divider: '#F3F4F6',
    icon: '#6B7280',
    iconActive: palette.primary,

    // Chat bubbles
    bubbleSent: palette.primary,
    bubbleSentText: '#FFFFFF',
    bubbleReceived: '#F0F1F6',
    bubbleReceivedText: '#1A1A2E',

    // Tab bar
    tabBar: '#FFFFFF',
    tabBarBorder: '#E5E7EB',
    tabIconDefault: '#9CA3AF',
    tabIconSelected: palette.primary,

    // Status
    online: palette.success,
    unread: palette.primary,
    badge: palette.error,

    // Inputs
    inputBackground: '#F0F1F6',
    inputBorder: '#E5E7EB',
    inputText: '#1A1A2E',
    inputPlaceholder: '#9CA3AF',

    // Misc
    overlay: 'rgba(0, 0, 0, 0.5)',
    shadow: 'rgba(0, 0, 0, 0.08)',
    skeleton: '#E5E7EB',
  },

  dark: {
    // Backgrounds
    background: '#0F0F1A',
    surface: '#1A1A2E',
    surfaceSecondary: '#252540',
    card: '#1A1A2E',

    // Text
    text: '#F0F0F5',
    textSecondary: '#9CA3AF',
    textTertiary: '#6B7280',
    textInverse: '#1A1A2E',

    // Brand
    primary: palette.primaryLight,
    primaryLight: palette.primary,
    accent: palette.accentLight,

    // UI Elements
    border: '#2D2D44',
    divider: '#252540',
    icon: '#9CA3AF',
    iconActive: palette.primaryLight,

    // Chat bubbles
    bubbleSent: palette.primary,
    bubbleSentText: '#FFFFFF',
    bubbleReceived: '#252540',
    bubbleReceivedText: '#F0F0F5',

    // Tab bar
    tabBar: '#1A1A2E',
    tabBarBorder: '#2D2D44',
    tabIconDefault: '#6B7280',
    tabIconSelected: palette.primaryLight,

    // Status
    online: palette.success,
    unread: palette.primaryLight,
    badge: palette.error,

    // Inputs
    inputBackground: '#252540',
    inputBorder: '#2D2D44',
    inputText: '#F0F0F5',
    inputPlaceholder: '#6B7280',

    // Misc
    overlay: 'rgba(0, 0, 0, 0.7)',
    shadow: 'rgba(0, 0, 0, 0.3)',
    skeleton: '#252540',
  },
} as const;

export type ThemeColors = typeof Colors.light;

export default Colors;
