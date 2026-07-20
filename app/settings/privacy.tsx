import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Switch, ScrollView, Pressable, Alert } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { useAuthStore } from '@/store/useAuthStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { Divider, SafeScreen } from '@/components/ui';
import { platformAlert } from '@/lib/platformAlert';
import * as LocalAuthentication from 'expo-local-authentication';

export default function PrivacySettingsScreen() {
  const { colors } = useAppTheme();
  const { profile, updateProfile } = useAuthStore();
  const { appLock, biometricLock, pinCode, setSetting } = useSettingsStore();
  
  const [readReceipts, setReadReceipts] = useState(profile?.privacySettings?.readReceipts ?? true);
  const [lastSeen, setLastSeen] = useState<'all' | 'contacts' | 'none'>(profile?.privacySettings?.lastSeen || 'all');
  const [groupInvites, setGroupInvites] = useState<'all' | 'contacts' | 'none'>(profile?.privacySettings?.groupInvites || 'all');
  const [hasBiometric, setHasBiometric] = useState(false);

  useEffect(() => {
    (async () => {
      const has = await LocalAuthentication.hasHardwareAsync();
      const enrolled = await LocalAuthentication.isEnrolledAsync();
      setHasBiometric(has && enrolled);
    })();
  }, []);

  const handleToggleReadReceipts = async (value: boolean) => {
    setReadReceipts(value);
    await updateProfile({
      privacySettings: {
        lastSeen,
        groupInvites,
        readReceipts: value,
      }
    });
  };

  // NOTE: these visibility options are not yet enforced server-side. Rather than
  // present a privacy control that silently does nothing (a false promise about
  // who can see your activity), they are shown as "Скоро" until backed by real
  // presence/RLS rules.
  const OptionRow = ({ title, value, options, onSelect, comingSoon }: any) => (
    <Pressable style={[styles.row, comingSoon && { opacity: 0.55 }]} disabled={comingSoon}>
      <Text style={[styles.rowTitle, { color: colors.text }]}>{title}</Text>
      <View style={styles.rowRight}>
        {comingSoon ? (
          <Text style={[styles.soonBadge, { color: colors.primary, borderColor: colors.primary }]}>Скоро</Text>
        ) : (
          <>
            <Text style={[styles.rowValue, { color: colors.primary }]}>
              {options[value]}
            </Text>
            <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
          </>
        )}
      </View>
    </Pressable>
  );

  return (
    <SafeScreen style={styles.container}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={28} color={colors.primary} />
          <Text style={[styles.backText, { color: colors.primary }]}>Настройки</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>Конфиденциальность</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.sectionTitle, { color: colors.primary }]}>ВИДИМОСТЬ</Text>
        <View style={[styles.card, { backgroundColor: colors.surface }]}>
          <OptionRow
            title="Последняя активность"
            value={lastSeen}
            options={{ 'all': 'Все', 'contacts': 'Мои контакты', 'none': 'Никто' }}
            onSelect={setLastSeen}
            comingSoon
          />
          <Divider marginLeft={16} />
          <OptionRow
            title="Группы и каналы"
            value={groupInvites}
            options={{ 'all': 'Все', 'contacts': 'Мои контакты', 'none': 'Никто' }}
            onSelect={setGroupInvites}
            comingSoon
          />
        </View>

        <Text style={[styles.sectionTitle, { color: colors.primary }]}>СООБЩЕНИЯ</Text>
        <View style={[styles.card, { backgroundColor: colors.surface }]}>
          <View style={styles.switchRow}>
            <View style={styles.switchInfo}>
              <Text style={[styles.rowTitle, { color: colors.text }]}>Отчеты о прочтении</Text>
              <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>Показывать когда вы прочитали сообщение</Text>
            </View>
            <Switch
              value={readReceipts}
              onValueChange={handleToggleReadReceipts}
              trackColor={{ true: colors.primary, false: colors.border }}
            />
          </View>
        </View>

        <Text style={[styles.sectionTitle, { color: colors.primary }]}>БЕЗОПАСНОСТЬ</Text>
        <View style={[styles.card, { backgroundColor: colors.surface }]}>
          <Pressable style={styles.row} onPress={() => platformAlert('2FA', 'Будет доступно в следующем обновлении')}>
            <View style={styles.switchInfo}>
              <Text style={[styles.rowTitle, { color: colors.text }]}>Двухфакторная аутентификация</Text>
              <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>Дополнительная защита аккаунта</Text>
            </View>
            <View style={styles.rowRight}>
              <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
            </View>
          </Pressable>
          <Divider marginLeft={16} />
          <Pressable style={styles.row} onPress={() => platformAlert('Заблокированные', 'Список пуст')}>
            <View style={styles.switchInfo}>
              <Text style={[styles.rowTitle, { color: colors.text }]}>Заблокированные пользователи</Text>
              <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>Управление блокировками</Text>
            </View>
            <View style={styles.rowRight}>
              <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
            </View>
          </Pressable>
          <Divider marginLeft={16} />
          <Pressable style={styles.row} onPress={() => platformAlert('Сессии', '1 активная сессия')}>
            <View style={styles.switchInfo}>
              <Text style={[styles.rowTitle, { color: colors.text }]}>Активные сессии</Text>
              <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>Устройства где вы вошли</Text>
            </View>
            <View style={styles.rowRight}>
              <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
            </View>
          </Pressable>
        </View>

        <Text style={[styles.sectionTitle, { color: colors.primary }]}>БЛОКИРОВКА ПРИЛОЖЕНИЯ</Text>
        <View style={[styles.card, { backgroundColor: colors.surface }]}>
          {/* App lock toggle */}
          <View style={styles.switchRow}>
            <View style={styles.switchInfo}>
              <Text style={[styles.rowTitle, { color: colors.text }]}>Блокировка по PIN</Text>
              <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>
                {pinCode ? 'Приложение будет запрашивать PIN при открытии' : 'Сначала установите PIN-код'}
              </Text>
            </View>
            <Switch
              value={appLock}
              onValueChange={(val) => {
                if (val && !pinCode) {
                  // No PIN set yet → go to set-pin screen
                  router.push('/settings/set-pin' as any);
                } else if (!val) {
                  Alert.alert(
                    'Отключить блокировку?',
                    'Приложение больше не будет запрашивать PIN.',
                    [
                      { text: 'Отмена', style: 'cancel' },
                      { text: 'Отключить', style: 'destructive', onPress: () => {
                        setSetting('appLock', false);
                        setSetting('pinCode', null);
                        setSetting('biometricLock', false);
                      }},
                    ]
                  );
                } else {
                  setSetting('appLock', val);
                }
              }}
              trackColor={{ true: colors.primary, false: colors.border }}
            />
          </View>

          {/* Set / Change PIN */}
          {appLock && pinCode && (
            <>
              <Divider marginLeft={16} />
              <Pressable style={styles.row} onPress={() => router.push('/settings/set-pin' as any)}>
                <View style={styles.switchInfo}>
                  <Text style={[styles.rowTitle, { color: colors.text }]}>Изменить PIN-код</Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
              </Pressable>
            </>
          )}

          {/* Biometrics — only show if device supports it and appLock is on */}
          {appLock && pinCode && hasBiometric && (
            <>
              <Divider marginLeft={16} />
              <View style={styles.switchRow}>
                <View style={styles.switchInfo}>
                  <Text style={[styles.rowTitle, { color: colors.text }]}>Отпечаток / Face ID</Text>
                  <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>
                    Быстрая разблокировка вместо PIN
                  </Text>
                </View>
                <Switch
                  value={biometricLock}
                  onValueChange={(val) => setSetting('biometricLock', val)}
                  trackColor={{ true: colors.primary, false: colors.border }}
                />
              </View>
            </>
          )}
        </View>

        <Text style={[styles.sectionTitle, { color: colors.primary }]}>ДАННЫЕ</Text>
        <View style={[styles.card, { backgroundColor: colors.surface }]}>
          <Pressable style={styles.row} onPress={() => platformAlert('Экспорт данных', 'Функция появится в ближайших обновлениях.')}>
            <View style={styles.switchInfo}>
              <Text style={[styles.rowTitle, { color: colors.text }]}>Экспорт данных</Text>
              <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>Скачать копию ваших данных</Text>
            </View>
            <View style={styles.rowRight}>
              <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
            </View>
          </Pressable>
          <Divider marginLeft={16} />
          <Pressable style={styles.row} onPress={() => {
            platformAlert('Удалить аккаунт', 'Действие необратимо.');
          }}>
            <View style={styles.switchInfo}>
              <Text style={[styles.rowTitle, { color: '#EF4444' }]}>Удалить аккаунт</Text>
              <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>Полное удаление аккаунта</Text>
            </View>
            <View style={styles.rowRight}>
              <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
            </View>
          </Pressable>
        </View>
      </ScrollView>
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 50,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'absolute',
    left: 8,
    top: 50,
    zIndex: 1,
  },
  backText: {
    fontSize: 16,
  },
  title: {
    flex: 1,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '600',
  },
  content: {
    padding: 16,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
    marginLeft: 16,
    marginTop: 24,
  },
  card: {
    borderRadius: 12,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowTitle: {
    fontSize: 16,
  },
  rowValue: {
    fontSize: 16,
  },
  soonBadge: {
    fontSize: 10,
    fontWeight: '700',
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 1,
    overflow: 'hidden',
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
  },
  switchInfo: {
    flex: 1,
    marginRight: 12,
  },
  rowDescription: {
    fontSize: 13,
    marginTop: 2,
  },
  footerText: {
    fontSize: 13,
    marginTop: 8,
    marginLeft: 16,
    marginRight: 16,
    lineHeight: 18,
  }
});
