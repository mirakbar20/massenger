// ============================================================
// ChatInput — Input area for sending messages
// ============================================================

import React, { useRef, useState } from 'react';
import {
  View,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  Platform,
  Text,
  Keyboard,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { platformAlert } from '@/lib/platformAlert';
import { useHaptics } from '@/hooks/useHaptics';
import { GlassSurface } from './GlassSurface';
import { ChatExtrasPanel, type ExtrasTab } from './ChatExtrasPanel';
import { useChatStore } from '@/store/useChatStore';
import { useAnimationsDisabled } from '@/hooks/useReduceMotion';
import Animated, {
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';

interface ChatInputProps {
  /** Текущий чат — по нему сохраняется черновик, если пользователь уйдёт с экрана. */
  chatId?: string;
  onSend: (text: string, isImage?: boolean, type?: 'text' | 'gif' | 'image') => void;
  onSendFile?: (uri: string, name: string, mimeType?: string, size?: number) => void;
  onSendSticker?: (uri: string) => void;
  onLongPressSend?: (text: string) => void;
  onOpenStickerMaker?: () => void;
  onOpenGifPicker?: () => void;
  onOpenVideoNote?: () => void;
  replyingToMessage?: any;
  onCancelReply?: () => void;
  editingMessage?: any;
  onCancelEdit?: () => void;
  onEditConfirm?: (messageId: string, newText: string) => void;
  onSendAudio?: (uri: string, duration: number) => void;
  /** Called while the user types so the other side can show «печатает…». */
  onTyping?: () => void;
}

const LIVE_BAR_COUNT = 16;

function formatRecordingTime(durationMillis: number) {
  const totalSeconds = Math.max(0, Math.floor((durationMillis || 0) / 1000));
  return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, '0')}`;
}

export function ChatInput({ chatId, onSend, onSendFile, onSendSticker, onLongPressSend, onOpenStickerMaker, onOpenGifPicker, onOpenVideoNote, replyingToMessage, onCancelReply, editingMessage, onCancelEdit, onEditConfirm, onSendAudio, onTyping }: ChatInputProps) {
  const { colors } = useAppTheme();
  // На 320px пять кнопок по flex:1 сжимаются до ~59px — подписи «Голосовое»/
  // «Кружок» не помещаются. Узкие экраны: сетка 3+2 с иконкой над подписью.
  const { width: windowWidth } = useWindowDimensions();
  const compactMenu = windowWidth < 380;
  const { trigger } = useHaptics();
  const reduceMotion = useAnimationsDisabled();
  const isOnline = useChatStore((state) => state.isOnline);
  const sendScale = useSharedValue(1);
  const sendButtonStyle = useAnimatedStyle(() => ({
    transform: [{ scale: sendScale.value }],
  }));
  // Начинаем с сохранённого черновика, чтобы не затереть его пустым значением
  // на первом рендере после возврата в чат.
  const [text, setText] = useState(() =>
    chatId ? useChatStore.getState().drafts[chatId] ?? '' : '',
  );
  const [isRecording, setIsRecording] = useState(false);
  const [showAttachmentMenu, setShowAttachmentMenu] = useState(false);
  const [showExtrasPanel, setShowExtrasPanel] = useState(false);
  const [extrasTab, setExtrasTab] = useState<ExtrasTab>('emoji');
  const inputRef = useRef<TextInput>(null);
  const inputFocusedRef = useRef(false);
  // Последняя известная позиция курсора. null = поле ещё не получало фокус,
  // тогда эмодзи добавляется в конец (поведение compact UI).
  const selectionRef = useRef<{ start: number; end: number } | null>(null);
  const [selectionOverride, setSelectionOverride] = useState<{ start: number; end: number } | null>(null);
  const recordingStartRef = useRef<Promise<void> | null>(null);
  const recordingActiveRef = useRef(false);
  const cancelledRef = useRef(false);
  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
  });
  const recorderState = useAudioRecorderState(recorder, 200);

  // Каждое изменение текста дублируем в черновик чата: закрытие экрана
  // или сворачивание приложения больше не теряет набранное.
  const updateText = (value: string) => {
    if (value.trim() && value !== text) onTyping?.();
    setText(value);
    if (chatId) useChatStore.getState().setDraft(chatId, value);
  };

  // Смена чата (navigate /chat/a → /chat/b без размонтирования экрана)
  React.useEffect(() => {
    if (!chatId) return;
    setText(useChatStore.getState().drafts[chatId] ?? '');
    selectionRef.current = null;
  }, [chatId]);

  // Pre-fill text when editing starts
  React.useEffect(() => {
    if (editingMessage?.text) {
      setText(editingMessage.text);
      selectionRef.current = null;
    }
  }, [editingMessage?.id]);

  const handleSend = () => {
    if (text.trim()) {
      const msg = text.trim();

      // If editing, confirm the edit instead of sending new
      if (editingMessage && onEditConfirm) {
        onEditConfirm(editingMessage.id, msg);
        updateText('');
        return;
      }

      onSend(msg);
      updateText('');
      trigger('light');

      if (msg.includes('@NexusAI')) {
        console.log('Intercepted @NexusAI mention. Sending to AI server...');
      }
    }
  };

  const handleInputKeyPress = (event: any) => {
    // Desktop behavior: Enter sends, Shift+Enter inserts a newline.
    if (Platform.OS !== 'web') return;
    // react-native-web passes the DOM event itself; React DOM exposes it as
    // `nativeEvent`. Accept both so the handler survives either shape.
    const keyEvent = event?.nativeEvent ?? event;
    // Never send while an IME is composing (Cyrillic, CJK, dead keys): Enter
    // there confirms the composition, not the message.
    if (keyEvent?.isComposing) return;
    if (keyEvent?.key !== 'Enter' || keyEvent?.shiftKey) return;
    event.preventDefault?.();
    handleSend();
  };

  const animateSendPress = (pressed: boolean) => {
    if (reduceMotion) return;
    sendScale.value = withSpring(pressed ? 0.86 : 1, {
      damping: 18,
      stiffness: 320,
      mass: 0.6,
    });
  };

  const handleLongPress = () => {
    if (text.trim() && onLongPressSend) {
      onLongPressSend(text.trim());
      updateText('');
    }
  };

  const handlePickImage = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      platformAlert('Галерея недоступна', 'Разрешите доступ к фотографиям в настройках устройства.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: false,
      allowsMultipleSelection: true,
      selectionLimit: 10,
      quality: 0.9,
    });
    if (!res.canceled && res.assets.length > 0) {
      res.assets.forEach((asset) => onSend(asset.uri, true, 'image'));
      setShowAttachmentMenu(false);
    }
  };

  const handleTakePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      platformAlert('Камера недоступна', 'Разрешите доступ к камере в настройках устройства.');
      return;
    }
    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.9,
    });
    if (!res.canceled && res.assets[0]) {
      onSend(res.assets[0].uri, true, 'image');
      setShowAttachmentMenu(false);
    }
  };

  const handlePickFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (!result.canceled && result.assets[0] && onSendFile) {
        const file = result.assets[0];
        onSendFile(file.uri, file.name, file.mimeType, file.size);
        setShowAttachmentMenu(false);
      }
    } catch (error: any) {
      platformAlert('Файл недоступен', error?.message || 'Не удалось открыть выбор файла.');
    }
  };

  const closeExtrasPanel = () => {
    setShowExtrasPanel(false);
  };

  const handleAttachPress = async () => {
    setShowAttachmentMenu((visible) => !visible);
    closeExtrasPanel();
  };

  const openGifPicker = () => {
    setShowAttachmentMenu(false);
    onOpenGifPicker?.();
  };

  const openStickerMaker = () => {
    setShowAttachmentMenu(false);
    onOpenStickerMaker?.();
  };

  const toggleExtrasPanel = () => {
    setShowAttachmentMenu(false);
    if (showExtrasPanel) {
      setShowExtrasPanel(false);
      // Закрытие панели возвращает клавиатуру — в компактном стиле.
      inputRef.current?.focus();
      return;
    }
    Keyboard.dismiss();
    setShowExtrasPanel(true);
  };

  /**
   * Вставка эмодзи в позицию курсора, а не в конец строки. Панель остаётся
   * открытой, поэтому можно добавить несколько эмодзи подряд.
   */
  const addEmoji = (emoji: string) => {
    const current = text;
    const selection = selectionRef.current;
    const start = selection ? Math.min(selection.start, current.length) : current.length;
    const end = selection ? Math.min(selection.end, current.length) : current.length;
    const next = `${current.slice(0, start)}${emoji}${current.slice(end)}`;
    const cursor = start + emoji.length;
    updateText(next);
    selectionRef.current = { start: cursor, end: cursor };
    setSelectionOverride({ start: cursor, end: cursor });
    trigger('light');
  };

  const handleStickerPress = (uri: string) => {
    onSendSticker?.(uri);
    trigger('light');
  };

  const handleMicPressIn = async () => {
    if (!onSendAudio || recordingActiveRef.current || recordingStartRef.current) return;
    cancelledRef.current = false;

    const startPromise = (async () => {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        throw new Error('Разрешите доступ к микрофону в настройках устройства.');
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();

      // Пользователь мог нажать «Отмена», пока открывался диалог разрешений.
      if (cancelledRef.current) {
        try { await recorder.stop(); } catch {}
        try { await setAudioModeAsync({ allowsRecording: false }); } catch {}
        return;
      }

      recordingActiveRef.current = true;
      setIsRecording(true);
      trigger('medium');
    })();

    recordingStartRef.current = startPromise;
    try {
      await startPromise;
    } catch (error: any) {
      recordingActiveRef.current = false;
      setIsRecording(false);
      platformAlert('Микрофон недоступен', error?.message || 'Не удалось начать запись.');
    } finally {
      recordingStartRef.current = null;
    }
  };

  const finishRecording = async (send: boolean) => {
    const startPromise = recordingStartRef.current;
    if (startPromise) {
      try { await startPromise; } catch { return; }
    }
    if (!recordingActiveRef.current) return;

    recordingActiveRef.current = false;
    setIsRecording(false);
    try {
      await recorder.stop();
      if (!send) return;

      const uri = recorder.uri;
      const duration = Math.max(0, Math.round((recorder.currentTime || recorderState.durationMillis / 1000) * 10) / 10);
      if (uri && duration >= 0.4) {
        onSendAudio?.(uri, duration);
        trigger('success');
      } else {
        platformAlert('Голосовое сообщение', 'Запись слишком короткая. Удерживайте кнопку дольше.');
      }
    } catch (error: any) {
      if (send) {
        platformAlert('Ошибка записи', error?.message || 'Не удалось сохранить голосовое сообщение.');
      }
    } finally {
      try { await setAudioModeAsync({ allowsRecording: false }); } catch {}
    }
  };

  const handleMicPressOut = async () => {
    if (cancelledRef.current) return;
    await finishRecording(true);
  };

  const cancelRecording = () => {
    cancelledRef.current = true;
    setIsRecording(false);
    trigger('light');
    // Если запись ещё стартует, finishRecording дождётся старта и остановит её.
    void finishRecording(false);
  };

  const meteringLevel = (() => {
    const metering = recorderState.metering;
    if (typeof metering !== 'number' || !Number.isFinite(metering)) return 0.3;
    // metering приходит в dBFS (примерно -160…0). Для полосок достаточно
    // диапазона -50…0 дБ.
    return Math.max(0, Math.min(1, (metering + 50) / 50));
  })();

  return (
    <GlassSurface style={[styles.container, { borderTopColor: colors.border }]} intensity={26}>
      {!isOnline && (
        <View style={[styles.offlineBanner, { backgroundColor: colors.warning + '20', borderColor: colors.warning + '55' }]}>
          <Ionicons name="cloud-offline-outline" size={16} color={colors.warning} />
          <Text style={[styles.offlineText, { color: colors.warning }]} accessibilityLiveRegion="polite">
            Нет сети — сообщения сохранятся и отправятся позже
          </Text>
        </View>
      )}
      {showAttachmentMenu && (
        <View style={[styles.attachmentMenu, compactMenu && styles.attachmentMenuCompact, { borderColor: colors.border }]}>
          <TouchableOpacity
            style={[styles.attachmentMenuItem, compactMenu && styles.attachmentMenuItemCompact]}
            onPress={handlePickImage}
            accessibilityRole="button"
            accessibilityLabel="Фото"
            hitSlop={6}
          >
            <Ionicons name="images-outline" size={21} color={colors.primary} />
            <Text style={[styles.attachmentMenuText, { color: colors.text }]}>Фото</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.attachmentMenuItem, compactMenu && styles.attachmentMenuItemCompact]}
            onPress={handleTakePhoto}
            accessibilityRole="button"
            accessibilityLabel="Камера"
            hitSlop={6}
          >
            <Ionicons name="camera-outline" size={21} color={colors.primary} />
            <Text style={[styles.attachmentMenuText, { color: colors.text }]}>Камера</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.attachmentMenuItem, compactMenu && styles.attachmentMenuItemCompact]}
            onPress={handlePickFile}
            accessibilityRole="button"
            accessibilityLabel="Файл"
            hitSlop={6}
          >
            <Ionicons name="document-attach-outline" size={21} color={colors.primary} />
            <Text style={[styles.attachmentMenuText, { color: colors.text }]}>Файл</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.attachmentMenuItem, compactMenu && styles.attachmentMenuItemCompact]}
            onPress={openGifPicker}
            accessibilityRole="button"
            accessibilityLabel="GIF"
            hitSlop={6}
          >
            <Ionicons name="film-outline" size={21} color={colors.primary} />
            <Text style={[styles.attachmentMenuText, { color: colors.text }]}>GIF</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.attachmentMenuItem, compactMenu && styles.attachmentMenuItemCompact]}
            onPress={openStickerMaker}
            accessibilityRole="button"
            accessibilityLabel="Стикер"
            hitSlop={6}
          >
            <Ionicons name="happy-outline" size={21} color={colors.primary} />
            <Text style={[styles.attachmentMenuText, { color: colors.text }]}>Стикер</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.attachmentMenuItem, compactMenu && styles.attachmentMenuItemCompact]}
            onPress={() => { setShowAttachmentMenu(false); onOpenVideoNote?.(); }}
            accessibilityRole="button"
            accessibilityLabel="Видеосообщение"
            hitSlop={6}
          >
            <Ionicons name="radio-button-on-outline" size={21} color={colors.primary} />
            <Text style={[styles.attachmentMenuText, { color: colors.text }]}>Кружок</Text>
          </TouchableOpacity>
        </View>
      )}

      {showExtrasPanel && (
        <ChatExtrasPanel
          tab={extrasTab}
          onChangeTab={setExtrasTab}
          onEmoji={addEmoji}
          onSticker={handleStickerPress}
          onCreateSticker={openStickerMaker}
        />
      )}

      {/* Edit Banner */}
      {editingMessage && (
        <View style={[styles.replyBanner, { borderLeftColor: '#F59E0B' }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.replyBannerTitle, { color: '#F59E0B' }]}>
              ✏️ Редактирование
            </Text>
            <Text style={[styles.replyBannerText, { color: colors.textSecondary }]} numberOfLines={1}>
              {editingMessage.text}
            </Text>
          </View>
          <TouchableOpacity
            onPress={onCancelEdit}
            style={styles.cancelReplyButton}
            accessibilityRole="button"
            accessibilityLabel="Отменить редактирование сообщения"
            hitSlop={10}
          >
            <Ionicons name="close-circle" size={20} color={colors.textTertiary} />
          </TouchableOpacity>
        </View>
      )}

      {/* Reply Banner */}
      {replyingToMessage && !editingMessage && (
        <View style={[styles.replyBanner, { borderLeftColor: colors.primary }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.replyBannerTitle, { color: colors.primary }]}>
              Ответ пользователю
            </Text>
            <Text style={[styles.replyBannerText, { color: colors.textSecondary }]} numberOfLines={1}>
              {replyingToMessage.text || 'Вложение'}
            </Text>
          </View>
          <TouchableOpacity
            onPress={onCancelReply}
            style={styles.cancelReplyButton}
            accessibilityRole="button"
            accessibilityLabel="Отменить ответ на сообщение"
            hitSlop={10}
          >
            <Ionicons name="close-circle" size={20} color={colors.textTertiary} />
          </TouchableOpacity>
        </View>
      )}

      <View style={styles.inputRow}>
      <TouchableOpacity
        style={[styles.attachButton, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth }]}
        activeOpacity={0.6}
        onPress={handleAttachPress}
        accessibilityRole="button"
        accessibilityLabel="Вложения"
        accessibilityHint="Открывает меню вложений"
        accessibilityState={{ expanded: showAttachmentMenu }}
        hitSlop={4}
      >
        <Ionicons name="attach" size={25} color={colors.primary} />
      </TouchableOpacity>

      <View
        style={[
          styles.inputContainer,
          { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
        ]}
      >
        {isRecording ? (
          <View style={styles.recordingContainer}>
            <View style={styles.recordingDot} />
            <Text style={[styles.recordingTime, { color: colors.text }]}>
              {formatRecordingTime(recorderState.durationMillis)}
            </Text>
            <View style={styles.waveform}>
              {Array.from({ length: LIVE_BAR_COUNT }, (_, index) => {
                const shape = 0.4 + 0.6 * Math.abs(Math.sin((index + 1) * 1.37));
                const height = 4 + Math.round(meteringLevel * shape * 22);
                return (
                  <View
                    key={index}
                    style={[styles.waveBar, { height, backgroundColor: colors.primary }]}
                  />
                );
              })}
            </View>
            <TouchableOpacity
              style={styles.cancelRecordingButton}
              onPress={cancelRecording}
              accessibilityRole="button"
              accessibilityLabel="Отменить запись голосового сообщения"
              hitSlop={10}
            >
              <Ionicons name="close-circle" size={22} color={colors.error} />
            </TouchableOpacity>
          </View>
        ) : (
          <TextInput
            ref={inputRef}
            style={[styles.input, { color: colors.text }]}
            placeholder="Сообщение..."
            placeholderTextColor={colors.textTertiary}
            value={text}
            onChangeText={updateText}
            onKeyPress={handleInputKeyPress}
            selection={selectionOverride ?? undefined}
            onSelectionChange={(event) => {
              if (inputFocusedRef.current) {
                selectionRef.current = event.nativeEvent.selection;
              }
              if (selectionOverride) setSelectionOverride(null);
            }}
            onFocus={() => {
              inputFocusedRef.current = true;
              closeExtrasPanel();
              setShowAttachmentMenu(false);
            }}
            onBlur={() => {
              inputFocusedRef.current = false;
            }}
            multiline
            maxLength={1000}
            accessibilityLabel="Поле сообщения"
          />
        )}
        {!isRecording && (
          <TouchableOpacity
            style={styles.emojiButton}
            activeOpacity={0.6}
            onPress={toggleExtrasPanel}
            accessibilityRole="button"
            accessibilityLabel={showExtrasPanel ? 'Скрыть эмодзи и стикеры' : 'Открыть эмодзи и стикеры'}
            accessibilityState={{ expanded: showExtrasPanel }}
            hitSlop={6}
          >
            <Ionicons
              name={showExtrasPanel ? 'close' : 'happy-outline'}
              size={24}
              color={showExtrasPanel ? colors.primary : colors.icon}
            />
          </TouchableOpacity>
        )}
      </View>

      {text.trim() ? (
        <Animated.View
          entering={reduceMotion ? undefined : FadeIn.duration(120)}
          style={[styles.sendButtonWrap, sendButtonStyle]}
        >
          <TouchableOpacity
            style={[styles.sendButton, { backgroundColor: editingMessage ? '#F59E0B' : colors.primary }]}
            activeOpacity={0.7}
            onPress={handleSend}
            onLongPress={handleLongPress}
            onPressIn={() => animateSendPress(true)}
            onPressOut={() => animateSendPress(false)}
            accessibilityRole="button"
            accessibilityLabel={editingMessage ? 'Сохранить изменения' : 'Отправить сообщение'}
            accessibilityHint={onLongPressSend ? 'Долгое нажатие — отправить капсулу времени' : undefined}
          >
            <Ionicons name={editingMessage ? "checkmark" : "arrow-up"} size={20} color="#FFFFFF" />
          </TouchableOpacity>
        </Animated.View>
      ) : (
        <Animated.View
          entering={reduceMotion ? undefined : FadeIn.duration(120)}
          style={styles.sendButtonWrap}
        >
          <TouchableOpacity
            style={[styles.micButton, isRecording && { backgroundColor: '#FF3B30' }]}
            activeOpacity={0.7}
            onPressIn={handleMicPressIn}
            onPressOut={handleMicPressOut}
            accessibilityRole="button"
            accessibilityLabel={isRecording ? 'Закончить запись' : 'Записать голосовое сообщение'}
            accessibilityHint="Удерживайте кнопку, чтобы записать, отпустите, чтобы отправить"
            accessibilityState={{ disabled: !onSendAudio }}
          >
            <Ionicons name="mic-outline" size={24} color={isRecording ? "#FFF" : colors.primary} />
          </TouchableOpacity>
        </Animated.View>
      )}
      </View>
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: Layout.spacing.md,
    paddingTop: Layout.spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    // Инсеты низа берёт SafeAreaView экрана чата; тут только «воздух» поля.
    paddingBottom: 12,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 14,
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: 7,
    marginBottom: Layout.spacing.sm,
  },
  offlineText: {
    flex: 1,
    fontSize: 12,
    fontWeight: Layout.fontWeight.medium,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  attachmentMenu: {
    flexDirection: 'row',
    alignSelf: 'stretch',
    marginBottom: Layout.spacing.sm,
    borderRadius: 14,
    paddingHorizontal: 4,
    paddingVertical: 4,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  // Узкие экраны: перенос на вторую строку, иконка над подписью.
  attachmentMenuCompact: {
    flexWrap: 'wrap',
  },
  attachmentMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 5,
  },
  attachmentMenuItemCompact: {
    flexDirection: 'column',
    flex: 0,
    flexBasis: '33.33%',
    paddingVertical: 8,
    gap: 3,
  },
  attachmentMenuText: {
    fontSize: 13,
    fontWeight: '600',
  },
  attachButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 4,
    marginBottom: 2,
  },
  inputContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    minHeight: 44,
    maxHeight: 120,
    paddingHorizontal: Layout.spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    fontSize: 15,
    paddingTop: Platform.OS === 'ios' ? 10 : 8,
    paddingBottom: Platform.OS === 'ios' ? 10 : 8,
    minHeight: 40,
    textAlignVertical: 'center',
  },
  emojiButton: {
    padding: 6,
    alignSelf: 'center',
  },
  sendButtonWrap: {
    marginLeft: Layout.spacing.sm,
    marginBottom: 2,
  },
  sendButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordingContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.sm,
    gap: 6,
  },
  recordingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FF3B30',
  },
  recordingTime: {
    fontSize: 13,
    fontWeight: Layout.fontWeight.semibold,
    fontVariant: ['tabular-nums'],
    minWidth: 34,
  },
  waveform: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 3,
  },
  waveBar: {
    width: 3,
    borderRadius: 1.5,
  },
  cancelRecordingButton: {
    padding: 2,
    marginLeft: 2,
  },
  replyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Layout.spacing.sm,
    marginBottom: Layout.spacing.sm,
    borderLeftWidth: 3,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderRadius: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  replyBannerTitle: {
    fontSize: 12,
    fontWeight: 'bold',
    marginBottom: 2,
  },
  replyBannerText: {
    fontSize: 13,
  },
  cancelReplyButton: {
    padding: 4,
  },
});
