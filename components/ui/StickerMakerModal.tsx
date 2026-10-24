import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  useWindowDimensions,
  ActivityIndicator,
  Platform,
  TextInput,
  KeyboardAvoidingView
} from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  withSpring,
  Easing,
  runOnJS
} from 'react-native-reanimated';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useAppTheme } from '@/hooks/useAppTheme';
import ViewShot, { captureRef } from 'react-native-view-shot';
import { platformAlert } from '@/lib/platformAlert';

interface StickerMakerModalProps {
  visible: boolean;
  onClose: () => void;
  onStickerCreated: (uri: string) => void;
}

type Step = 'IDLE' | 'PROCESSING' | 'EDITING';

export function StickerMakerModal({ visible, onClose, onStickerCreated }: StickerMakerModalProps) {
  const { colors } = useAppTheme();
  // Android: full-screen Modal под статус-баром — шапка обязана учитывать insets.
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [step, setStep] = useState<Step>('IDLE');
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  
  // Editor state
  const [overlayText, setOverlayText] = useState('🔥 WOW');
  const [isEditingText, setIsEditingText] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const canvasRef = useRef<any>(null);

  // Reanimated values for scanner
  const scannerY = useSharedValue(0);

  // Reanimated values for overlay gestures
  const overlayScale = useSharedValue(1);
  const overlaySavedScale = useSharedValue(1);
  const overlayX = useSharedValue(0);
  const overlayY = useSharedValue(0);
  const overlaySavedX = useSharedValue(0);
  const overlaySavedY = useSharedValue(0);

  // Start scanner animation
  useEffect(() => {
    if (step === 'PROCESSING') {
      scannerY.value = withRepeat(
        withTiming(Math.min(width - 60, 320), { duration: 1500, easing: Easing.linear }),
        -1,
        true
      );
      // Simulate AI processing time
      const timer = setTimeout(() => {
        setStep('EDITING');
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [step, width]);

  const pickImage = async (useCamera: boolean = false) => {
    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    };

    let result;
    if (useCamera) {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        platformAlert('Нужен доступ к камере для селфи!');
        return;
      }
      result = await ImagePicker.launchCameraAsync(options);
    } else {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        platformAlert('Нужен доступ к галерее!');
        return;
      }
      result = await ImagePicker.launchImageLibraryAsync(options);
    }

    if (!result.canceled && result.assets[0]) {
      setSelectedImage(result.assets[0].uri);
      setStep('PROCESSING');
    }
  };

  const handleFinish = async () => {
    if (!selectedImage || !canvasRef.current || isSaving) return;
    setIsSaving(true);
    try {
      // Capture the composed canvas so image, text, scale and position are
      // included in the exported sticker.
      const stickerUri = await captureRef(canvasRef, {
        format: 'png',
        quality: 0.92,
        result: 'tmpfile',
      });
      onStickerCreated(stickerUri);
    } catch (error) {
      if (__DEV__) console.error('Failed to capture sticker:', error);
      // Safe fallback for runtimes without native snapshot support.
      onStickerCreated(selectedImage);
    } finally {
      setIsSaving(false);
    }
  };

  const handleClose = () => {
    setStep('IDLE');
    setSelectedImage(null);
    setIsSaving(false);
    onClose();
  };

  // Gestures
  const panGesture = Gesture.Pan()
    .onUpdate((e) => {
      overlayX.value = overlaySavedX.value + e.translationX;
      overlayY.value = overlaySavedY.value + e.translationY;
    })
    .onEnd(() => {
      overlaySavedX.value = overlayX.value;
      overlaySavedY.value = overlayY.value;
    });

  const pinchGesture = Gesture.Pinch()
    .onUpdate((e) => {
      overlayScale.value = overlaySavedScale.value * e.scale;
    })
    .onEnd(() => {
      overlaySavedScale.value = overlayScale.value;
    });

  const composedGestures = Gesture.Simultaneous(panGesture, pinchGesture);

  const scannerStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: scannerY.value }],
  }));

  const overlayStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: overlayX.value },
      { translateY: overlayY.value },
      { scale: overlayScale.value }
    ]
  }));

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleClose}>
      <GestureHandlerRootView style={[styles.container, { backgroundColor: colors.background }]}>
        
        {/* Header */}
        <View style={[styles.header, { paddingTop: Platform.OS === 'ios' ? 60 : insets.top + 12 }]}>
          <Pressable onPress={handleClose} style={styles.iconBtn}>
            <Ionicons name="close" size={28} color={colors.text} />
          </Pressable>
          <Text style={[styles.title, { color: colors.text }]}>Sticker Maker</Text>
          {step === 'EDITING' ? (
            <Pressable onPress={handleFinish} disabled={isSaving} style={[styles.saveBtn, { backgroundColor: colors.primary, opacity: isSaving ? 0.7 : 1 }]}>
              <Text style={styles.saveBtnText}>{isSaving ? 'Сохраняем…' : 'Готово'}</Text>
            </Pressable>
          ) : <View style={{ width: 60 }} />}
        </View>

        {/* Content */}
        {step === 'IDLE' && (
          <View style={styles.idleContainer}>
            <View style={styles.placeholderBox}>
              <Ionicons name="images-outline" size={64} color={colors.textTertiary} />
              <Text style={[styles.placeholderText, { color: colors.textSecondary }]}>
                Сделайте селфи или выберите фото, чтобы собрать стикер с надписью
              </Text>
            </View>
            
            <View style={styles.actionRow}>
              <Pressable style={[styles.actionBtn, { backgroundColor: colors.surface }]} onPress={() => pickImage(true)}>
                <Ionicons name="camera" size={32} color={colors.primary} />
                <Text style={[styles.actionText, { color: colors.text }]}>Камера</Text>
              </Pressable>
              
              <Pressable style={[styles.actionBtn, { backgroundColor: colors.surface }]} onPress={() => pickImage(false)}>
                <Ionicons name="images" size={32} color={colors.primary} />
                <Text style={[styles.actionText, { color: colors.text }]}>Галерея</Text>
              </Pressable>
            </View>
          </View>
        )}

        {step === 'PROCESSING' && selectedImage && (
          <View style={styles.processingContainer}>
            <View style={[styles.imageWrapper, { width: Math.min(width - 60, 320), height: Math.min(width - 60, 320) }]}>
              <Image source={{ uri: selectedImage }} style={styles.previewImage} contentFit="cover" cachePolicy="memory-disk" />
              <View style={styles.scannerOverlay}>
                <Animated.View style={[styles.scannerLine, { backgroundColor: colors.primary }, scannerStyle]} />
              </View>
            </View>
            <View style={styles.processingTextContainer}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={[styles.processingText, { color: colors.text }]}>
                Подготавливаем фото для стикера...
              </Text>
            </View>
          </View>
        )}

        {step === 'EDITING' && selectedImage && (
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.editingContainer}>
            <ViewShot ref={canvasRef} style={[styles.canvasArea, { width: width, height: width }]}>
              <Image
                source={{ uri: selectedImage }}
                style={[styles.previewImage, { opacity: 0.9 }]}
                contentFit="cover"
                cachePolicy="memory-disk"
              />
              <GestureDetector gesture={composedGestures}>
                <Animated.View style={[styles.textOverlayContainer, overlayStyle]}>
                  {isEditingText ? (
                    <TextInput
                      style={styles.textInput}
                      value={overlayText}
                      onChangeText={setOverlayText}
                      onBlur={() => setIsEditingText(false)}
                      autoFocus
                    />
                  ) : (
                    <Pressable onPress={() => setIsEditingText(true)}>
                      <Text style={styles.overlayTextDisplay}>{overlayText}</Text>
                    </Pressable>
                  )}
                </Animated.View>
              </GestureDetector>
            </ViewShot>

            <View style={styles.toolsArea}>
              <Text style={[styles.hintText, { color: colors.textSecondary }]}>
                Нажмите на текст для редактирования.{'\n'}Используйте жесты для перемещения и масштаба.
              </Text>
            </View>
          </KeyboardAvoidingView>
        )}

      </GestureHandlerRootView>
    </Modal>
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
    paddingBottom: 16,
    // paddingTop подставляется в JSX: iOS pageSheet 60, Android insets.top+12.
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  iconBtn: {
    padding: 8,
  },
  saveBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  saveBtnText: {
    color: '#FFF',
    fontWeight: '600',
    fontSize: 14,
  },
  idleContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  placeholderBox: {
    alignItems: 'center',
    marginBottom: 48,
  },
  placeholderText: {
    marginTop: 16,
    textAlign: 'center',
    fontSize: 16,
    lineHeight: 24,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 24,
  },
  actionBtn: {
    width: 120,
    height: 120,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 5,
  },
  actionText: {
    marginTop: 12,
    fontWeight: '600',
    fontSize: 16,
  },
  processingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imageWrapper: {
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#000',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  scannerOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  scannerLine: {
    width: '100%',
    height: 3,
    shadowColor: '#FFF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 10,
    elevation: 5,
  },
  processingTextContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 32,
    gap: 12,
  },
  processingText: {
    fontSize: 16,
    fontWeight: '500',
  },
  editingContainer: {
    flex: 1,
  },
  canvasArea: {
    backgroundColor: '#E5E5EA',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  textOverlayContainer: {
    position: 'absolute',
    padding: 20,
  },
  overlayTextDisplay: {
    fontSize: 48,
    fontWeight: '900',
    color: '#FFF',
    textShadowColor: '#000',
    textShadowOffset: { width: 2, height: 2 },
    textShadowRadius: 4,
    textAlign: 'center',
  },
  textInput: {
    fontSize: 48,
    fontWeight: '900',
    color: '#FFF',
    textAlign: 'center',
    textShadowColor: '#000',
    textShadowOffset: { width: 2, height: 2 },
    textShadowRadius: 4,
  },
  toolsArea: {
    flex: 1,
    padding: 24,
    alignItems: 'center',
  },
  hintText: {
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 20,
  }
});
