// ============================================================
// SmartReplies — Chips with AI generated responses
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
        <Pressable
          style={[
            styles.chip,
            {
              backgroundColor: 'transparent',
              borderColor: '#333',
            },
          ]}
        >
          <Ionicons name="sparkles" size={14} color="#A855F7" />
          <Text style={[styles.text, { color: '#FFF' }]}>Enhanced smart reply</Text>
        </Pressable>
        {replies.map((reply, index) => (
          <Pressable
            key={index}
            style={[
              styles.chip,
              {
                backgroundColor: 'transparent',
                borderColor: '#333',
              },
            ]}
            onPress={() => onSelect(reply)}
          >
            <Text style={[styles.text, { color: '#FFF' }]}>{reply}</Text>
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
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    gap: 6,
  },
  text: {
    fontSize: 13,
    fontWeight: '500',
  },
});
