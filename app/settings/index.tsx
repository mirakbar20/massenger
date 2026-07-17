import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, Platform, Alert } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useAuthStore } from '@/store/useAuthStore';
import { Avatar, Divider } from '@/components/ui';
import { supabase } from '@/lib/supabase';

export default function SettingsIndexScreen() {
  const { colors, isDark } = useAppTheme();
  const { user, profile, signOut } = useAuthStore();
  const [inactiveStats, setInactiveStats] = useState<any[]>([]);
  const [isDeleting, setIsDeleting] = useState(false);

  // Fetch inactive accounts stats (admin only)
  useEffect(() => {
    fetchInactiveStats();
  }, []);

  const fetchInactiveStats = async () => {
    try {
      const { data, error } = await supabase.rpc('get_inactive_accounts_stats');
      if (data && !error) {
        setInactiveStats(data);
      }
    } catch (err) {
      console.warn('[Settings] Failed to fetch inactive stats:', err);
    }
  };

  const handleDeleteInactiveAccounts = async (months: number) => {
    Alert.alert(
      'Удаление неактивных аккаунтов',
      `Вы уверены, что хотите удалить аккаунты, неактивные более ${months} месяцев? Это действие необратимо.`,
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: async () => {
            setIsDeleting(true);
            try {
              const { data, error } = await supabase.rpc('delete_inactive_accounts', {
                months_threshold: months
              });
              if (error) throw error;
              Alert.alert('Готово', `Удалено аккаунтов: ${data?.length || 0}`);
              fetchInactiveStats();
            } catch (err: any) {
              Alert.alert('Ошибка', err.message || 'Не удалось удалить аккаунты');
            } finally {
              setIsDeleting(false);
            }
          }
        }
      ]
    );
  };

  const handleDeleteMyAccount = () => {
    Alert.alert(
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
              // Delete user data from profiles ( CASCADE will handle related data)
              const { error } = await supabase
                .from('profiles')
                .delete()
                .eq('id', user!.id);

              if (error) throw error;

              // Sign out
              await signOut();
              Alert.alert('Аккаунт удалён', 'Ваш аккаунт был удалён.');
            } catch (err: any) {
              Alert.alert('Ошибка', err.message || 'Не удалось удалить аккаунт');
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
      icon: 'chatbubble-ellipses-outline',
      title: 'Настройки чатов',
      route: '/settings/appearance',
    },
    {
      icon: 'folder-open-outline',
      title: 'Папки с чатами',
      route: '/settings/folders',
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
      title: 'Заряд батареи и анимация',
      route: '/settings/battery-animation',
    },
    {
      icon: 'language-outline',
      title: 'Язык',
      route: '/settings/language',
      rightText: 'Русский',
    },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={28} color={colors.primary} />
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>Настройки</Text>
        <Pressable style={styles.headerRightBtn} onPress={() => router.push('/settings/edit-profile')}>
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

        {/* Danger Zone - Auto-Delete Inactive Accounts */}
        <View style={[styles.sectionHeader, { marginTop: 24 }]}>
          <Ionicons name="warning-outline" size={18} color="#FF3B30" />
          <Text style={[styles.sectionTitle, { color: '#FF3B30' }]}>Опасная зона</Text>
        </View>

        <View style={[styles.menuList, { backgroundColor: colors.surface, borderColor: '#FF3B3020', borderWidth: 1 }]}>
          <View style={[styles.menuRow, { opacity: 0.7 }]}>
            <View style={styles.menuLeft}>
              <Ionicons name="time-outline" size={22} color="#FF9500" />
              <View>
                <Text style={[styles.menuTitle, { color: colors.text }]}>Неактивные аккаунты</Text>
                <Text style={[styles.menuSub, { color: colors.textSecondary }]}>
                  Авто-удаление после 3, 6, 9, 12 месяцев
                </Text>
              </View>
            </View>
          </View>

          {inactiveStats.length > 0 && (
            <View style={[styles.statsContainer, { borderTopColor: colors.border }]}>
              <Text style={[styles.statsTitle, { color: colors.textSecondary }]}>
                Статистика ({inactiveStats.reduce((sum, s) => sum + Number(s.account_count), 0)} аккаунтов)
              </Text>
              {inactiveStats.map((stat, idx) => (
                <View key={idx} style={styles.statsRow}>
                  <Text style={[styles.statsText, { color: colors.text }]}>
                    {stat.months_inactive}+ мес: {stat.account_count} акк.
                  </Text>
                  <Text style={[styles.statsText, { color: colors.textSecondary }]}>
                    ~{stat.estimated_size_mb} MB
                  </Text>
                </View>
              ))}
            </View>
          )}

          <Divider marginLeft={16} />

          {[3, 6, 9, 12].map((months) => (
            <React.Fragment key={months}>
              <Pressable
                style={({ pressed }) => [
                  styles.menuRow,
                  { backgroundColor: pressed ? '#FF3B3010' : 'transparent' }
                ]}
                onPress={() => handleDeleteInactiveAccounts(months)}
                disabled={isDeleting}
              >
                <View style={styles.menuLeft}>
                  <Ionicons name="trash-outline" size={20} color="#FF3B30" />
                  <Text style={[styles.menuTitle, { color: '#FF3B30' }]}>
                    Удалить неактивных {months}+ мес
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color="#FF3B3080" />
              </Pressable>
              <Divider marginLeft={54} />
            </React.Fragment>
          ))}
        </View>

        {/* Delete My Account */}
        <View style={[styles.menuList, { backgroundColor: colors.surface, marginTop: 16, borderColor: '#FF3B3020', borderWidth: 1 }]}>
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

        <Text style={[styles.dangerWarning, { color: colors.textSecondary }]}>
          Аккаунты неактивные более 3 месяцев будут автоматически удалены для освобождения места в базе данных.
        </Text>
      </ScrollView>
    </View>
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
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'android' ? 48 : 56,
    paddingBottom: 14,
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
    marginHorizontal: 20,
    borderRadius: 16,
    marginBottom: 20,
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
    marginHorizontal: 20,
    borderRadius: 16,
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
