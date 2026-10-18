// ============================================================
// Messenger App — Color Palette
// Premium, modern messenger design system
// ============================================================

const palette = {
  // Primary brand
  primary: '#2AABEE',       // Messenger blue
  primaryLight: '#6CCBFF',  // Soft sky
  primaryDark: '#1687C2',   // Deep blue

  // Accent
  accent: '#00BFA5',        // Teal
  accentLight: '#7CE7D7',   // Light teal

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
    background: '#F5F7FB',
    surface: '#FFFFFF',
    surfaceSecondary: '#F0F1F6',
    card: '#FFFFFF',

    // Text
    // Контраст пересчитан под WCAG AA: secondary/tertiary и placeholder
    // должны давать ≥4.5:1 на surface (#FFFFFF) и inputBackground (#F0F1F6).
    text: '#1A1A2E',
    textSecondary: '#4B5563',
    textTertiary: '#626C7A',
    textInverse: '#FFFFFF',

    // Brand
    primary: palette.primary,
    primaryLight: palette.primaryLight,
    // Текст/иконки поверх заливки primary. Брендовый голубой светлый:
    // белый на нём даёт всего 2.6:1, тёмный чернильный — ~6.8:1 (WCAG AA).
    onPrimary: '#08192B',
    accent: palette.accent,
    success: palette.success,
    warning: palette.warning,
    error: palette.error,
    info: palette.info,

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
    tabIconDefault: '#6B7280',
    tabIconSelected: palette.primary,

    // Status
    online: palette.success,
    unread: palette.primary,
    badge: palette.error,

    // Inputs
    inputBackground: '#F0F1F6',
    inputBorder: '#E5E7EB',
    inputText: '#1A1A2E',
    inputPlaceholder: '#626C7A',

    // Misc
    overlay: 'rgba(0, 0, 0, 0.5)',
    shadow: 'rgba(0, 0, 0, 0.08)',
    skeleton: '#E5E7EB',
  },

  dark: {
    // Backgrounds
    background: '#0B0F16',
    surface: '#141A24',
    surfaceSecondary: '#1D2633',
    card: '#141A24',

    // Text
    // #728093 давал всего 4.3:1 на surface (#141A24) — подняли до ≥5:1.
    text: '#F3F7FB',
    textSecondary: '#A7B3C2',
    textTertiary: '#8B98AB',
    textInverse: '#1A1A2E',

    // Brand
    primary: palette.primary,
    primaryLight: palette.primaryLight,
    onPrimary: '#08192B',
    accent: palette.accentLight,
    success: palette.success,
    warning: palette.warning,
    error: palette.error,
    info: palette.info,

    // UI Elements
    border: '#263241',
    divider: '#1D2633',
    icon: '#A7B3C2',
    iconActive: palette.primary,

    // Chat bubbles
    bubbleSent: palette.primaryDark,
    bubbleSentText: '#FFFFFF',
    bubbleReceived: '#1D2633',
    bubbleReceivedText: '#F3F7FB',

    // Tab bar
    tabBar: '#101722',
    tabBarBorder: '#263241',
    tabIconDefault: '#8B98AB',
    tabIconSelected: palette.primary,

    // Status
    online: palette.success,
    unread: palette.primaryLight,
    badge: palette.error,

    // Inputs
    inputBackground: '#1D2633',
    inputBorder: '#263241',
    inputText: '#F3F7FB',
    inputPlaceholder: '#8B98AB',

    // Misc
    overlay: 'rgba(0, 0, 0, 0.7)',
    shadow: 'rgba(0, 0, 0, 0.3)',
    skeleton: '#1D2633',
  },
} as const;

export type ThemeColors = typeof Colors.light;

export default Colors;
