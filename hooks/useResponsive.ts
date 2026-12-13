import { Platform, useWindowDimensions } from 'react-native';

/**
 * Shared web/tablet breakpoints — the layout source of truth.
 * Always use this hook instead of reading `Dimensions.get()` once at
 * module load: a desktop browser window can be resized after the bundle
 * has loaded (Android split-screen / окна тоже меняют размер на лету).
 */
export const BREAKPOINTS = {
  compact: 360,
  phone: 600,
  tablet: 768,
  desktop: 1024,
  largeDesktop: 1280,
  ultraWide: 1600,
} as const;

export function useResponsive() {
  const { width, height } = useWindowDimensions();
  const isWeb = Platform.OS === 'web';
  const isCompact = width < BREAKPOINTS.compact;
  const isPhone = width < BREAKPOINTS.phone;
  const isTablet = width >= BREAKPOINTS.phone && width < BREAKPOINTS.desktop;
  const isDesktop = isWeb && width >= BREAKPOINTS.desktop;
  const isLargeDesktop = isWeb && width >= BREAKPOINTS.largeDesktop;
  const isUltraWide = isWeb && width >= BREAKPOINTS.ultraWide;
  const isTabletSplit = width >= BREAKPOINTS.tablet && width < BREAKPOINTS.desktop;

  return {
    width,
    height,
    isWeb,
    isCompact,
    isPhone,
    isTablet,
    isDesktop,
    isLargeDesktop,
    isUltraWide,
    isTabletSplit,
    /** Desktop app shell: persistent left navigation + no bottom tab bar. */
    showGlobalSidebar: isDesktop,
    /** Tablet and desktop: persistent conversation list beside the chat. */
    showChatListPane: width >= BREAKPOINTS.tablet,
    /** Tablet/desktop inbox: keep the second pane useful instead of blank. */
    showDesktopEmptyPane: width >= BREAKPOINTS.tablet,
    /** The workspace widgets panel is useful but only when there is room. */
    showWidgetsPanel: isWeb && width >= BREAKPOINTS.ultraWide,
    /** Width for the chat list column/pane, in px. */
    listPaneWidth: width >= BREAKPOINTS.largeDesktop ? 380 : 320,
    /** Width for the global navigation rail/sidebar, in px. */
    sidebarWidth: width >= BREAKPOINTS.ultraWide ? 264 : 232,
    /** Reading width for the chat body on very wide monitors. */
    chatMaxWidth: width >= BREAKPOINTS.ultraWide ? 1120 : 980,
    /** Reading width for single-column tab screens. */
    contentMaxWidth: width >= BREAKPOINTS.ultraWide ? 820 : 760,
  };
}

export default useResponsive;
