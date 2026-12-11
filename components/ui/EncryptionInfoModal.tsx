import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { getPublicKeyFromServer } from '@/lib/keyStorage';
import { computeSafetyNumber } from '@/lib/safetyNumber';
import { getStoredSafetyNumber, storeSafetyNumber } from '@/lib/keyVerification';
import {
  addTrustedDevice,
  getCurrentDevice,
  listTrustedDevices,
  removeTrustedDevice,
} from '@/lib/trustedDevices';
import type { CurrentDevice, TrustedDevice } from '@/lib/trustedDevices';
import { platformAlert } from '@/lib/platformAlert';
import { SafetyNumberScannerModal } from '@/components/ui/SafetyNumberScannerModal';
import QRCode from 'react-native-qrcode-svg';

interface Props {
  visible: boolean;
  chatId: string;
  participantIds: string[];
  isGroup: boolean;
  onClose: () => void;
}

type Status = 'loading' | 'new' | 'verified' | 'changed' | 'error';

function formatVerifiedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}.${month}.${date.getFullYear()}`;
}

export function EncryptionInfoModal({ visible, chatId, participantIds, isGroup, onClose }: Props) {
  const { colors } = useAppTheme();
  const [safetyNumber, setSafetyNumber] = useState('');
  const [stored, setStored] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState('');
  const [showQr, setShowQr] = useState(false);
  const [scannerVisible, setScannerVisible] = useState(false);
  const [device, setDevice] = useState<CurrentDevice | null>(null);
  const [deviceTrusted, setDeviceTrusted] = useState(false);
  const [trustedDevices, setTrustedDevices] = useState<TrustedDevice[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(false);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    setStatus('loading');
    setError('');

    const load = async () => {
      try {
        const ids = Array.from(new Set(participantIds.filter(Boolean)));
        const keys = await Promise.all(ids.map((id) => getPublicKeyFromServer(id)));
        if (cancelled) return;
        const missing = keys.some((key) => !key);
        if (missing) {
          setStatus('error');
          setError('У одного из участников нет ключа шифрования.');
          return;
        }
        const number = await computeSafetyNumber(keys as string[]);
        const previous = await getStoredSafetyNumber(chatId);
        if (cancelled) return;
        setSafetyNumber(number);
        setStored(previous);
        setStatus(!previous ? 'new' : previous === number ? 'verified' : 'changed');
      } catch (e: any) {
        if (!cancelled) {
          setStatus('error');
          setError(e?.message || 'Не удалось вычислить код.');
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [visible, chatId, participantIds.join('|')]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    setDevicesLoading(true);

    const loadDevices = async () => {
      try {
        const current = await getCurrentDevice();
        const trusted = await listTrustedDevices();
        if (cancelled) return;
        setDevice(current);
        setTrustedDevices(trusted);
        setDeviceTrusted(trusted.some((item) => item.id === current.id));
      } catch {
        // Local trust state is best-effort; the modal stays usable without it.
      } finally {
        if (!cancelled) setDevicesLoading(false);
      }
    };

    void loadDevices();
    return () => {
      cancelled = true;
    };
  }, [visible]);

  const trustCurrentDevice = async (): Promise<void> => {
    const trusted = await addTrustedDevice(device ?? undefined);
    setTrustedDevices(trusted);
    setDeviceTrusted(true);
  };

  const markVerified = async () => {
    if (!safetyNumber) return;
    await storeSafetyNumber(chatId, safetyNumber);
    setStored(safetyNumber);
    setStatus('verified');
    await trustCurrentDevice();
    platformAlert('Ключ отмечен', 'Сравните код с собеседником по другому каналу связи.');
  };

  const handleClose = () => {
    setScannerVisible(false);
    onClose();
  };

  const handleScannedVerified = async () => {
    if (!safetyNumber) return;
    await storeSafetyNumber(chatId, safetyNumber);
    setStored(safetyNumber);
    setStatus('verified');
    await trustCurrentDevice();
  };

  const removeDevice = async (id: string) => {
    const trusted = await removeTrustedDevice(id);
    setTrustedDevices(trusted);
    if (device?.id === id) {
      setDeviceTrusted(false);
    }
  };

  const confirmRemoveDevice = (item: TrustedDevice) => {
    platformAlert(
      'Убрать доверие?',
      `${item.name}${item.platform ? ` · ${item.platform}` : ''} больше не будет считаться доверенным. Сохранённый код безопасности останется.`,
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Убрать',
          style: 'destructive',
          onPress: () => {
            void removeDevice(item.id);
          },
        },
      ]
    );
  };

  const statusLabel =
    status === 'loading'
      ? 'Вычисляем…'
      : status === 'verified'
        ? 'Проверено'
        : status === 'changed'
          ? 'Ключ изменился'
          : status === 'error'
            ? 'Ошибка'
            : 'Не проверено';

  const statusColor =
    status === 'verified'
      ? colors.success
      : status === 'changed' || status === 'error'
        ? '#EF4444'
        : colors.textSecondary;

  return (
    <>
      <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
        <Pressable style={styles.overlay} onPress={handleClose}>
          <Pressable
            style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}
            onPress={(event) => event.stopPropagation()}
          >
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.sheetContent}
            >
              <View style={styles.header}>
                <Text style={[styles.title, { color: colors.text }]}>
                  {isGroup ? 'Шифрование группы' : 'Шифрование чата'}
                </Text>
                <Pressable onPress={handleClose} hitSlop={10}>
                  <Ionicons name="close" size={22} color={colors.textSecondary} />
                </Pressable>
              </View>

              <View style={styles.lockRow}>
                <Ionicons name="shield-checkmark" size={26} color={colors.primary} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.statusText, { color: statusColor }]}>{statusLabel}</Text>
                  <Text style={[styles.hint, { color: colors.textSecondary }]}>
                    {isGroup
                      ? 'Код меняется после смены состава группы или ротации ключа.'
                      : 'Сравните код с собеседником лично или по другому каналу.'}
                  </Text>
                </View>
              </View>

              <View
                style={[
                  styles.currentDevice,
                  { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
                ]}
              >
                <Ionicons name="phone-portrait-outline" size={20} color={colors.primary} />
                <View style={styles.deviceInfo}>
                  <Text
                    style={[styles.deviceName, { color: colors.text }]}
                    numberOfLines={1}
                  >
                    {device ? device.displayName : 'Определяем устройство…'}
                  </Text>
                  <Text
                    style={[
                      styles.deviceMeta,
                      { color: deviceTrusted ? colors.success : colors.textSecondary },
                    ]}
                  >
                    {devicesLoading
                      ? 'Проверяем статус…'
                      : deviceTrusted
                        ? 'Доверенное устройство'
                        : 'Не добавлено в доверенные'}
                  </Text>
                </View>
                <Ionicons
                  name={deviceTrusted ? 'checkmark-circle' : 'ellipse-outline'}
                  size={20}
                  color={deviceTrusted ? colors.success : colors.textSecondary}
                />
              </View>

              {status === 'changed' && stored && (
                <View style={[styles.changedWarning, { borderColor: '#EF4444' }]}>
                  <Ionicons name="warning" size={18} color="#EF4444" />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.changedTitle, { color: '#EF4444' }]}>
                      Ключ безопасности изменился
                    </Text>
                    <Text style={[styles.changedText, { color: '#EF4444' }]}>
                      Код не совпадает с сохранённым. Это может означать смену устройства или
                      ключа. Доверенные устройства могут требовать повторной проверки.
                    </Text>
                  </View>
                </View>
              )}

              {status === 'loading' ? (
                <ActivityIndicator color={colors.primary} style={{ marginVertical: 22 }} />
              ) : status === 'error' ? (
                <Text style={[styles.error, { color: '#EF4444' }]}>{error}</Text>
              ) : (
                <>
                  <Text selectable style={[styles.code, { color: colors.text }]}>
                    {safetyNumber}
                  </Text>
                  <View style={styles.qrActions}>
                    <Pressable
                      onPress={() => setShowQr((value) => !value)}
                      style={styles.qrAction}
                      accessibilityRole="button"
                    >
                      <Ionicons
                        name={showQr ? 'qr-code-outline' : 'qr-code'}
                        size={16}
                        color={colors.primary}
                      />
                      <Text style={[styles.qrActionText, { color: colors.primary }]}>
                        {showQr ? 'Скрыть QR' : 'Показать QR'}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setScannerVisible(true)}
                      style={styles.qrAction}
                      accessibilityRole="button"
                    >
                      <Ionicons name="scan-outline" size={16} color={colors.primary} />
                      <Text style={[styles.qrActionText, { color: colors.primary }]}>
                        Сканировать QR
                      </Text>
                    </Pressable>
                  </View>
                  {showQr && (
                    <View style={styles.qrBox}>
                      <QRCode value={safetyNumber.replace(/\s/g, '')} size={170} />
                    </View>
                  )}
                </>
              )}

              {status !== 'loading' && status !== 'error' && (
                <Pressable
                  style={[styles.verifyButton, { backgroundColor: colors.primary }]}
                  onPress={markVerified}
                >
                  <Text style={styles.verifyText}>
                    {status === 'verified' ? 'Проверено — сохранить снова' : 'Отметить как проверенный'}
                  </Text>
                </Pressable>
              )}

              <View style={styles.trustedSection}>
                <View style={styles.trustedHeader}>
                  <Text style={[styles.sectionTitle, { color: colors.text }]}>
                    Доверенные устройства
                  </Text>
                  <Text style={[styles.trustedCount, { color: colors.textSecondary }]}>
                    {trustedDevices.length}
                  </Text>
                </View>

                {devicesLoading ? (
                  <Text style={[styles.emptyTrusted, { color: colors.textSecondary }]}>
                    Загружаем устройства…
                  </Text>
                ) : trustedDevices.length === 0 ? (
                  <Text style={[styles.emptyTrusted, { color: colors.textSecondary }]}>
                    Пока нет доверенных устройств. Отметьте код как проверенный, чтобы добавить это
                    устройство.
                  </Text>
                ) : (
                  trustedDevices.map((item) => (
                    <View
                      key={item.id}
                      style={[styles.trustedRow, { borderColor: colors.border }]}
                    >
                      <Ionicons
                        name="phone-portrait-outline"
                        size={18}
                        color={colors.textSecondary}
                      />
                      <View style={styles.trustedInfo}>
                        <Text
                          style={[styles.trustedName, { color: colors.text }]}
                          numberOfLines={1}
                        >
                          {[item.name, item.platform].filter(Boolean).join(' · ')}
                          {device?.id === item.id ? ' (это устройство)' : ''}
                        </Text>
                        <Text style={[styles.trustedMeta, { color: colors.textSecondary }]}>
                          Проверено {formatVerifiedAt(item.verifiedAt) || '—'}
                        </Text>
                      </View>
                      <Pressable
                        onPress={() => confirmRemoveDevice(item)}
                        hitSlop={10}
                        style={styles.removeButton}
                        accessibilityRole="button"
                        accessibilityLabel={`Убрать доверие: ${item.name}`}
                      >
                        <Ionicons name="trash-outline" size={17} color="#EF4444" />
                      </Pressable>
                    </View>
                  ))
                )}

                <Text style={[styles.trustedNote, { color: colors.textSecondary }]}>
                  Доверие хранится только на этом устройстве. Снятие доверия не удаляет сохранённый
                  код безопасности.
                </Text>
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {visible && scannerVisible && (
        <SafetyNumberScannerModal
          visible
          expectedNumber={safetyNumber}
          onClose={() => setScannerVisible(false)}
          onVerified={handleScannedVerified}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: Layout.spacing.lg,
  },
  sheet: {
    width: '100%',
    maxWidth: 430,
    maxHeight: '90%',
    alignSelf: 'center',
    borderWidth: 1,
    borderRadius: Layout.radius.xl,
    overflow: 'hidden',
  },
  sheetContent: {
    padding: Layout.spacing.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Layout.spacing.md,
  },
  title: { fontSize: 17, fontWeight: Layout.fontWeight.bold, flex: 1, marginRight: 12 },
  lockRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  statusText: { fontSize: 14, fontWeight: Layout.fontWeight.semibold },
  hint: { fontSize: 12, lineHeight: 17, marginTop: 4 },
  currentDevice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.md,
    padding: Layout.spacing.sm,
    marginTop: Layout.spacing.md,
  },
  deviceInfo: { flex: 1 },
  deviceName: { fontSize: 13, fontWeight: Layout.fontWeight.semibold },
  deviceMeta: { fontSize: 11, marginTop: 2 },
  changedWarning: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderRadius: Layout.radius.md,
    backgroundColor: 'rgba(239,68,68,0.08)',
    padding: Layout.spacing.sm,
    marginTop: Layout.spacing.md,
  },
  changedTitle: { fontSize: 12, fontWeight: Layout.fontWeight.bold },
  changedText: { fontSize: 11, lineHeight: 16, marginTop: 2 },
  code: {
    fontSize: 18,
    lineHeight: 28,
    letterSpacing: 1,
    fontWeight: Layout.fontWeight.semibold,
    textAlign: 'center',
    marginVertical: Layout.spacing.lg,
    fontVariant: ['tabular-nums'],
  },
  error: { fontSize: 13, marginVertical: Layout.spacing.lg, textAlign: 'center' },
  qrActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    marginBottom: Layout.spacing.sm,
  },
  qrAction: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 },
  qrActionText: { fontSize: 12, fontWeight: Layout.fontWeight.semibold },
  qrBox: { alignSelf: 'center', backgroundColor: '#FFFFFF', padding: 12, borderRadius: 12, marginBottom: Layout.spacing.md },
  verifyButton: {
    borderRadius: Layout.radius.md,
    paddingVertical: 12,
    alignItems: 'center',
  },
  verifyText: { color: '#fff', fontSize: 14, fontWeight: Layout.fontWeight.bold },
  trustedSection: {
    marginTop: Layout.spacing.xl,
    paddingTop: Layout.spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(128,128,128,0.35)',
  },
  trustedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Layout.spacing.sm,
  },
  sectionTitle: { fontSize: 13, fontWeight: Layout.fontWeight.bold },
  trustedCount: { fontSize: 12, fontVariant: ['tabular-nums'] },
  emptyTrusted: { fontSize: 11, lineHeight: 16 },
  trustedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: Layout.spacing.sm,
  },
  trustedInfo: { flex: 1 },
  trustedName: { fontSize: 12, fontWeight: Layout.fontWeight.semibold },
  trustedMeta: { fontSize: 11, marginTop: 2 },
  removeButton: { padding: 4 },
  trustedNote: { fontSize: 10, lineHeight: 15, marginTop: Layout.spacing.sm },
});
