import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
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
import { AppButton, AppTextInput } from '@/components/ui';
import { platformAlert } from '@/lib/platformAlert';
import { useAuthStore } from '@/store/useAuthStore';
import { getPrivateKey } from '@/lib/keyStorage';
import {
  KeyBackupError,
  MIN_KEY_BACKUP_PASSPHRASE_LENGTH,
  MIN_KEY_BACKUP_RESTORE_PASSPHRASE_LENGTH,
  createKeyBackup,
  deleteKeyBackup,
  formatKeyBackupDate,
  getKeyBackupInfo,
  restoreKeyBackup,
  type KeyBackupInfo,
} from '@/lib/keyBackup';

type BusyAction = 'create' | 'restore' | 'delete' | null;

interface Notice {
  kind: 'success' | 'warning' | 'error';
  text: string;
}

function isKeyBackupError(error: unknown): error is KeyBackupError {
  return error instanceof KeyBackupError;
}

function describeKeyBackupError(error: unknown, fallback: string): string {
  if (isKeyBackupError(error)) {
    switch (error.code) {
      case 'INVALID_PASSPHRASE':
        return 'Пароль слишком короткий или слишком простой.';
      case 'NO_LOCAL_KEY':
        return 'На этом устройстве ещё нет ключа шифрования. Откройте любой чат, чтобы приложение создало ключ, и повторите попытку.';
      case 'NOT_FOUND':
        return 'Резервная копия не найдена. Возможно, она была удалена с другого устройства.';
      case 'WRONG_PASSPHRASE':
        return 'Неверный пароль или повреждённая резервная копия. Проверьте пароль и попробуйте ещё раз.';
      case 'LOCAL_KEY_EXISTS':
        return 'На устройстве уже есть ключ шифрования. Подтвердите замену, чтобы восстановить резервную копию.';
      case 'SERVER_KEY_CHANGED':
        return 'На сервере уже опубликован другой ключ. Восстановление остановлено, чтобы не откатить ключ безопасности.';
      case 'INVALID_BACKUP':
        return 'Резервная копия повреждена или имеет неизвестный формат.';
      case 'UNSUPPORTED_VERSION':
        return 'Резервная копия создана более новой версией приложения. Обновите приложение.';
      case 'UNSUPPORTED':
        return 'Шифрование недоступно на этом устройстве: браузер или система не поддерживает WebCrypto.';
      case 'BACKUP_UNAVAILABLE':
        return 'Сервер пока не поддерживает резервное копирование ключей. Попробуйте позже.';
      case 'FORBIDDEN':
        return 'Нет доступа к резервной копии. Войдите в аккаунт заново.';
      default:
        return fallback;
    }
  }
  return fallback;
}

