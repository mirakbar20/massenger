// ============================================================
// SafetyNumberScannerModal — scans a safety-number QR and marks
// the chat key as verified when the code matches.
// ============================================================

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { isSafetyNumberMatch, normalizeSafetyNumber } from '@/lib/safetyNumberScan';

interface Props {
  visible: boolean;
  expectedNumber: string;
  onClose: () => void;
  onVerified: () => void | Promise<void>;
}

type Phase = 'checking' | 'permission' | 'scanning' | 'mismatch' | 'success' | 'error' | 'unsupported';

const WEB_UNAVAILABLE_MESSAGE =
  'Камера недоступна в этом браузере. Откройте приложение на телефоне или разрешите доступ к камере.';

export function SafetyNumberScannerModal({ visible, expectedNumber, onClose, onVerified }: Props) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions({ get: false });
  const [phase, setPhase] = useState<Phase>('checking');
  const [message, setMessage] = useState('');
  const scanLockedRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const handleClose = useCallback(() => {
    clearCloseTimer();
    onClose();
  }, [clearCloseTimer, onClose]);

  const requestCamera = useCallback(async () => {
    try {
      const next = await requestPermission();
      setPhase(next.granted ? 'scanning' : 'permission');
    } catch {
      setMessage('Не удалось получить доступ к камере.');
      setPhase('error');
    }
  }, [requestPermission]);

  useEffect(() => {
    if (!visible) {
      scanLockedRef.current = false;
      clearCloseTimer();
      return;
    }

    let cancelled = false;
    scanLockedRef.current = false;
    setMessage('');
    setPhase('checking');

    const start = async () => {
      if (Platform.OS === 'web') {
        if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
          if (!cancelled) {
            setMessage(WEB_UNAVAILABLE_MESSAGE);
            setPhase('unsupported');
          }
          return;
        }
        try {
          const available = await CameraView.isAvailableAsync();
          if (cancelled) return;
          if (!available) {
            setMessage(WEB_UNAVAILABLE_MESSAGE);
            setPhase('unsupported');
            return;
          }
        } catch {
          if (!cancelled) {
            setMessage(WEB_UNAVAILABLE_MESSAGE);
            setPhase('unsupported');
          }
          return;
        }
      }

      if (!permission?.granted) {
        try {
          const next = await requestPermission();
          if (cancelled) return;
          if (!next.granted) {
            setPhase('permission');
            return;
          }
        } catch {
          if (!cancelled) {
            setMessage('Не удалось получить доступ к камере.');
            setPhase('error');
          }
          return;
        }
      }

      if (!cancelled) setPhase('scanning');
    };

    void start();

    return () => {
      cancelled = true;
    };
  }, [visible, clearCloseTimer, permission?.granted, requestPermission]);

  useEffect(
    () => () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    },
    [],
  );

  const handleBarcodeScanned = useCallback(
    (result: BarcodeScanningResult) => {
      if (scanLockedRef.current) return;
      const scanned = normalizeSafetyNumber(result?.data || '');
      if (!scanned) return;

      scanLockedRef.current = true;

      if (!isSafetyNumberMatch(scanned, expectedNumber)) {
        setPhase('mismatch');
        return;
      }

      setPhase('success');
      const finish = async () => {
        try {
          await onVerified();
        } catch {
          // Verification is best-effort local state; the scanner still closes.
        }
        closeTimerRef.current = setTimeout(() => {
          closeTimerRef.current = null;
          onClose();
        }, 1200);
      };
      void finish();
    },
    [expectedNumber, onClose, onVerified],
  );

  const retryScan = () => {
    scanLockedRef.current = false;
    setPhase('scanning');
  };

  const retryCamera = () => {
    scanLockedRef.current = false;
    setMessage('');
    if (permission?.granted) {
      setPhase('scanning');
    } else {
      void requestCamera();
    }
  };

  const handleMountError = (event: { message?: string }) => {
    setMessage(event?.message || 'Не удалось запустить камеру.');
    setPhase('error');
  };

  const cameraVisible = permission?.granted && (phase === 'scanning' || phase === 'mismatch');
  const primaryTextColor = colors.onPrimary || '#FFFFFF';

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={handleClose}
    >
      <View style={styles.overlay}>
        <ScrollView
          contentContainerStyle={[
            styles.overlayContent,
            { paddingTop: insets.top + Layout.spacing.lg, paddingBottom: insets.bottom + Layout.spacing.lg },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.header}>
              <Text style={[styles.title, { color: colors.text }]}>Сканировать QR</Text>
              <Pressable onPress={handleClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Закрыть">
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </Pressable>
            </View>

            <Text style={[styles.hint, { color: colors.textSecondary }]}>
              Наведите камеру на QR-код из окна шифрования на устройстве собеседника.
            </Text>

            {phase === 'checking' && (
              <View style={styles.centerBox}>
                <ActivityIndicator color={colors.primary} />
                <Text style={[styles.centerText, { color: colors.textSecondary }]}>Проверяем камеру…</Text>
              </View>
            )}

            {phase === 'permission' && (
              <View style={styles.centerBox}>
                <Ionicons name="camera-outline" size={48} color={colors.primary} />
                <Text style={[styles.centerTitle, { color: colors.text }]}>Нужен доступ к камере</Text>
                <Text style={[styles.centerText, { color: colors.textSecondary }]}>
                  {permission?.canAskAgain === false
                    ? 'Доступ запрещён. Разрешите камеру в настройках устройства.'
                    : 'Разрешите доступ, чтобы сканировать QR-код.'}
                </Text>
                {permission?.canAskAgain !== false && (
                  <Pressable
                    style={[styles.actionButton, styles.fullWidthButton, { backgroundColor: colors.primary }]}
                    onPress={() => void requestCamera()}
                    accessibilityRole="button"
                  >
                    <Text style={[styles.primaryButtonText, { color: primaryTextColor }]}>Разрешить</Text>
                  </Pressable>
                )}
              </View>
            )}

            {phase === 'unsupported' && (
              <View style={styles.centerBox}>
                <Ionicons name="videocam-off-outline" size={48} color={colors.textSecondary} />
                <Text style={[styles.centerTitle, { color: colors.text }]}>Камера недоступна</Text>
                <Text style={[styles.centerText, { color: colors.textSecondary }]}>{message}</Text>
              </View>
            )}

            {phase === 'error' && (
              <View style={styles.centerBox}>
                <Ionicons name="alert-circle-outline" size={48} color={colors.error} />
                <Text style={[styles.centerTitle, { color: colors.text }]}>Ошибка камеры</Text>
                <Text style={[styles.centerText, { color: colors.textSecondary }]}>
                  {message || 'Не удалось запустить камеру.'}
                </Text>
                <Pressable
                  style={[styles.actionButton, styles.fullWidthButton, { backgroundColor: colors.primary }]}
                  onPress={retryCamera}
                  accessibilityRole="button"
                >
                  <Text style={[styles.primaryButtonText, { color: primaryTextColor }]}>Повторить</Text>
                </Pressable>
              </View>
            )}

            {cameraVisible && (
              <>
                <View style={styles.cameraWrap}>
                  <CameraView
                    style={styles.camera}
                    facing="back"
                    barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                    onBarcodeScanned={phase === 'scanning' ? handleBarcodeScanned : undefined}
                    onMountError={handleMountError}
                  />
                  <View pointerEvents="none" style={styles.scanFrame} />
                </View>
                {phase === 'scanning' ? (
                  <Text style={[styles.scanHint, { color: colors.textSecondary }]}>
                    Держите QR-код в рамке
                  </Text>
                ) : (
                  <View style={styles.mismatchBox}>
                    <View style={styles.noticeRow}>
                      <Ionicons name="alert-circle" size={20} color={colors.error} />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.noticeTitle, { color: colors.error }]}>Код не совпадает</Text>
                        <Text style={[styles.hint, { color: colors.textSecondary }]}>
                          Это QR-код другого устройства или код устарел.
                        </Text>
                      </View>
                    </View>
                    <View style={styles.actions}>
                      <Pressable
                        style={[styles.actionButton, styles.rowButton, { backgroundColor: colors.primary }]}
                        onPress={retryScan}
                        accessibilityRole="button"
                      >
                        <Text style={[styles.primaryButtonText, { color: primaryTextColor }]}>Повторить</Text>
                      </Pressable>
                      <Pressable
                        style={[
                          styles.actionButton,
                          styles.rowButton,
                          styles.secondaryButton,
                          { borderColor: colors.border },
                        ]}
                        onPress={handleClose}
                        accessibilityRole="button"
                      >
                        <Text style={[styles.secondaryButtonText, { color: colors.text }]}>Закрыть</Text>
                      </Pressable>
                    </View>
                  </View>
                )}
              </>
            )}

            {phase === 'success' && (
              <View style={styles.centerBox}>
                <Ionicons name="checkmark-circle" size={56} color={colors.success} />
                <Text style={[styles.centerTitle, { color: colors.success }]}>Код совпадает</Text>
                <Text style={[styles.centerText, { color: colors.textSecondary }]}>
                  Ключ отмечен как доверенный.
                </Text>
                <ActivityIndicator color={colors.primary} style={{ marginTop: 8 }} />
              </View>
            )}

            {(phase === 'unsupported' || phase === 'permission' || phase === 'error') && (
              <Pressable
                style={[styles.actionButton, styles.secondaryButton, { borderColor: colors.border, marginTop: 12 }]}
                onPress={handleClose}
                accessibilityRole="button"
              >
                <Text style={[styles.secondaryButtonText, { color: colors.text }]}>Закрыть</Text>
              </Pressable>
            )}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: '#0B0F16' },
  overlayContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: Layout.spacing.lg,
    paddingVertical: Layout.spacing.lg,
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
    marginBottom: Layout.spacing.sm,
  },
  title: { fontSize: 17, fontWeight: Layout.fontWeight.bold, flex: 1, marginRight: 12 },
  hint: { fontSize: 12, lineHeight: 17 },
  centerBox: { alignItems: 'center', paddingVertical: Layout.spacing['2xl'], gap: 8 },
  centerTitle: { fontSize: 16, fontWeight: Layout.fontWeight.semibold, textAlign: 'center' },
  centerText: { fontSize: 13, lineHeight: 18, textAlign: 'center' },
  cameraWrap: {
    width: '100%',
    aspectRatio: 1,
    marginTop: Layout.spacing.md,
    borderRadius: Layout.radius.lg,
    overflow: 'hidden',
    backgroundColor: '#000',
  },
  camera: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  scanFrame: {
    position: 'absolute',
    top: '18%',
    left: '18%',
    right: '18%',
    bottom: '18%',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.85)',
    borderRadius: 18,
  },
  scanHint: { fontSize: 12, textAlign: 'center', marginTop: Layout.spacing.sm },
  mismatchBox: { marginTop: Layout.spacing.md },
  noticeRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  noticeTitle: { fontSize: 14, fontWeight: Layout.fontWeight.semibold, marginBottom: 2 },
  actions: { flexDirection: 'row', gap: 10, marginTop: Layout.spacing.md },
  actionButton: {
    borderRadius: Layout.radius.md,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowButton: { flex: 1 },
  fullWidthButton: { width: '100%', marginTop: 12 },
  secondaryButton: { backgroundColor: 'transparent', borderWidth: 1 },
  primaryButtonText: { fontSize: 14, fontWeight: Layout.fontWeight.bold },
  secondaryButtonText: { fontSize: 14, fontWeight: Layout.fontWeight.semibold },
});
