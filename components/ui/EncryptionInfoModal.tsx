import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { getPublicKeyFromServer } from '@/lib/keyStorage';
import { computeSafetyNumber } from '@/lib/safetyNumber';
import { getStoredSafetyNumber, storeSafetyNumber } from '@/lib/keyVerification';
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

export function EncryptionInfoModal({ visible, chatId, participantIds, isGroup, onClose }: Props) {
  const { colors } = useAppTheme();
  const [safetyNumber, setSafetyNumber] = useState('');
  const [stored, setStored] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState('');
  const [showQr, setShowQr] = useState(false);
  const [scannerVisible, setScannerVisible] = useState(false);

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

  const markVerified = async () => {
    if (!safetyNumber) return;
    await storeSafetyNumber(chatId, safetyNumber);
    setStored(safetyNumber);
    setStatus('verified');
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
                    <Ionicons name={showQr ? 'qr-code-outline' : 'qr-code'} size={16} color={colors.primary} />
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
                    <Text style={[styles.qrActionText, { color: colors.primary }]}>Сканировать QR</Text>
                  </Pressable>
                </View>
                {showQr && (
                  <View style={styles.qrBox}>
                    <QRCode value={safetyNumber.replace(/\s/g, '')} size={170} />
                  </View>
                )}
              </>
            )}

            {status === 'changed' && stored && (
              <Text style={[styles.warning, { color: '#EF4444' }]}>
                Код отличается от сохранённого. Это происходит после смены устройства, ключей или состава группы.
              </Text>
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
    alignSelf: 'center',
    borderWidth: 1,
    borderRadius: Layout.radius.xl,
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
  code: {
    fontSize: 18,
    lineHeight: 28,
    letterSpacing: 1,
    fontWeight: Layout.fontWeight.semibold,
    textAlign: 'center',
    marginVertical: Layout.spacing.lg,
    fontVariant: ['tabular-nums'],
  },
  warning: { fontSize: 12, lineHeight: 17, marginBottom: Layout.spacing.md },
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
});
