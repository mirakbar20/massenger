import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { platformAlert } from '@/lib/platformAlert';
import { supabase } from '@/lib/supabase';
import { registerCurrentSession } from '@/lib/sessionRegistry';

interface SessionRow {
  id: string;
  device_info: string | null;
  user_agent: string | null;
  created_at: string;
  last_active_at: string;
}

function formatWhen(value?: string | null): string {
  if (!value) return 'неизвестно';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'неизвестно';
  const diffMinutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (diffMinutes < 1) return 'только что';
  if (diffMinutes < 60) return `${diffMinutes} мин назад`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} ч назад`;
  return date.toLocaleString();
}

export default function SessionsScreen() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const currentId = await registerCurrentSession();
      setCurrentSessionId(currentId);

      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.user) {
        setSessions([]);
        setLoadError('Не удалось получить текущую сессию.');
        return;
      }

      setEmail(session.user.email || '');

      const { data, error } = await supabase
        .from('user_sessions')
        .select('id, device_info, user_agent, created_at, last_active_at')
        .eq('user_id', session.user.id)
        .is('revoked_at', null)
        .order('last_active_at', { ascending: false });

      if (error) throw error;
      setSessions((data || []) as SessionRow[]);
    } catch (error: any) {
      setLoadError(error?.message || 'Не удалось загрузить список устройств.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const currentSession = sessions.find((item) => item.id === currentSessionId);
  const otherSessions = sessions.filter((item) => item.id !== currentSessionId);

  const revokeOthers = () => {
    if (otherSessions.length === 0 || busy) return;
    if (!currentSessionId) {
      platformAlert(
        'Не удалось определить устройство',
        'Список сессий загрузился без идентификатора текущего устройства. Обновите экран и попробуйте снова.'
      );
      return;
    }
    platformAlert(
      'Завершить другие сессии?',
      'На других устройствах потребуется войти заново. Текущее устройство останется в аккаунте.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Завершить',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              // Revoke Supabase refresh tokens for every other device.
              const { error } = await supabase.auth.signOut({ scope: 'others' });
              if (error) throw error;

              // Mirror the revocation in user_sessions so the list is truthful.
              // rpc() resolves with an error object instead of throwing, so a
              // stale row must be counted explicitly.
              let failedRows = 0;
              for (const item of otherSessions) {
                const { error: revokeError } = await supabase.rpc('revoke_session', {
                  _session_id: item.id,
                });
                if (revokeError) failedRows += 1;
              }

              await loadSessions();
              if (failedRows > 0) {
                platformAlert(
                  'Частично готово',
                  `Refresh-токены завершены, но ${failedRows} записей не удалось отметить в списке устройств. Обновите экран позже.`
                );
              } else {
                platformAlert('Готово', 'Все остальные сессии завершены.');
              }
            } catch (error: any) {
              platformAlert(
                'Ошибка',
                error?.message || 'Не удалось завершить другие сессии.'
              );
            } finally {
              setBusy(false);
            }
          },
        },
      ]
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.header,
          {
            backgroundColor: colors.surface,
            borderBottomColor: colors.border,
            paddingTop: insets.top + 8,
          },
        ]}
      >
        <Pressable onPress={() => router.back()} style={styles.backButton} hitSlop={12}>
          <Ionicons name="chevron-back" size={28} color={colors.primary} />
          <Text style={[styles.backText, { color: colors.primary }]}>Назад</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>Активные сессии</Text>
        <View style={styles.headerSpacer} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={[styles.sectionTitle, { color: colors.primary }]}>
            ЭТО УСТРОЙСТВО
          </Text>

          <View
            style={[
              styles.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={[styles.deviceIcon, { backgroundColor: colors.primary + '20' }]}>
              <Ionicons
                name={Platform.OS === 'web' ? 'globe-outline' : 'phone-portrait-outline'}
                size={24}
                color={colors.primary}
              />
            </View>
            <View style={styles.info}>
              <Text style={[styles.deviceName, { color: colors.text }]}>
                {currentSession?.device_info ||
                  (Platform.OS === 'web' ? 'Web-браузер' : 'Мобильное устройство')}
              </Text>
              <Text style={[styles.deviceMeta, { color: colors.textSecondary }]}>
                {email || 'Текущий аккаунт'}
              </Text>
              <Text style={[styles.deviceMeta, { color: colors.textTertiary }]}>
                {currentSession
                  ? `Активно: ${formatWhen(currentSession.last_active_at)}`
                  : currentSessionId
                    ? 'Сессия не найдена в списке'
                    : 'Регистрируем устройство…'}
              </Text>
            </View>
            <View style={[styles.currentBadge, { backgroundColor: '#00B89420' }]}>
              <Text style={[styles.currentText, { color: '#00B894' }]}>Текущая</Text>
            </View>
          </View>

          <Text style={[styles.sectionTitle, { color: colors.primary }]}>
            ДРУГИЕ УСТРОЙСТВА{otherSessions.length > 0 ? ` (${otherSessions.length})` : ''}
          </Text>

          {otherSessions.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: colors.surface }]}>
              <Ionicons name="shield-checkmark-outline" size={24} color={colors.textSecondary} />
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                Других активных устройств нет.
              </Text>
            </View>
          ) : (
            <View style={[styles.listCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              {otherSessions.map((item, index) => (
                <View
                  key={item.id}
                  style={[
                    styles.sessionRow,
                    index > 0 && { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth },
                  ]}
                >
                  <View style={[styles.deviceIcon, { backgroundColor: colors.surfaceSecondary }]}>
                    <Ionicons
                      name={
                        (item.device_info || '').toLowerCase().includes('web')
                          ? 'globe-outline'
                          : 'phone-portrait-outline'
                      }
                      size={22}
                      color={colors.textSecondary}
                    />
                  </View>
                  <View style={styles.info}>
                    <Text style={[styles.deviceName, { color: colors.text }]}>
                      {item.device_info || 'Неизвестное устройство'}
                    </Text>
                    <Text
                      style={[styles.deviceMeta, { color: colors.textSecondary }]}
                      numberOfLines={1}
                    >
                      {item.user_agent || 'Без описания'}
                    </Text>
                    <Text style={[styles.deviceMeta, { color: colors.textTertiary }]}>
                      Активно: {formatWhen(item.last_active_at)}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          )}

          {loadError ? (
            <View style={[styles.notice, { backgroundColor: colors.surfaceSecondary }]}>
              <Ionicons name="alert-circle-outline" size={20} color="#E17055" />
              <Text style={[styles.noticeText, { color: colors.textSecondary }]}>{loadError}</Text>
            </View>
          ) : (
            <View style={[styles.notice, { backgroundColor: colors.surfaceSecondary }]}>
              <Ionicons name="information-circle-outline" size={20} color={colors.textSecondary} />
              <Text style={[styles.noticeText, { color: colors.textSecondary }]}>
                Список хранится в защищённой таблице сессий. Завершение других сессий
                отзывает их токены Supabase, поэтому потребуется повторный вход.
              </Text>
            </View>
          )}

          <Pressable
            style={[
              styles.revokeButton,
              { borderColor: otherSessions.length === 0 ? colors.border : '#E17055' },
              (busy || otherSessions.length === 0) && { opacity: 0.5 },
            ]}
            onPress={revokeOthers}
            disabled={busy || otherSessions.length === 0}
          >
            {busy ? (
              <ActivityIndicator color="#E17055" />
            ) : (
              <>
                <Ionicons
                  name="log-out-outline"
                  size={20}
                  color={otherSessions.length === 0 ? colors.textTertiary : '#E17055'}
                />
                <Text
                  style={[
                    styles.revokeText,
                    { color: otherSessions.length === 0 ? colors.textTertiary : '#E17055' },
                  ]}
                >
                  Завершить все остальные сессии
                </Text>
              </>
            )}
          </Pressable>

          <Pressable onPress={() => void loadSessions()} style={styles.refreshButton} disabled={busy}>
            <Ionicons name="refresh-outline" size={18} color={colors.primary} />
            <Text style={[styles.refreshText, { color: colors.primary }]}>Обновить список</Text>
          </Pressable>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Layout.spacing.lg,
    paddingBottom: Layout.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.xs,
    minWidth: 76,
  },
  backText: { fontSize: Layout.fontSize.md },
  title: { fontSize: Layout.fontSize.lg, fontWeight: Layout.fontWeight.semibold },
  headerSpacer: { minWidth: 76 },
  content: {
    padding: Layout.spacing.lg,
    gap: Layout.spacing.lg,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: {
    fontSize: Layout.fontSize.sm,
    fontWeight: Layout.fontWeight.semibold,
    letterSpacing: 0.5,
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.card,
    padding: Layout.spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
  },
  listCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.card,
    overflow: 'hidden',
  },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Layout.spacing.md,
  },
  deviceIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Layout.spacing.md,
  },
  info: { flex: 1 },
  deviceName: { fontSize: Layout.fontSize.md, fontWeight: Layout.fontWeight.semibold },
  deviceMeta: { fontSize: Layout.fontSize.sm, marginTop: Layout.spacing.xs },
  currentBadge: {
    paddingHorizontal: Layout.spacing.sm,
    paddingVertical: Layout.spacing.xs,
    borderRadius: Layout.radius.chip,
  },
  currentText: { fontSize: 11, fontWeight: Layout.fontWeight.semibold },
  emptyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
    padding: Layout.spacing.lg,
    borderRadius: Layout.radius.card,
  },
  emptyText: { fontSize: Layout.fontSize.sm },
  notice: {
    flexDirection: 'row',
    gap: Layout.spacing.sm,
    padding: Layout.spacing.md,
    borderRadius: Layout.radius.md,
  },
  noticeText: { flex: 1, fontSize: Layout.fontSize.sm, lineHeight: 20 },
  revokeButton: {
    minHeight: 48,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.button,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: Layout.spacing.sm,
  },
  revokeText: { fontSize: Layout.fontSize.md, fontWeight: Layout.fontWeight.semibold },
  refreshButton: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 8,
  },
  refreshText: { fontSize: Layout.fontSize.sm, fontWeight: Layout.fontWeight.medium },
});
