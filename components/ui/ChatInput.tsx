// ============================================================
// ChatInput — Input area for sending messages
// ============================================================

import React, { useState } from 'react';
import {
  View,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  Platform,
  Text,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import * as ImagePicker from 'expo-image-picker';
import { platformAlert } from '@/lib/platformAlert';

interface ChatInputProps {
  onSend: (text: string, isImage?: boolean, type?: 'text' | 'gif' | 'image') => void;
  onLongPressSend?: (text: string) => void;
  onOpenStickerMaker?: () => void;
  onOpenGifPicker?: () => void;
  replyingToMessage?: any;
  onCancelReply?: () => void;
  editingMessage?: any;
  onCancelEdit?: () => void;
  onEditConfirm?: (messageId: string, newText: string) => void;
  onTyping?: () => void;
}

export function ChatInput({ onSend, onLongPressSend, onOpenStickerMaker, onOpenGifPicker, replyingToMessage, onCancelReply, editingMessage, onCancelEdit, onEditConfirm, onTyping }: ChatInputProps) {
  const { colors } = useAppTheme();
  const [text, setText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);

  // Pre-fill text when editing starts
  React.useEffect(() => {
    if (editingMessage?.text) {
      setText(editingMessage.text);
    }
  }, [editingMessage?.id]);

  const handleSend = () => {
    if (text.trim()) {
      const msg = text.trim();
      
      // If editing, confirm the edit instead of sending new
      if (editingMessage && onEditConfirm) {
        onEditConfirm(editingMessage.id, msg);
        setText('');
        return;
      }
      
      onSend(msg);
      setText('');

      if (msg.includes('@NexusAI')) {
        console.log('Intercepted @NexusAI mention. Sending to AI server...');
      }
    }
  };

  const handleLongPress = () => {
    if (text.trim() && onLongPressSend) {
      onLongPressSend(text.trim());
      setText('');
    }
  };

  const handleAttachPress = async () => {
    if (Platform.OS === 'web') {
      if (onOpenGifPicker) {
        onOpenGifPicker();
      }
      return;
    }

    platformAlert(
      'Вложения',
      undefined,
      [
        { text: 'Галерея', onPress: async () => {
            const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (status === 'granted') {
              const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images });
              if (!res.canceled && res.assets[0]) {
                onSend(res.assets[0].uri, true);
              }
            }
        }},
        { text: 'GIF', onPress: () => {
            if (onOpenGifPicker) onOpenGifPicker();
        }},
        { text: 'Стикер', onPress: () => {
            if (onOpenStickerMaker) onOpenStickerMaker();
        }},
      ]
    );
  };

  // Voice messages are not implemented yet — real recording needs expo-audio
  // + upload. Show an honest "coming soon" instead of a fake recording.
  const handleMicPressIn = () => {
    platformAlert('Скоро', 'Голосовые сообщения появятся в следующем обновлении.');
  };

  const handleMicPressOut = () => {
    if (isRecording) setIsRecording(false);
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
        },
      ]}
    >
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
          <TouchableOpacity onPress={onCancelEdit} style={styles.cancelReplyButton}>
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
          <TouchableOpacity onPress={onCancelReply} style={styles.cancelReplyButton}>
            <Ionicons name="close-circle" size={20} color={colors.textTertiary} />
          </TouchableOpacity>
        </View>
      )}
      
      <View style={styles.inputRow}>
        <TouchableOpacity
        style={styles.attachButton}
        activeOpacity={0.6}
        onPress={handleAttachPress}
      >
        <Ionicons name="add" size={28} color={colors.primary} />
      </TouchableOpacity>
      
      <View
        style={[
          styles.inputContainer,
          { backgroundColor: colors.surfaceSecondary },
        ]}
      >
        {isRecording ? (
          <View style={styles.recordingContainer}>
            <View style={styles.recordingDot} />
            <Text style={{ color: colors.text }}>Запись...</Text>
            {/* Mock Waveform */}
            <View style={styles.waveform}>
              {[1,2,3,4,5,6].map(i => (
                <View key={i} style={[styles.waveBar, { height: Math.random() * 15 + 5, backgroundColor: colors.primary }]} />
              ))}
            </View>
          </View>
        ) : (
          <TextInput
            style={[styles.input, { color: colors.text }]}
            placeholder="Сообщение..."
            placeholderTextColor={colors.textTertiary}
            value={text}
            onChangeText={(t) => { setText(t); if (t) onTyping?.(); }}
            multiline
            maxLength={1000}
            onKeyPress={(e: any) => {
              // Web: Enter отправляет, Shift+Enter — новая строка
              if (Platform.OS === 'web' && e.nativeEvent?.key === 'Enter' && !e.nativeEvent?.shiftKey) {
                e.preventDefault?.();
                handleSend();
              }
            }}
          />
        )}
        {!isRecording && (
          <TouchableOpacity
            style={styles.emojiButton}
            activeOpacity={0.6}
            onPress={() => {
              if (onOpenGifPicker) {
                onOpenGifPicker();
              }
            }}
          >
            <Ionicons name="happy-outline" size={24} color={colors.icon} />
          </TouchableOpacity>
        )}
      </View>

      {text.trim() ? (
        <TouchableOpacity
          style={[styles.sendButton, { backgroundColor: editingMessage ? '#F59E0B' : colors.primary }]}
          activeOpacity={0.7}
          onPress={handleSend}
        >
          <Ionicons name={editingMessage ? "checkmark" : "arrow-up"} size={20} color="#FFFFFF" />
        </TouchableOpacity>
      ) : (
        <TouchableOpacity
          style={[styles.micButton, isRecording && { backgroundColor: '#FF3B30' }]}
          activeOpacity={0.7}
          onPressIn={handleMicPressIn}
          onPressOut={handleMicPressOut}
        >
          <Ionicons name="mic-outline" size={24} color={isRecording ? "#FFF" : colors.primary} />
        </TouchableOpacity>
      )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: Layout.spacing.sm,
    paddingVertical: Layout.spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingBottom: Platform.OS === 'ios' ? Layout.spacing['2xl'] : Layout.spacing.sm,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  attachButton: {
    padding: Layout.spacing.xs,
    marginRight: Layout.spacing.xs,
    marginBottom: Layout.spacing.xs,
  },
  inputContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderRadius: 20,
    minHeight: 40,
    maxHeight: 120,
    paddingHorizontal: Layout.spacing.md,
  },
  input: {
    flex: 1,
    fontSize: Layout.fontSize.md,
    paddingTop: Platform.OS === 'ios' ? 10 : 8,
    paddingBottom: Platform.OS === 'ios' ? 10 : 8,
    minHeight: 40,
  },
  emojiButton: {
    padding: Layout.spacing.xs,
    marginBottom: 6,
  },
  sendButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: Layout.spacing.sm,
    marginBottom: 2,
  },
  micButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: Layout.spacing.sm,
    marginBottom: 2,
  },
  recordingContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.sm,
  },
  recordingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FF3B30',
    marginRight: Layout.spacing.sm,
  },
  waveform: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 'auto',
    marginRight: Layout.spacing.md,
    gap: 3,
  },
  waveBar: {
    width: 3,
    borderRadius: 1.5,
  },
  replyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Layout.spacing.sm,
    marginBottom: Layout.spacing.sm,
    borderLeftWidth: 3,
    backgroundColor: 'rgba(0,0,0,0.02)',
    borderRadius: 8,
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
