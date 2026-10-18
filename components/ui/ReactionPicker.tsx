import React, { useEffect, useState } from 'react';
import { View, StyleSheet, Pressable, Text } from 'react-native';
import Animated, { 
  useSharedValue, 
  useAnimatedStyle, 
  withSpring, 
  withDelay, 
  withTiming, 
  FadeIn
} from 'react-native-reanimated';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];
const ALL_REACTIONS = [
  ...QUICK_REACTIONS,
  '👏', '🎉', '🔥', '😍', '🤔', '🤯', '😎', '🥳', '😡', '💔', '✅', '❌',
  '💯', '🙌', '👀', '💪', '🤝', '😴', '🤗', '😱', '😭', '🤦', '🤷', '🚀',
];

interface ReactionPickerProps {
  onSelectReaction: (emoji: string) => void;
  onDismiss: () => void;
}

export function ReactionPicker({ onSelectReaction, onDismiss }: ReactionPickerProps) {
  const scale = useSharedValue(0.5);
  const opacity = useSharedValue(0);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    scale.value = withSpring(1, { damping: 15, stiffness: 200 });
    opacity.value = withTiming(1, { duration: 200 });
  }, []);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));

  const handleSelect = (emoji: string) => {
    Haptics.selectionAsync();
    onSelectReaction(emoji);
    onDismiss();
  };

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { zIndex: 100 }]} entering={FadeIn}>
      <BlurView intensity={20} tint="dark" style={StyleSheet.absoluteFill}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onDismiss} />
        
        <View style={styles.container}>
          <Animated.View style={[styles.pickerBox, animatedStyle]}>
            {(expanded ? ALL_REACTIONS : QUICK_REACTIONS).map((emoji, index) => (
              <ReactionButton 
                key={emoji} 
                emoji={emoji} 
                index={index} 
                onPress={() => handleSelect(emoji)} 
              />
            ))}
            <Pressable
              style={styles.moreButton}
              onPress={() => {
                Haptics.selectionAsync();
                setExpanded((value) => !value);
              }}
              accessibilityRole="button"
              accessibilityLabel={expanded ? 'Свернуть реакции' : 'Показать больше реакций'}
            >
              <Ionicons name={expanded ? 'chevron-up' : 'add'} size={24} color="#FFF" />
            </Pressable>
          </Animated.View>
        </View>
      </BlurView>
    </Animated.View>
  );
}

function ReactionButton({ emoji, index, onPress }: { emoji: string, index: number, onPress: () => void }) {
  const itemScale = useSharedValue(0);

  useEffect(() => {
    itemScale.value = withDelay(index * 40, withSpring(1, { damping: 12 }));
  }, []);

  const style = useAnimatedStyle(() => ({
    transform: [{ scale: itemScale.value }]
  }));

  return (
    <Animated.View style={style}>
      <Pressable 
        style={({ pressed }) => [
          styles.emojiButton,
          pressed && { transform: [{ scale: 1.2 }] }
        ]} 
        onPress={onPress}
      >
        <Text style={styles.emojiText}>{emoji}</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pickerBox: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    maxWidth: 360,
    alignItems: 'center',
    backgroundColor: 'rgba(30, 30, 30, 0.85)',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 32,
    gap: 12,
  },
  emojiButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiText: {
    fontSize: 28,
  },
  moreButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  }
});
