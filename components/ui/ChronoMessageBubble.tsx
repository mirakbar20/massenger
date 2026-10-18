import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSequence,
  withTiming,
  withSpring,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useAppTheme } from '@/hooks/useAppTheme';
import { MessageBubble } from './MessageBubble';
import type { Message } from '@/types';

// Используем require внутри компонента, чтобы избежать ошибок, если пакет еще не установился
let ConfettiCannon: any = null;
try {
  ConfettiCannon = require('react-native-confetti-cannon').default;
} catch (e) {
  // Игнорируем
}

interface ChronoMessageBubbleProps {
  message: Message;
  isOwn: boolean;
  senderName?: string;
  senderAvatar?: string;
  onUnlock?: (messageId: string) => void;
}

export function ChronoMessageBubble({
  message,
  isOwn,
  senderName,
  senderAvatar,
  onUnlock,
}: ChronoMessageBubbleProps) {
  const { colors } = useAppTheme();
  const [timeLeft, setTimeLeft] = useState<number>(0);
  const [isExploded, setIsExploded] = useState(false);
  
  const shakeTranslation = useSharedValue(0);
  const scale = useSharedValue(1);

  useEffect(() => {
    if (!message.isLocked || !message.unlockAt) return;

    const targetTime = new Date(message.unlockAt).getTime();
    
    const interval = setInterval(() => {
      const now = new Date().getTime();
      const diff = targetTime - now;
      if (diff <= 0) {
        clearInterval(interval);
        setTimeLeft(0);
        // Если время вышло, разблокируем
        if (message.isLocked) {
          setIsExploded(true);
          if (onUnlock) onUnlock(message.id);
        }
      } else {
        setTimeLeft(diff);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [message.unlockAt, message.isLocked]);

  const handlePressLocked = () => {
    // Трясем замок
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    shakeTranslation.value = withSequence(
      withTiming(10, { duration: 50 }),
      withTiming(-10, { duration: 50 }),
      withTiming(10, { duration: 50 }),
      withTiming(0, { duration: 50 })
    );
  };

  const shakeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shakeTranslation.value }, { scale: scale.value }],
  }));

  // Если сообщение уже разблокировано или это не Chrono-сообщение
  if (!message.isLocked) {
    return (
      <View>
        <MessageBubble
          message={message}
          isOwn={isOwn}
          showTail={true}
          senderName={senderName}
          senderAvatar={senderAvatar}
        />
        {/* Конфетти эффект при открытии */}
        {isExploded && ConfettiCannon && (
          <ConfettiCannon count={50} origin={{ x: -10, y: 0 }} fallSpeed={2500} fadeOut />
        )}
      </View>
    );
  }

  // Форматируем оставшееся время
  const days = Math.floor(timeLeft / (1000 * 60 * 60 * 24));
  const hours = Math.floor((timeLeft % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((timeLeft % (1000 * 60 * 60)) / (1000 * 60));
  const seconds = Math.floor((timeLeft % (1000 * 60)) / 1000);

  return (
    <View style={[styles.container, isOwn ? styles.alignRight : styles.alignLeft]}>
      <Pressable onPress={handlePressLocked}>
        <Animated.View
          style={[
            styles.lockedBubble,
            { backgroundColor: isOwn ? colors.primary : colors.surface },
            shakeStyle,
          ]}
        >
          <Ionicons name="lock-closed" size={24} color={isOwn ? '#FFF' : colors.primary} style={styles.icon} />
          <Text style={[styles.title, { color: isOwn ? '#FFF' : colors.text }]}>
            Капсула Времени
          </Text>
          <Text style={[styles.timer, { color: isOwn ? 'rgba(255,255,255,0.8)' : colors.textSecondary }]}>
            {days > 0 ? `${days}д ` : ''}{hours}ч {minutes}м {seconds}с
          </Text>
        </Animated.View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginVertical: 4,
    maxWidth: '75%',
  },
  alignRight: {
    alignSelf: 'flex-end',
  },
  alignLeft: {
    alignSelf: 'flex-start',
  },
  lockedBubble: {
    padding: 12,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(0,0,0,0.05)',
  },
  icon: {
    marginBottom: 8,
  },
  title: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  timer: {
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
});
