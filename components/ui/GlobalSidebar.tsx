import React from 'react';
import { useTranslation } from 'react-i18next';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { router, usePathname } from 'expo-router';
import { useResponsive } from '@/hooks/useResponsive';

export function GlobalSidebar() {
  const { colors } = useAppTheme();
  const pathname = usePathname();
  const { sidebarWidth } = useResponsive();
  const { t } = useTranslation();

  const navItems = [
    { name: t('sidebar.chats'), icon: 'chatbubbles' as const, path: '/(tabs)/chats', hasNew: false },
    { name: t('sidebar.projects'), icon: 'folder' as const, path: '/projects', hasNew: true },
    { name: t('sidebar.voice_rooms'), icon: 'mic' as const, path: '/(tabs)/voice', hasNew: true },
    { name: t('sidebar.integrations'), icon: 'apps' as const, path: '/integrations', hasNew: true },
    { name: t('sidebar.workflow'), icon: 'git-network' as const, path: '/workflow', hasNew: true },
  ];

  const bottomItems = [
    { name: t('sidebar.assistant'), icon: 'notifications' as const, path: '/assistant' },
    { name: t('sidebar.settings'), icon: 'settings' as const, path: '/(tabs)/profile' },
  ];

  // expo-router strips route groups such as `(tabs)` from usePathname() on
  // web. Normalize here so the desktop rail highlights the right item on both
  // native and web instead of only matching the literal group path.
  const isRouteActive = (itemPath: string) => {
    const normalized = itemPath.replace('/(tabs)', '');
    if (normalized === '/chats') {
      return pathname === '/chats' || pathname.startsWith('/chat/');
    }
    return pathname === normalized || pathname.startsWith(`${normalized}/`);
  };

  return (
    <View style={[styles.container, { width: sidebarWidth, backgroundColor: colors.surface, borderRightColor: colors.border }]}>
      {/* App Header */}
      <View style={styles.header}>
        <View style={styles.trafficLights}>
        </View>
      </View>

      {/* Main Nav */}
      <View style={styles.navSection}>
        {navItems.map((item, index) => {
          const isActive = isRouteActive(item.path);
          return (
            <Pressable 
              key={index} 
              style={[
                styles.navItem, 
                isActive && { backgroundColor: colors.surfaceSecondary, borderRadius: 8 }
              ]}
              onPress={() => router.push(item.path as any)}
            >
              <Ionicons name={isActive ? item.icon : `${item.icon}-outline` as any} size={20} color={isActive ? colors.primary : colors.icon} />
              <Text style={[styles.navText, { color: isActive ? colors.text : colors.textSecondary }]}>{item.name}</Text>
              {item.hasNew && (
                <View style={[styles.newBadge, { backgroundColor: colors.primaryLight }]}>
                  <Text style={styles.newBadgeText}>{t('sidebar.new')}</Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </View>

      {/* Spacer */}
      <View style={{ flex: 1 }} />

      {/* Bottom Nav */}
      <View style={styles.bottomSection}>
        {bottomItems.map((item, index) => {
          const isActive = isRouteActive(item.path);
          return (
            <Pressable 
              key={index} 
              style={[
                styles.navItem, 
                isActive && { backgroundColor: colors.surfaceSecondary, borderRadius: 8 }
              ]}
              onPress={() => router.push(item.path as any)}
            >
              <Ionicons name={isActive ? item.icon : `${item.icon}-outline` as any} size={20} color={isActive ? colors.primary : colors.icon} />
              <Text style={[styles.navText, { color: isActive ? colors.text : colors.textSecondary }]}>{item.name}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    height: '100%',
    borderRightWidth: 1,
    paddingVertical: Layout.spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.lg,
    marginBottom: Layout.spacing.xl,
  },
  trafficLights: {
    flexDirection: 'row',
    gap: 6,
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  navSection: {
    paddingHorizontal: Layout.spacing.sm,
    gap: 4,
  },
  bottomSection: {
    paddingHorizontal: Layout.spacing.sm,
    gap: 4,
    marginBottom: Layout.spacing.md,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 12,
  },
  navText: {
    fontSize: 14,
    fontWeight: '500',
    flex: 1,
  },
  newBadge: {
    backgroundColor: '#00D1FF',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 12,
  },
  newBadgeText: {
    color: '#000',
    fontSize: 10,
    fontWeight: 'bold',
  },
});
