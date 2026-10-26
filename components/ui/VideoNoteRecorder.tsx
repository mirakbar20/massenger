// ============================================================
// VideoNoteRecorder — short circular video messages for chats
// ============================================================

import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { CameraView, type CameraType, useCameraPermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/hooks/useAppTheme';

interface VideoNoteRecorderProps {
  visible: boolean;
  onClose: () => void;
  onRecorded: (uri: string, duration: number) => void;
}

const MAX_DURATION_SECONDS = 60;

// Кольцо рисуется снаружи кнопки 82×82 и не влияет на её размер.
const RECORD_BUTTON_SIZE = 82;
const RECORD_RING_SIZE = 98;
const RECORD_RING_STROKE = 3;
const RECORD_RING_RADIUS = RECORD_RING_SIZE / 2 - RECORD_RING_STROKE / 2 - 1;
const RECORD_RING_CIRCUMFERENCE = 2 * Math.PI * RECORD_RING_RADIUS;

export function VideoNoteRecorder({ visible, onClose, onRecorded }: VideoNoteRecorderProps) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const cameraRef = useRef<CameraView>(null);
  const startedAtRef = useRef(0);
  const cancelledRef = useRef(false);
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>('front');
  const [isRecording, setIsRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [isStarting, setIsStarting] = useState(false);

  useEffect(() => {
    if (!visible) {
      setIsRecording(false);
      setIsStarting(false);
      setElapsed(0);
      cancelledRef.current = false;
      return;
    }
    if (!permission?.granted) {
      requestPermission().catch(() => undefined);
    }
  }, [visible, permission?.granted, requestPermission]);

  useEffect(() => {
    if (!isRecording) return;
    const timer = setInterval(() => {
      const nextElapsed = Math.min(
        MAX_DURATION_SECONDS,
        Math.floor((Date.now() - startedAtRef.current) / 1000),
      );
      setElapsed(nextElapsed);
      if (nextElapsed >= MAX_DURATION_SECONDS) {
        cameraRef.current?.stopRecording();
      }
    }, 250);
    return () => clearInterval(timer);
  }, [isRecording]);

  const closeRecorder = () => {
    cancelledRef.current = true;
    if (isRecording) cameraRef.current?.stopRecording();
    setIsRecording(false);
    setIsStarting(false);
    onClose();
  };

  const startRecording = async () => {
    if (!cameraRef.current || isRecording || isStarting) return;
    if (!permission?.granted) {
      const nextPermission = await requestPermission();
      if (!nextPermission.granted) return;
    }

    cancelledRef.current = false;
    setIsStarting(true);
    startedAtRef.current = Date.now();
    setElapsed(0);

    try {
      setIsRecording(true);
      const result = await cameraRef.current.recordAsync({
        maxDuration: MAX_DURATION_SECONDS,
        maxFileSize: 12 * 1024 * 1024,
      });
      const duration = Math.max(1, Math.min(MAX_DURATION_SECONDS, Math.round((Date.now() - startedAtRef.current) / 1000)));
      setIsRecording(false);
      setIsStarting(false);

      if (result?.uri && !cancelledRef.current && duration >= 1) {
        onRecorded(result.uri, duration);
        onClose();
      }
    } catch (error) {
      if (__DEV__) console.warn('[VideoNoteRecorder] Failed to record video note:', error);
      setIsRecording(false);
      setIsStarting(false);
    }
  };

  const stopRecording = () => {
    if (!isRecording) return;
    cameraRef.current?.stopRecording();
  };

  const recordProgress = Math.min(1, Math.max(0, elapsed / MAX_DURATION_SECONDS));

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={closeRecorder}>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
          <Pressable onPress={closeRecorder} hitSlop={12} style={styles.headerButton}>
            <Ionicons name="close" size={28} color="#FFFFFF" />
          </Pressable>
          <Text style={styles.title}>Видеосообщение</Text>
          <Pressable
            onPress={() => setFacing((current) => (current === 'front' ? 'back' : 'front'))}
            hitSlop={12}
            style={styles.headerButton}
            disabled={isRecording || isStarting}
          >
            <Ionicons name="camera-reverse-outline" size={26} color={isRecording ? '#777' : '#FFFFFF'} />
          </Pressable>
        </View>

        <View style={styles.previewWrap}>
          {permission?.granted ? (
            <CameraView
              ref={cameraRef}
              style={styles.preview}
              facing={facing}
              mode="video"
              videoQuality="480p"
              videoBitrate={1_000_000}
            />
          ) : (
            <View style={styles.permissionView}>
              <Ionicons name="camera-outline" size={48} color="#FFFFFF" />
              <Text style={styles.permissionText}>Нужен доступ к камере и микрофону</Text>
              <Pressable style={styles.permissionButton} onPress={() => requestPermission()}>
                <Text style={styles.permissionButtonText}>Разрешить</Text>
              </Pressable>
            </View>
          )}
          {isStarting && <ActivityIndicator style={styles.loading} size="large" color="#FFFFFF" />}
        </View>

        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 24) }]}>
          <Text style={styles.hint}>
            {isRecording ? `Запись ${elapsed} / ${MAX_DURATION_SECONDS} сек` : 'Нажмите, чтобы начать запись'}
          </Text>
          <View style={styles.recordButtonWrap}>
            {isRecording && (
              <Svg
                width={RECORD_RING_SIZE}
                height={RECORD_RING_SIZE}
                style={styles.recordRing}
                pointerEvents="none"
              >
                <Circle
                  cx={RECORD_RING_SIZE / 2}
                  cy={RECORD_RING_SIZE / 2}
                  r={RECORD_RING_RADIUS}
                  stroke="rgba(255,255,255,0.25)"
                  strokeWidth={RECORD_RING_STROKE}
                  fill="none"
                />
                <Circle
                  cx={RECORD_RING_SIZE / 2}
                  cy={RECORD_RING_SIZE / 2}
                  r={RECORD_RING_RADIUS}
                  stroke="#FF5F57"
                  strokeWidth={RECORD_RING_STROKE}
                  fill="none"
                  strokeDasharray={`${RECORD_RING_CIRCUMFERENCE} ${RECORD_RING_CIRCUMFERENCE}`}
                  strokeDashoffset={RECORD_RING_CIRCUMFERENCE * (1 - recordProgress)}
                  strokeLinecap="round"
                  transform={`rotate(-90 ${RECORD_RING_SIZE / 2} ${RECORD_RING_SIZE / 2})`}
                />
              </Svg>
            )}
            <Pressable
              onPress={isRecording ? stopRecording : startRecording}
              style={[styles.recordButton, isRecording && styles.recordButtonActive]}
              accessibilityRole="button"
              accessibilityLabel={isRecording ? 'Остановить запись' : 'Начать запись'}
            >
              <View style={[styles.recordInner, isRecording && styles.recordInnerActive]} />
            </Pressable>
          </View>
          <Text style={styles.hint}>Максимум 60 секунд</Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    // Высоту не фиксируем: paddingTop приходит снаружи (insets.top + 10),
    // иначе камера-модал столкнулся с «челкой»/Dynamic Island.
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerButton: { width: 42, alignItems: 'center' },
  title: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  previewWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  preview: {
    width: '100%',
    aspectRatio: 1,
    maxWidth: 430,
    borderRadius: 215,
    overflow: 'hidden',
  },
  permissionView: {
    width: '100%',
    maxWidth: 430,
    aspectRatio: 1,
    borderRadius: 215,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    backgroundColor: '#20202D',
  },
  permissionText: { color: '#FFFFFF', textAlign: 'center', fontSize: 16, marginTop: 16 },
  permissionButton: { marginTop: 20, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 10, backgroundColor: '#8B7BFF' },
  permissionButtonText: { color: '#FFFFFF', fontWeight: '700' },
  loading: { position: 'absolute' },
  footer: { alignItems: 'center', gap: 12 },
  hint: { color: 'rgba(255,255,255,0.68)', fontSize: 14 },
  recordButtonWrap: {
    width: RECORD_BUTTON_SIZE,
    height: RECORD_BUTTON_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordRing: {
    position: 'absolute',
    left: (RECORD_BUTTON_SIZE - RECORD_RING_SIZE) / 2,
    top: (RECORD_BUTTON_SIZE - RECORD_RING_SIZE) / 2,
  },
  recordButton: {
    width: 82,
    height: 82,
    borderRadius: 41,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 5,
    borderColor: '#FFFFFF',
  },
  recordButtonActive: { borderColor: '#FF5F57' },
  recordInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#FF5F57' },
  recordInnerActive: { width: 30, height: 30, borderRadius: 15 },
});

