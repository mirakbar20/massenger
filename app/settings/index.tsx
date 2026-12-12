import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useAuthStore } from '@/store/useAuthStore';
import { Avatar, Divider, SafeScreen } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { platformAlert } from '@/lib/platformAlert';

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  ru: 'Русский',
  es: 'Español',
  fr: 'Français',
  de: 'Deutsch',
  zh: '中文',
  ar: 'العربية',
  hi: 'हिन्दी',
};

export default function SettingsIndexScreen() {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { i18n } = useTranslation();
  const { user, profile, signOut } = useAuthStore();
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDeleteMyAccount = () => {
    platformAlert(
      'Удалить мой аккаунт',
      'Вы уверены? Все ваши данные будут удалены навсегда. Это действие нельзя отменить.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить аккаунт',
          style: 'destructive',
          onPress: async () => {
            setIsDeleting(true);
            try {
              const { error } = await supabase.functions.invoke('delete-account');
              if (error) throw error;
              await signOut();
              platformAlert('Аккаунт удалён', 'Все серверные данные аккаунта удалены.');
            } catch (err: any) {
              platformAlert('Ошибка', err.message || 'Не удалось удалить аккаунт');
            } finally {
              setIsDeleting(false);
            }
          }
        }
      ]
    );
  };

  const displayName = profile?.name || 'User';
  const displayAvatar = profile?.avatar || `https://ui-avatars.com/api/?name=${displayName}`;

  const menuItems = [
    {
      icon: 'person-outline',
      title: 'Мой аккаунт',
      route: '/settings/edit-profile',
    },
    {
      icon: 'notifications-outline',
      title: 'Уведомления и звуки',
      route: '/settings/notifications',
    },
    {
      icon: 'lock-closed-outline',
      title: 'Конфиденциальность',
      route: '/settings/privacy',
    },
    {
      icon: 'key-outline',
      title: 'Резервная копия ключей',
      route: '/settings/key-backup',
    },
    {
      icon: 'chatbubble-ellipses-outline',
      title: 'Оформление',
      route: '/settings/appearance',
    },
    {
      icon: 'folder-open-outline',
      title: 'Папки с чатами',
      route: '/settings/folders',
    },
    {
      icon: 'server-outline',
      title: 'Данные и память',
      route: '/settings/storage',
    },
    {
      icon: 'settings-outline',
      title: 'Продвинутые настройки',
      route: '/settings/advanced',
    },
    {
      icon: 'volume-high-outline',
      title: 'Звук и камера',
      route: '/settings/audio-video',
    },
    {
      icon: 'battery-charging-outline',
      title: 'Анимации интерфейса',
      route: '/settings/battery-animation',
    },
    {
      icon: 'document-text-outline',
      title: 'Правовая информация',
      route: '/legal',
    },
    {
      icon: 'language-outline',
      title: 'Язык',
      route: '/settings/language',
      rightText: LANGUAGE_NAMES[i18n.language] || i18n.language || 'Русский',
    },
  ];

  return (
    <SafeScreen style={styles.container}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border, paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={12}>
          <Ionicons name="chevron-back" size={28} color={colors.primary} />
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>Настройки</Text>
        <Pressable style={styles.headerRightBtn} onPress={() => router.push('/settings/edit-profile')} hitSlop={12}>
          <Ionicons name="create-outline" size={24} color={colors.primary} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* User Card */}
        <View style={[styles.profileCard, { backgroundColor: colors.surface }]}>
          <Avatar uri={displayAvatar} name={displayName} size="xl" />
          <View style={styles.profileInfo}>
            <Text style={[styles.profileName, { color: colors.text }]}>{displayName}</Text>
            {profile?.phone ? (
              <Text style={[styles.profileSub, { color: colors.textSecondary }]}>{profile.phone}</Text>
            ) : null}
            {profile?.username ? (
              <Text style={[styles.profileSub, { color: colors.primary }]}>@{profile.username}</Text>
            ) : null}
          </View>
          <Pressable style={styles.qrBtn} onPress={() => router.push('/settings/qr' as any)}>
            <Ionicons name="qr-code-outline" size={24} color={colors.primary} />
          </Pressable>
        </View>

        {/* Menu Items */}
        <View style={[styles.menuList, { backgroundColor: colors.surface }]}>
          {menuItems.map((item, index) => (
            <React.Fragment key={index}>
              <Pressable
                style={({ pressed }) => [
                  styles.menuRow,
                  { backgroundColor: pressed ? colors.surfaceSecondary : 'transparent' }
                ]}
                onPress={() => item.route && router.push(item.route as any)}
              >
                <View style={styles.menuLeft}>
                  <Ionicons name={item.icon as any} size={22} color={colors.textSecondary} />
                  <Text style={[styles.menuTitle, { color: colors.text }]}>{item.title}</Text>
                </View>
                <View style={styles.menuRight}>
                  {item.rightText && (
                    <Text style={[styles.rightText, { color: colors.primary }]}>{item.rightText}</Text>
                  )}
                  {item.route && (
                    <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                  )}
                </View>
              </Pressable>
              {index < menuItems.length - 1 && <Divider marginLeft={54} />}
            </React.Fragment>
          ))}
        </View>

        {/* Delete My Account */}
        <View style={[styles.menuList, { backgroundColor: colors.surface, marginTop: 24, borderColor: '#FF3B3020', borderWidth: StyleSheet.hairlineWidth }]}>
          <Pressable
            style={({ pressed }) => [
              styles.menuRow,
              { backgroundColor: pressed ? '#FF3B3010' : 'transparent' }
            ]}
            onPress={handleDeleteMyAccount}
            disabled={isDeleting}
          >
            <View style={styles.menuLeft}>
              <Ionicons name="person-remove-outline" size={22} color="#FF3B30" />
              <Text style={[styles.menuTitle, { color: '#FF3B30', fontWeight: '600' }]}>
                Удалить мой аккаунт
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color="#FF3B3080" />
          </Pressable>
        </View>
      </ScrollView>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    padding: 4,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
  },
  headerRightBtn: {
    padding: 4,
  },
  scrollContent: {
    paddingVertical: 16,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    marginHorizontal: 16,
    borderRadius: 14,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 1,
  },
  profileInfo: {
    flex: 1,
    marginLeft: 16,
  },
  profileName: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  profileSub: {
    fontSize: 14,
    marginTop: 2,
  },
  qrBtn: {
    padding: 8,
    borderRadius: 8,
  },
  menuList: {
    marginHorizontal: 16,
    borderRadius: 14,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 1,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  menuLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  menuTitle: {
    fontSize: 16,
  },
  menuRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rightText: {
    fontSize: 14,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 20,
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  menuSub: {
    fontSize: 12,
    marginTop: 2,
  },
  statsContainer: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  statsTitle: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 8,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  statsText: {
    fontSize: 13,
  },
  dangerWarning: {
    fontSize: 12,
    textAlign: 'center',
    marginHorizontal: 32,
    marginTop: 16,
    marginBottom: 32,
    lineHeight: 18,
  },
});
