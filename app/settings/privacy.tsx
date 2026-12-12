import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Switch, ScrollView, Pressable, Alert, Platform } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { useAuthStore } from '@/store/useAuthStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { Divider } from '@/components/ui';
import { platformAlert } from '@/lib/platformAlert';
import * as LocalAuthentication from 'expo-local-authentication';
import { clearPin } from '@/lib/pinStorage';
import * as Clipboard from 'expo-clipboard';
import { supabase } from '@/lib/supabase';
import { formatKeyBackupDate, getKeyBackupInfo, type KeyBackupInfo } from '@/lib/keyBackup';

export default function PrivacySettingsScreen() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { profile, user, updateProfile, signOut } = useAuthStore();
  const { appLock, biometricLock, hasPinCode, setSetting } = useSettingsStore();
  
  const [lastSeen, setLastSeen] = useState<'all' | 'contacts' | 'none'>(profile?.privacySettings?.lastSeen || 'all');
  const [whoCanMessage, setWhoCanMessage] = useState<'all' | 'contacts' | 'none'>(profile?.privacySettings?.whoCanMessage || 'all');
  const [groupInvites, setGroupInvites] = useState<'all' | 'contacts' | 'none'>(profile?.privacySettings?.groupInvites || 'all');
  const [whoCanCall, setWhoCanCall] = useState<'all' | 'contacts' | 'none'>(profile?.privacySettings?.whoCanCall || 'all');
  const [hasBiometric, setHasBiometric] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [keyBackupInfo, setKeyBackupInfo] = useState<KeyBackupInfo | null>(null);
  const [keyBackupStatus, setKeyBackupStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    (async () => {
      const has = await LocalAuthentication.hasHardwareAsync();
      const enrolled = await LocalAuthentication.isEnrolledAsync();
      setHasBiometric(has && enrolled);
    })();
  }, []);

  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setKeyBackupInfo(null);
      setKeyBackupStatus('ready');
      return () => { active = false; };
    }
    setKeyBackupInfo(null);
    setKeyBackupStatus('loading');
    getKeyBackupInfo(user.id)
      .then((info) => {
        if (!active) return;
        setKeyBackupInfo(info);
        setKeyBackupStatus('ready');
      })
      .catch(() => {
        if (active) {
          setKeyBackupInfo(null);
          setKeyBackupStatus('error');
        }
      });
    return () => { active = false; };
  }, [user?.id]);

  const keyBackupDescription =
    keyBackupStatus === 'loading'
      ? 'Проверяем состояние…'
      : keyBackupStatus === 'error'
        ? 'Не удалось проверить состояние'
        : keyBackupInfo
          ? `Создана: ${formatKeyBackupDate(keyBackupInfo.updatedAt) || 'дата неизвестна'}`
          : 'Не создана — восстановление на новом устройстве недоступно';

  const handleExportData = async () => {
    if (!user || isExporting) return;
    setIsExporting(true);
    try {
      const [{ data: ownProfile, error: profileError }, { data: memberships, error: membershipError }, { data: privateProfile }] = await Promise.all([
        supabase.from('profiles').select('id,username,full_name,avatar_url,bio,updated_at').eq('id', user.id).maybeSingle(),
        supabase.from('chat_participants').select('chat_id').eq('user_id', user.id),
        supabase.rpc('get_my_private_profile'),
      ]);
      if (profileError) throw profileError;
      if (membershipError) throw membershipError;
      const privateRow = Array.isArray(privateProfile) ? privateProfile[0] : privateProfile;

      const chatIds = (memberships || []).map((item) => item.chat_id);
      const [{ data: chats, error: chatsError }, { data: messages, error: messagesError }] = chatIds.length > 0
        ? await Promise.all([
            supabase.from('chats').select('id,type,name,username,created_at').in('id', chatIds),
            supabase.from('messages').select('id,chat_id,sender_id,content,type,status,created_at,metadata').in('chat_id', chatIds).order('created_at', { ascending: true }),
          ])
        : [{ data: [], error: null }, { data: [], error: null }];
      if (chatsError) throw chatsError;
      if (messagesError) throw messagesError;

      const [workspaceData, reportData, sessionData] = await Promise.all([
        supabase
          .from('workspace_members')
          .select('role, joined_at, workspaces(id, name, slug)')
          .eq('user_id', user.id),
        supabase
          .from('user_reports')
          .select('id, reported_user_id, chat_id, message_id, reason, details, status, created_at')
          .eq('reporter_id', user.id),
        supabase
          .from('user_sessions')
          .select('*')
          .eq('user_id', user.id),
      ]);

      const json = JSON.stringify({
        exportedAt: new Date().toISOString(),
        account: {
          id: user.id,
          email: user.email || null,
          legalConsent: user.user_metadata?.legal_consent ?? null,
        },
        profile: {
          ...(ownProfile || {}),
          phone: privateRow?.phone ?? null,
          birthday: privateRow?.birthday ?? null,
        },
        chats: chats || [],
        messages: messages || [],
        workspaces: workspaceData.data || [],
        reports: reportData.data || [],
        sessions: sessionData.data || [],
      }, null, 2);

      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `messenger-export-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
      } else {
        await Clipboard.setStringAsync(json);
      }
      platformAlert('Экспорт готов', Platform.OS === 'web' ? 'JSON-файл скачан.' : 'JSON скопирован в буфер обмена.');
    } catch (error: any) {
      platformAlert('Ошибка экспорта', error?.message || 'Не удалось собрать данные аккаунта.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleDeleteAccount = () => {
    platformAlert('Удалить аккаунт?', 'Все ваши данные будут удалены навсегда. Действие нельзя отменить.', [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Удалить',
        style: 'destructive',
        onPress: async () => {
          try {
            const { error } = await supabase.functions.invoke('delete-account');
            if (error) throw error;
            await signOut();
            platformAlert('Аккаунт удалён', 'Все серверные данные аккаунта удалены.');
          } catch (error: any) {
            platformAlert('Ошибка удаления', error?.message || 'Не удалось удалить аккаунт.');
          }
        },
      },
    ]);
  };

  const savePrivacy = async (patch: {
    lastSeen?: 'all' | 'contacts' | 'none';
    groupInvites?: 'all' | 'contacts' | 'none';
    whoCanMessage?: 'all' | 'contacts' | 'none';
    whoCanCall?: 'all' | 'contacts' | 'none';
  }) => {
    const ok = await updateProfile({
      privacySettings: {
        lastSeen: patch.lastSeen ?? lastSeen,
        groupInvites: patch.groupInvites ?? groupInvites,
        whoCanMessage: patch.whoCanMessage ?? whoCanMessage,
        whoCanCall: patch.whoCanCall ?? whoCanCall,
        readReceipts: profile?.privacySettings?.readReceipts ?? true,
      },
    });
    if (!ok) {
      platformAlert('Не удалось сохранить', 'Настройка приватности не применилась на сервере. Попробуйте ещё раз.');
    }
    return ok;
  };

  const handleSelectLastSeen = async (value: 'all' | 'contacts' | 'none') => {
    if (await savePrivacy({ lastSeen: value })) setLastSeen(value);
  };

  const handleSelectWhoCanMessage = async (value: 'all' | 'contacts' | 'none') => {
    if (await savePrivacy({ whoCanMessage: value })) setWhoCanMessage(value);
  };

  const handleSelectGroupInvites = async (value: 'all' | 'contacts' | 'none') => {
    if (await savePrivacy({ groupInvites: value })) setGroupInvites(value);
  };

  const handleSelectWhoCanCall = async (value: 'all' | 'contacts' | 'none') => {
    if (await savePrivacy({ whoCanCall: value })) setWhoCanCall(value);
  };

  // Expandable option row: tap to open the list of values, tap a value to save
  const [expandedRow, setExpandedRow] = useState<string | null>(null);

  const OptionRow = ({ title, value, options, onSelect }: {
    title: string;
    value: string;
    options: Record<string, string>;
    onSelect: (v: any) => void;
  }) => {
    const isExpanded = expandedRow === title;
    return (
      <View>
        <Pressable
          style={styles.row}
          onPress={() => setExpandedRow(isExpanded ? null : title)}
        >
          <Text style={[styles.rowTitle, { color: colors.text }]}>{title}</Text>
          <View style={styles.rowRight}>
            <Text style={[styles.rowValue, { color: colors.primary }]}>
              {options[value]}
            </Text>
            <Ionicons
              name={isExpanded ? 'chevron-down' : 'chevron-forward'}
              size={20}
              color={colors.textSecondary}
            />
          </View>
        </Pressable>
        {isExpanded && Object.entries(options).map(([key, label]) => (
          <Pressable
            key={key}
            style={[styles.optionChoice, key === value && { backgroundColor: colors.primary + '15' }]}
            onPress={() => {
              onSelect(key);
              setExpandedRow(null);
            }}
          >
            <Text style={[styles.optionChoiceText, { color: key === value ? colors.primary : colors.text }]}>
              {label}
            </Text>
            {key === value && (
              <Ionicons name="checkmark" size={20} color={colors.primary} />
            )}
          </Pressable>
        ))}
      </View>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border, paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={12}>
          <Ionicons name="chevron-back" size={28} color={colors.primary} />
          <Text style={[styles.backText, { color: colors.primary }]}>Назад</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>Конфиденциальность</Text>
        <View style={styles.headerRightPlaceholder} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.sectionTitle, { color: colors.primary }]}>ВИДИМОСТЬ</Text>
        <View style={[styles.card, { backgroundColor: colors.surface }]}>
          <OptionRow
            title="Последняя активность"
            value={lastSeen}
            options={{ 'all': 'Все', 'contacts': 'Мои контакты', 'none': 'Никто' }}
            onSelect={handleSelectLastSeen}
          />
          <OptionRow
            title="Кто может писать"
            value={whoCanMessage}
            options={{ 'all': 'Все', 'contacts': 'Мои контакты', 'none': 'Никто' }}
            onSelect={handleSelectWhoCanMessage}
          />
          <OptionRow
            title="Кто может добавлять в группы"
            value={groupInvites}
            options={{ 'all': 'Все', 'contacts': 'Мои контакты', 'none': 'Никто' }}
            onSelect={handleSelectGroupInvites}
          />
          <OptionRow
            title="Кто может звонить"
            value={whoCanCall}
            options={{ 'all': 'Все', 'contacts': 'Мои контакты', 'none': 'Никто' }}
            onSelect={handleSelectWhoCanCall}
          />
        </View>

        <Text style={[styles.sectionTitle, { color: colors.primary }]}>БЕЗОПАСНОСТЬ</Text>
        <View style={[styles.card, { backgroundColor: colors.surface }]}>
          <Pressable style={styles.row} onPress={() => router.push('/settings/two-factor' as any)}>
            <View style={styles.switchInfo}>
              <Text style={[styles.rowTitle, { color: colors.text }]}>Двухфакторная аутентификация</Text>
              <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>Дополнительная защита аккаунта</Text>
            </View>
            <View style={styles.rowRight}>
              <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
            </View>
          </Pressable>
          <Divider marginLeft={16} />
          <Pressable style={styles.row} onPress={() => router.push('/settings/key-backup' as any)}>
            <View style={styles.switchInfo}>
              <Text style={[styles.rowTitle, { color: colors.text }]}>Резервная копия ключей</Text>
              <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>
                {keyBackupDescription}
              </Text>
            </View>
            <View style={styles.rowRight}>
              {keyBackupStatus === 'ready' && keyBackupInfo ? (
                <Ionicons name="checkmark-circle" size={18} color="#00B894" />
              ) : null}
              <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
            </View>
          </Pressable>
          <Divider marginLeft={16} />
          <Pressable style={styles.row} onPress={() => router.push('/settings/blocked' as any)}>
            <View style={styles.switchInfo}>
              <Text style={[styles.rowTitle, { color: colors.text }]}>Заблокированные пользователи</Text>
              <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>Управление блокировками</Text>
            </View>
            <View style={styles.rowRight}>
              <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
            </View>
          </Pressable>
          <Divider marginLeft={16} />
          <Pressable style={styles.row} onPress={() => router.push('/settings/reports' as any)}>
            <View style={styles.switchInfo}>
              <Text style={[styles.rowTitle, { color: colors.text }]}>Мои жалобы</Text>
              <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>Статусы отправленных жалоб</Text>
            </View>
            <View style={styles.rowRight}>
              <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
            </View>
          </Pressable>
          <Divider marginLeft={16} />
          <Pressable style={styles.row} onPress={() => router.push('/settings/sessions' as any)}>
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
                {hasPinCode ? 'Приложение будет запрашивать PIN при открытии' : 'Сначала установите PIN-код'}
              </Text>
            </View>
            <Switch
              value={appLock}
              onValueChange={(val) => {
                if (val && !hasPinCode) {
                  // No PIN set yet → go to set-pin screen
                  router.push('/settings/set-pin' as any);
                } else if (!val) {
                  platformAlert(
                    'Отключить блокировку?',
                    'Приложение больше не будет запрашивать PIN.',
                    [
                      { text: 'Отмена', style: 'cancel' },
                      { text: 'Отключить', style: 'destructive', onPress: () => {
                        setSetting('appLock', false);
                        setSetting('hasPinCode', false);
                        setSetting('biometricLock', false);
                        clearPin();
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
          {appLock && hasPinCode && (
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
          {appLock && hasPinCode && hasBiometric && (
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
          <Pressable style={styles.row} onPress={handleExportData} disabled={isExporting}>
            <View style={styles.switchInfo}>
              <Text style={[styles.rowTitle, { color: colors.text }]}>Экспорт данных</Text>
              <Text style={[styles.rowDescription, { color: colors.textSecondary }]}>Скачать копию ваших данных</Text>
            </View>
            <View style={styles.rowRight}>
              <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
            </View>
          </Pressable>
          <Divider marginLeft={16} />
          <Pressable style={styles.row} onPress={handleDeleteAccount}>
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
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 70,
  },
  backText: {
    fontSize: 16,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
    textAlign: 'center',
  },
  headerRightPlaceholder: {
    minWidth: 70,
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
    borderRadius: 14,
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
  optionChoice: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 32,
  },
  optionChoiceText: {
    fontSize: 15,
  },
  footerText: {
    fontSize: 13,
    marginTop: 8,
    marginLeft: 16,
    marginRight: 16,
    lineHeight: 18,
  }
});
