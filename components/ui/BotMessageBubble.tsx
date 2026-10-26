import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import type { Message, InlineKeyboardButton } from '@/types';

interface BotMessageBubbleProps {
  message: Message;
  onCallbackQuery?: (data: string) => void;
  onUrlPress?: (url: string) => void;
}

export function BotMessageBubble({ message, onCallbackQuery, onUrlPress }: BotMessageBubbleProps) {
  const { colors } = useAppTheme();

  return (
    <View style={styles.container}>
      {/* Пузырь сообщения бота */}
      <View style={[styles.bubble, { backgroundColor: colors.surface, borderTopLeftRadius: 4 }]}>
        <Text style={[styles.aiBadge, { color: colors.primary }]}>⚡ AI</Text>
        <Text style={[styles.text, { color: colors.text }]}>{message.text}</Text>
        <Text style={[styles.time, { color: colors.textTertiary }]}>
          {new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </Text>
      </View>

      {/* Инлайн-клавиатура (кнопки) */}
      {message.inlineKeyboard && message.inlineKeyboard.length > 0 && (
        <View style={styles.keyboardContainer}>
          {message.inlineKeyboard.map((row, rowIndex) => (
            <View key={rowIndex} style={styles.row}>
              {row.map((btn, btnIndex) => (
                <TouchableOpacity
                  key={btnIndex}
                  style={[styles.button, { backgroundColor: colors.surface, borderColor: colors.border }]}
                  onPress={() => {
                    if (btn.url && onUrlPress) onUrlPress(btn.url);
                    else if (btn.callbackData && onCallbackQuery) onCallbackQuery(btn.callbackData);
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.buttonText, { color: colors.primary }]} numberOfLines={1}>
                    {btn.text}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginVertical: 4,
    maxWidth: '85%',
    alignSelf: 'flex-start', // Бот всегда слева
  },
  bubble: {
    padding: 12,
    borderRadius: 14,
    paddingBottom: 20,
    position: 'relative',
  },
  aiBadge: {
    fontSize: 10,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  text: {
    fontSize: 15,
    lineHeight: 20,
  },
  time: {
    fontSize: 10,
    position: 'absolute',
    bottom: 4,
    right: 12,
  },
  keyboardContainer: {
    marginTop: 4,
    gap: 4,
  },
  row: {
    flexDirection: 'row',
    gap: 4,
  },
  button: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    fontSize: 14,
    fontWeight: '500',
  },
});
