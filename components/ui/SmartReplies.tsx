// ============================================================
// SmartReplies — Chips with quick answer suggestions
// (локальные правила по последнему сообщению, без внешнего AI)
// ============================================================

import React from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import Animated, { FadeInDown } from 'react-native-reanimated';

interface SmartRepliesProps {
  replies: string[];
  onSelect: (reply: string) => void;
}

export function SmartReplies({ replies, onSelect }: SmartRepliesProps) {
  const { colors } = useAppTheme();

  if (!replies || replies.length === 0) return null;

  return (
    <Animated.View entering={FadeInDown} style={styles.container}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {replies.map((reply, index) => (
          <Pressable
            key={index}
            style={({ pressed }) => [
              styles.chip,
              {
                backgroundColor: pressed ? colors.surfaceSecondary : 'transparent',
                borderColor: colors.border,
                opacity: pressed ? 0.8 : 1,
                transform: [{ scale: pressed ? 0.98 : 1 }],
              },
            ]}
            onPress={() => onSelect(reply)}
            hitSlop={12}
          >
            <Text style={[styles.text, { color: colors.text }]}>
              {reply}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: Layout.spacing.sm,
  },
  scrollContent: {
    paddingHorizontal: Layout.spacing.sm,
    gap: Layout.spacing.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  text: {
    fontSize: 13,
    fontWeight: '500',
  },
});