function formatIterations(value: number): string {
  return String(Math.max(0, Math.round(value))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

export default function KeyBackupScreen() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const user = useAuthStore((state) => state.user);

  const [loading, setLoading] = useState(true);
  const [backup, setBackup] = useState<KeyBackupInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasLocalKey, setHasLocalKey] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [busy, setBusy] = useState<BusyAction>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const loadState = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [info, privateKey] = await Promise.all([
        getKeyBackupInfo(user.id),
        getPrivateKey(user.id),
      ]);
      setBackup(info);
      setHasLocalKey(Boolean(privateKey));
    } catch (error) {
      setBackup(null);
      setLoadError(
        describeKeyBackupError(
          error,
          'Не удалось проверить состояние резервной копии. Проверьте подключение к сети.',
        ),
      );
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const performCreate = async () => {
    if (!user?.id) return;
    setBusy('create');
    setNotice(null);
    try {
      await createKeyBackup(user.id, passphrase);
      setPassphrase('');
      setConfirmPassphrase('');
      await loadState();
      setNotice({
        kind: 'success',
        text: 'Резервная копия создана. Сохраните пароль в надёжном месте — восстановить его невозможно.',
      });
    } catch (error) {
      setNotice({
        kind: 'error',
        text: describeKeyBackupError(error, 'Не удалось создать резервную копию.'),
      });
    } finally {
      setBusy(null);
    }
  };

  const handleCreate = () => {
    if (!user?.id) return;
    if (passphrase.length < MIN_KEY_BACKUP_PASSPHRASE_LENGTH) {
      setNotice({
        kind: 'error',
        text: `Пароль должен содержать минимум ${MIN_KEY_BACKUP_PASSPHRASE_LENGTH} символов.`,
      });
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setNotice({ kind: 'error', text: 'Пароли не совпадают.' });
      return;
    }
    if (backup) {
      platformAlert(
        'Заменить резервную копию?',
        'Старая копия будет перезаписана. Пароль от неё больше не понадобится, а восстановить старую копию будет невозможно.',
        [
          { text: 'Отмена', style: 'cancel' },
          { text: 'Заменить', style: 'destructive', onPress: () => { void performCreate(); } },
        ],
      );
      return;
    }
    void performCreate();
  };

  const performRestore = async (overwrite: boolean, allowServerKeyReplacement = false) => {
    if (!user?.id) return;
    setBusy('restore');
    setNotice(null);
    try {
      const result = await restoreKeyBackup(user.id, restorePassphrase, {
        overwrite,
        allowServerKeyReplacement,
      });
      setRestorePassphrase('');
      await loadState();
      if (result.publicKeyStatus === 'sync_failed') {
        setNotice({
          kind: 'warning',
          text: 'Ключ восстановлен на этом устройстве, но не удалось обновить публичный ключ на сервере. Повторите восстановление, иначе новые сообщения могут быть недоступны.',
        });
      } else if (result.publicKeyStatus === 'updated') {
        setNotice({
          kind: 'success',
          text: 'Ключ восстановлен. Публичный ключ на сервере обновлён и снова соответствует восстановленному ключу.',
        });
      } else {
        setNotice({ kind: 'success', text: 'Ключ восстановлен на этом устройстве.' });
      }
    } catch (error) {
      if (isKeyBackupError(error) && error.code === 'LOCAL_KEY_EXISTS') {
        platformAlert(
          'Заменить ключ на устройстве?',
          'На этом устройстве уже есть ключ шифрования. Если заменить его резервной копией, сообщения, зашифрованные текущим ключом, могут стать нечитаемыми. Продолжить?',
          [
            { text: 'Отмена', style: 'cancel' },
            { text: 'Восстановить', style: 'destructive', onPress: () => { void performRestore(true); } },
          ],
        );
        return;
      }
      if (isKeyBackupError(error) && error.code === 'SERVER_KEY_CHANGED') {
        platformAlert(
          'Ключ на сервере отличается',
          'Сервер уже публикует другой ключ шифрования. Если заменить его ключом из резервной копии, сообщения, отправленные после ротации ключа, могут стать нечитаемыми. Заменять серверный ключ?',
          [
            { text: 'Отмена', style: 'cancel' },
            {
              text: 'Заменить серверный ключ',
              style: 'destructive',
              onPress: () => { void performRestore(overwrite, true); },
            },
          ],
        );
        return;
      }
      setNotice({
        kind: 'error',
        text: describeKeyBackupError(error, 'Не удалось восстановить ключ из резервной копии.'),
      });
    } finally {
      setBusy(null);
    }
  };

  const handleRestore = () => {
    if (!user?.id) return;
    if (restorePassphrase.length < MIN_KEY_BACKUP_RESTORE_PASSPHRASE_LENGTH) {
      setNotice({
        kind: 'error',
        text: `Пароль должен содержать минимум ${MIN_KEY_BACKUP_RESTORE_PASSPHRASE_LENGTH} символов.`,
      });
      return;
    }
    if (hasLocalKey) {
      platformAlert(
        'Заменить ключ на устройстве?',
        'На этом устройстве уже есть ключ шифрования. Если заменить его резервной копией, сообщения, зашифрованные текущим ключом, могут стать нечитаемыми. Продолжить?',
        [
          { text: 'Отмена', style: 'cancel' },
          { text: 'Восстановить', style: 'destructive', onPress: () => { void performRestore(true); } },
        ],
      );
      return;
    }
    void performRestore(false);
  };

  const performDelete = async () => {
    if (!user?.id) return;
    setBusy('delete');
    setNotice(null);
    try {
      await deleteKeyBackup(user.id);
      await loadState();
      setNotice({
        kind: 'success',
        text: 'Резервная копия удалена. Локальный ключ на этом устройстве остался.',
      });
    } catch (error) {
      setNotice({
        kind: 'error',
        text: describeKeyBackupError(error, 'Не удалось удалить резервную копию.'),
      });
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = () => {
    platformAlert(
      'Удалить резервную копию?',
      'Локальный ключ на этом устройстве останется, но восстановить ключ на новом устройстве будет невозможно. Действие нельзя отменить.',
      [
        { text: 'Отмена', style: 'cancel' },
        { text: 'Удалить', style: 'destructive', onPress: () => { void performDelete(); } },
      ],
    );
  };

  const createTooShort = passphrase.length > 0 && passphrase.length < MIN_KEY_BACKUP_PASSPHRASE_LENGTH;
  const createMismatch = confirmPassphrase.length > 0 && passphrase !== confirmPassphrase;
  const actionsDisabled = busy !== null;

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
        <Text style={[styles.title, { color: colors.text }]}>Резервная копия ключей</Text>
        <View style={styles.headerSpacer} />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
            Проверяем резервную копию…
          </Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {!user ? (
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={[styles.cardTitle, { color: colors.text }]}>Нужен вход в аккаунт</Text>
              <Text style={[styles.muted, { color: colors.textSecondary }]}>
                Резервная копия привязана к аккаунту. Войдите, чтобы управлять ею.
              </Text>
            </View>
          ) : loadError ? (
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={styles.statusRow}>
                <Ionicons name="alert-circle-outline" size={22} color="#E17055" />
                <Text style={[styles.cardTitle, { color: colors.text }]}>Состояние недоступно</Text>
              </View>
              <Text style={[styles.muted, { color: colors.textSecondary }]}>{loadError}</Text>
              <AppButton
                title="Повторить"
                icon="refresh-outline"
                variant="outline"
                onPress={() => { void loadState(); }}
                disabled={actionsDisabled}
              />
            </View>
          ) : (
            <>
              <View style={[styles.hero, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <View style={[styles.heroIcon, { backgroundColor: colors.primary + '20' }]}>
                  <Ionicons
                    name={backup ? 'shield-checkmark' : 'key-outline'}
                    size={32}
                    color={colors.primary}
                  />
                </View>
                <Text style={[styles.heroTitle, { color: colors.text }]}>
                  {backup ? 'Резервная копия создана' : 'Ключ не защищён резервной копией'}
                </Text>
                <Text style={[styles.heroText, { color: colors.textSecondary }]}>
                  {backup
                    ? 'Приватный ключ зашифрован вашим паролем и хранится на сервере. Расшифровать его можете только вы.'
                    : 'Создайте зашифрованную копию приватного ключа, чтобы восстановить шифрование переписки на новом устройстве.'}
                </Text>
              </View>

              {notice ? (
                <View
                  style={[
                    styles.notice,
                    {
                      backgroundColor:
                        notice.kind === 'error'
                          ? '#E1705515'
                          : notice.kind === 'warning'
                            ? '#F39C1215'
                            : '#00B89415',
                      borderColor:
                        notice.kind === 'error'
                          ? '#E17055'
                          : notice.kind === 'warning'
                            ? '#F39C12'
                            : '#00B894',
                    },
                  ]}
                >
                  <Ionicons
                    name={
                      notice.kind === 'error'
                        ? 'alert-circle'
                        : notice.kind === 'warning'
                          ? 'warning'
                          : 'checkmark-circle'
                    }
                    size={20}
                    color={
                      notice.kind === 'error'
                        ? '#E17055'
                        : notice.kind === 'warning'
                          ? '#B7791F'
                          : '#00B894'
                    }
                  />
                  <Text style={[styles.noticeText, { color: colors.text }]}>{notice.text}</Text>
                </View>
              ) : null}

              {backup ? (
                <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <View style={styles.statusRow}>
                    <Ionicons name="time-outline" size={22} color={colors.primary} />
                    <Text style={[styles.statusLabel, { color: colors.textSecondary }]}>
                      Последнее сохранение
                    </Text>
                  </View>
                  <Text style={[styles.statusValue, { color: colors.text }]}>
                    {formatKeyBackupDate(backup.updatedAt) || 'Дата неизвестна'}
                  </Text>
                  <Text style={[styles.muted, { color: colors.textSecondary }]}>
                    PBKDF2-SHA256 · {formatIterations(backup.kdfIterations)} итераций · версия {backup.version}
                  </Text>
                </View>
              ) : null}

              {hasLocalKey ? (
                <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <Text style={[styles.cardTitle, { color: colors.text }]}>
                    {backup ? 'Обновить резервную копию' : 'Создать резервную копию'}
                  </Text>
                  <Text style={[styles.muted, { color: colors.textSecondary }]}>
                    Придумайте отдельный пароль для резервной копии. Он не связан с паролем аккаунта, и приложение его не сохраняет.
                  </Text>

                  <View style={styles.formGap}>
                    <AppTextInput
                      label="Пароль резервной копии"
                      icon="lock-closed-outline"
                      isPassword
                      value={passphrase}
                      onChangeText={setPassphrase}
                      placeholder={`Минимум ${MIN_KEY_BACKUP_PASSPHRASE_LENGTH} символов`}
                      autoCapitalize="none"
                      autoCorrect={false}
                      textContentType="newPassword"
                      editable={!actionsDisabled}
                    />
                    <AppTextInput
                      label="Повторите пароль"
                      icon="lock-closed-outline"
                      isPassword
                      value={confirmPassphrase}
                      onChangeText={setConfirmPassphrase}
                      placeholder="Ещё раз"
                      autoCapitalize="none"
                      autoCorrect={false}
                      textContentType="newPassword"
                      editable={!actionsDisabled}
                    />
                  </View>

                  {createTooShort ? (
                    <Text style={styles.fieldHint}>
                      Пароль должен содержать минимум {MIN_KEY_BACKUP_PASSPHRASE_LENGTH} символов.
                    </Text>
                  ) : createMismatch ? (
                    <Text style={styles.fieldHint}>Пароли не совпадают.</Text>
                  ) : null}

                  <View style={[styles.warningBox, { borderColor: '#F39C12' }]}>
                    <Ionicons name="alert-circle-outline" size={20} color="#B7791F" />
                    <Text style={[styles.warningText, { color: colors.textSecondary }]}>
                      Пароль восстановить нельзя. Без него резервная копия бесполезна — сохраните его в надёжном месте.
                    </Text>
                  </View>

                  <AppButton
                    title={backup ? 'Обновить резервную копию' : 'Создать резервную копию'}
                    icon="shield-checkmark-outline"
                    onPress={handleCreate}
                    loading={busy === 'create'}
                    disabled={actionsDisabled || !hasLocalKey}
                  />
                  <Text style={[styles.mutedSmall, { color: colors.textSecondary }]}>
                    Шифрование выполняется на устройстве и может занять несколько секунд.
                  </Text>
                </View>
              ) : (
                <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <View style={styles.statusRow}>
                    <Ionicons name="alert-circle-outline" size={22} color="#B7791F" />
                    <Text style={[styles.cardTitle, { color: colors.text }]}>Локальный ключ не найден</Text>
                  </View>
                  <Text style={[styles.muted, { color: colors.textSecondary }]}>
                    На этом устройстве ещё нет ключа шифрования, поэтому создавать копию нечего. Откройте любой чат, чтобы приложение создало ключ, и вернитесь на этот экран.
                  </Text>
                </View>
              )}

              {backup ? (
                <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <Text style={[styles.cardTitle, { color: colors.text }]}>Восстановление на другом устройстве</Text>
                  <Text style={[styles.muted, { color: colors.textSecondary }]}>
                    Введите пароль, который вы задали при создании копии. Приватный ключ сохранится на этом устройстве, а публичный ключ на сервере будет приведён в соответствие с ним.
                  </Text>
                  <View style={styles.formGap}>
                    <AppTextInput
                      label="Пароль резервной копии"
                      icon="key-outline"
                      isPassword
                      value={restorePassphrase}
                      onChangeText={setRestorePassphrase}
                      placeholder={`Минимум ${MIN_KEY_BACKUP_RESTORE_PASSPHRASE_LENGTH} символов`}
                      autoCapitalize="none"
                      autoCorrect={false}
                      textContentType="password"
                      editable={!actionsDisabled}
                    />
                  </View>
                  <AppButton
                    title="Восстановить ключ"
                    icon="download-outline"
                    variant="outline"
                    onPress={handleRestore}
                    loading={busy === 'restore'}
                    disabled={actionsDisabled || restorePassphrase.length === 0}
                  />
                  {hasLocalKey ? (
                    <Text style={[styles.mutedSmall, { color: colors.textSecondary }]}>
                      На этом устройстве уже есть ключ. Приложение спросит подтверждение перед заменой, потому что старые сообщения могут стать нечитаемыми.
                    </Text>
                  ) : null}
                </View>
              ) : null}

              {backup ? (
                <Pressable
                  onPress={handleDelete}
                  disabled={actionsDisabled}
                  style={[styles.deleteButton, { borderColor: '#E17055' }, actionsDisabled && styles.disabled]}
                >
                  {busy === 'delete' ? (
                    <ActivityIndicator size="small" color="#E17055" />
                  ) : (
                    <Text style={[styles.deleteText, { color: '#E17055' }]}>Удалить резервную копию</Text>
                  )}
                </Pressable>
              ) : null}

              <Text style={[styles.footerText, { color: colors.textSecondary }]}>
                На сервере хранится только зашифрованный ключ, соль и вектор инициализации. Пароль никогда не отправляется и не записывается в журналы приложения.
              </Text>
            </>
          )}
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
  title: {
    flex: 1,
    fontSize: Layout.fontSize.lg,
    fontWeight: Layout.fontWeight.semibold,
    textAlign: 'center',
  },
  headerSpacer: { minWidth: 76 },
  content: {
    padding: Layout.spacing.lg,
    gap: Layout.spacing.lg,
    maxWidth: 560,
    width: '100%',
    alignSelf: 'center',
    paddingBottom: Layout.spacing['3xl'],
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Layout.spacing.md,
  },
  loadingText: { fontSize: Layout.fontSize.sm },
  hero: {
    alignItems: 'center',
    padding: Layout.spacing['2xl'],
    borderRadius: Layout.radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
  },
  heroIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Layout.spacing.md,
  },
  heroTitle: {
    fontSize: Layout.fontSize.xl,
    fontWeight: Layout.fontWeight.bold,
    textAlign: 'center',
  },
  heroText: {
    textAlign: 'center',
    lineHeight: 21,
    marginTop: Layout.spacing.sm,
  },
  card: {
    padding: Layout.spacing.lg,
    borderRadius: Layout.radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardTitle: {
    fontSize: Layout.fontSize.md,
    fontWeight: Layout.fontWeight.semibold,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
  },
  statusLabel: { fontSize: Layout.fontSize.sm },
  statusValue: {
    fontSize: Layout.fontSize.xl,
    fontWeight: Layout.fontWeight.semibold,
    marginTop: Layout.spacing.sm,
  },
  muted: {
    fontSize: Layout.fontSize.sm,
    lineHeight: 20,
    marginTop: Layout.spacing.sm,
  },
  mutedSmall: {
    fontSize: Layout.fontSize.xs,
    lineHeight: 16,
    marginTop: Layout.spacing.sm,
  },
  formGap: {
    gap: Layout.spacing.md,
    marginTop: Layout.spacing.lg,
    marginBottom: Layout.spacing.lg,
  },
  fieldHint: {
    color: '#E17055',
    fontSize: Layout.fontSize.xs,
    marginTop: -Layout.spacing.sm,
    marginBottom: Layout.spacing.md,
  },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Layout.spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.md,
    padding: Layout.spacing.md,
    marginBottom: Layout.spacing.lg,
    backgroundColor: '#F39C1210',
  },
  warningText: {
    flex: 1,
    fontSize: Layout.fontSize.xs,
    lineHeight: 18,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Layout.spacing.sm,
    borderRadius: Layout.radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Layout.spacing.md,
  },
  noticeText: {
    flex: 1,
    fontSize: Layout.fontSize.sm,
    lineHeight: 20,
  },
  deleteButton: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.button,
    padding: Layout.spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  deleteText: { fontWeight: Layout.fontWeight.semibold },
  disabled: { opacity: 0.5 },
  footerText: {
    fontSize: Layout.fontSize.xs,
    lineHeight: 18,
    textAlign: 'center',
    paddingHorizontal: Layout.spacing.md,
  },
});
