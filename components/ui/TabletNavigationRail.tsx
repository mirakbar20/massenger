import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';

type RailIcon = 'chatbubbles' | 'mic' | 'call' | 'person-circle';

interface RailItem {
  path: string;
  label: string;
  icon: RailIcon;
}

/**
 * Tablet-only navigation rail. It replaces the phone bottom bar between the
 * phone and desktop breakpoints so the content keeps the full remaining width
 * while navigation remains reachable with one hand or a keyboard.
 */
export function TabletNavigationRail() {
  const { colors } = useAppTheme();
  const { t } = useTranslation();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();

  const items: RailItem[] = [
    { path: '/(tabs)/chats', label: t('tabs.chats'), icon: 'chatbubbles' },
    { path: '/(tabs)/voice', label: 'Комнаты', icon: 'mic' },
    { path: '/(tabs)/calls', label: t('tabs.calls'), icon: 'call' },
    { path: '/(tabs)/profile', label: t('tabs.profile'), icon: 'person-circle' },
  ];

  const isActive = (path: string) => {
    const normalized = path.replace('/(tabs)', '');
    if (normalized === '/chats') {
      return pathname === '/chats' || pathname.startsWith('/chat/');
    }
    return pathname === normalized || pathname.startsWith(`${normalized}/`);
  };

  return (
    <View
      style={[
        styles.rail,
        {
          backgroundColor: colors.surface,
          borderRightColor: colors.border,
          paddingTop: Math.max(insets.top, 12),
          paddingBottom: Math.max(insets.bottom, 12),
        },
      ]}
    >
      <View style={styles.brandMark}>
        <Text style={[styles.brandLetter, { color: colors.primary }]}>A</Text>
      </View>

      <View style={styles.items}>
        {items.map((item) => {
          const active = isActive(item.path);
          return (
            <Pressable
              key={item.path}
              onPress={() => router.push(item.path as any)}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              accessibilityState={{ selected: active }}
              style={({ pressed }) => [
                styles.item,
                active && { backgroundColor: colors.surfaceSecondary },
                pressed && { opacity: 0.72 },
              ]}
            >
              {active ? <View style={[styles.activeBar, { backgroundColor: colors.primary }]} /> : null}
              <Ionicons
                name={(active ? item.icon : `${item.icon}-outline`) as any}
                size={22}
                color={active ? colors.primary : colors.icon}
              />
              <Text
                style={[styles.label, { color: active ? colors.text : colors.textSecondary }]}
                numberOfLines={1}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rail: {
    width: 84,
    height: '100%',
    borderRightWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    flexShrink: 0,
  },
  brandMark: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Layout.spacing.lg,
  },
  brandLetter: {
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -1,
  },
  items: {
    flex: 1,
    width: '100%',
    gap: 6,
    alignItems: 'center',
  },
  item: {
    width: 68,
    minHeight: 60,
    borderRadius: Layout.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    position: 'relative',
  },
  activeBar: {
    position: 'absolute',
    left: -8,
    top: 12,
    bottom: 12,
    width: 3,
    borderRadius: 3,
  },
  label: {
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '600',
    textAlign: 'center',
    maxWidth: 64,
  },
});
