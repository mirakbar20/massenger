// ============================================================
// VoiceMessageBubble — Telegram-style voice message playback
// ============================================================
// Static (but deterministic) waveform, tap-to-seek, and a playback speed
// switcher that remembers the last choice for the current session.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Layout } from '@/constants/Layout';
import type { Message } from '@/types';
import { useSignedMediaUrl } from '@/hooks/useSignedMediaUrl';

const RATES = [1, 1.5, 2] as const;
type PlaybackRate = (typeof RATES)[number];

// Shared between bubbles so switching to 2× applies to the next voice too.
let preferredVoiceRate: PlaybackRate = 1;

const BAR_COUNT = 26;

export function formatAudioTime(seconds: number) {
  const safeSeconds = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(safeSeconds / 60)}:${String(safeSeconds % 60).padStart(2, '0')}`;
}

function waveformFor(seed: string): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < BAR_COUNT; i++) {
    hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
    hash ^= hash >>> 13;
    const value = Math.abs(hash) % 100;
    // Mostly short bars with occasional peaks, like a real voice envelope.
    bars.push(6 + Math.round((value / 100) ** 1.7 * 18));
  }
  return bars;
}

interface VoiceMessageBubbleProps {
  message: Message;
  isOwn: boolean;
  colors: any;
}

export function VoiceMessageBubble({ message, isOwn, colors }: VoiceMessageBubbleProps) {
  const { uri: audioUri } = useSignedMediaUrl(message.text);
  const player = useAudioPlayer(audioUri || undefined, { updateInterval: 200 });
  const status = useAudioPlayerStatus(player);
  const [rate, setRate] = useState<PlaybackRate>(preferredVoiceRate);
  const waveformWidthRef = useRef(0);

  const fallbackDuration = Number(message.metadata?.duration) || 0;
  const duration = status.duration || fallbackDuration;
  const progress = duration > 0 ? Math.min(1, Math.max(0, status.currentTime / duration)) : 0;
  const bars = useMemo(() => waveformFor(message.id), [message.id]);

  useEffect(() => {
    try {
      player.setPlaybackRate(rate);
    } catch {
      // Older native builds may not expose rate control; playback still works.
    }
  }, [player, rate]);

  const togglePlayback = async () => {
    if (!audioUri || !status.isLoaded) return;
    try {
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
      if (status.playing) {
        player.pause();
      } else {
        if (status.didJustFinish || (duration > 0 && status.currentTime >= duration - 0.05)) {
          await player.seekTo(0);
        }
        player.play();
      }
    } catch (error) {
      if (__DEV__) console.warn('Unable to play voice message:', error);
    }
  };

  const seekToSeconds = async (seconds: number) => {
    if (!duration) return;
    try {
      await player.seekTo(Math.min(duration, Math.max(0, seconds)));
    } catch (error) {
      if (__DEV__) console.warn('Unable to seek voice message:', error);
    }
  };

  const handleSeekPress = (event: any) => {
    const width = waveformWidthRef.current || 1;
    const x = Number(
      event?.nativeEvent?.locationX ?? event?.nativeEvent?.offsetX ?? 0,
    );
    void seekToSeconds((Math.min(1, Math.max(0, x / width))) * duration);
  };

  const cycleRate = () => {
    const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
    preferredVoiceRate = next;
    setRate(next);
    try {
      player.setPlaybackRate(next);
    } catch {
      // Ignore unsupported rate changes.
    }
  };

  const activeColor = isOwn ? '#FFFFFF' : colors.primary;
  const inactiveColor = isOwn ? 'rgba(255,255,255,0.35)' : colors.border;
  const secondaryColor = isOwn ? 'rgba(255,255,255,0.8)' : colors.textTertiary;
  const activeBars = Math.round(progress * bars.length);

  return (
    <View style={styles.container}>
      <Pressable
        onPress={togglePlayback}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={
          status.playing ? 'Поставить голосовое сообщение на паузу' : 'Воспроизвести голосовое сообщение'
        }
      >
        <Ionicons
          name={status.playing ? 'pause-circle' : status.isBuffering ? 'hourglass-outline' : 'play-circle'}
          size={34}
          color={activeColor}
        />
      </Pressable>

      <View style={styles.body}>
        <Pressable
          onLayout={(event) => {
            waveformWidthRef.current = event.nativeEvent.layout.width;
          }}
          onPress={handleSeekPress}
          style={styles.waveform}
          accessibilityRole="adjustable"
          accessibilityLabel="Позиция голосового сообщения"
          accessibilityValue={{
            min: 0,
            max: Math.round(duration),
            now: Math.round(status.currentTime),
            text: `${formatAudioTime(status.currentTime)} из ${formatAudioTime(duration)}`,
          }}
          accessibilityActions={[
            { name: 'increment', label: 'Вперёд на 10 секунд' },
            { name: 'decrement', label: 'Назад на 10 секунд' },
          ]}
          onAccessibilityAction={(event) => {
            const delta = event.nativeEvent.actionName === 'increment' ? 10 : -10;
            void seekToSeconds(status.currentTime + delta);
          }}
        >
          {bars.map((height, index) => (
            <View
              key={index}
              style={[
                styles.waveBar,
                {
                  height,
                  backgroundColor: index < activeBars ? activeColor : inactiveColor,
                },
              ]}
            />
          ))}
        </Pressable>

        <View style={styles.metaRow}>
          <Text style={[styles.time, { color: secondaryColor }]}>
            {formatAudioTime(status.currentTime)} / {formatAudioTime(duration)}
          </Text>
          <Pressable
            onPress={cycleRate}
            hitSlop={6}
            style={[styles.ratePill, { borderColor: isOwn ? 'rgba(255,255,255,0.45)' : colors.border }]}
            accessibilityRole="button"
            accessibilityLabel={`Скорость воспроизведения ${rate}×`}
            accessibilityHint="Нажмите, чтобы изменить скорость"
          >
            <Text style={[styles.rateText, { color: secondaryColor }]}>{rate}×</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
    minWidth: 190,
  },
  body: {
    flex: 1,
    gap: 3,
  },
  waveform: {
    height: 26,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  waveBar: {
    width: 3,
    borderRadius: 1.5,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Layout.spacing.sm,
  },
  time: {
    fontSize: 10,
  },
  ratePill: {
    minWidth: 28,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: Layout.radius.xs + 2,
    borderWidth: StyleSheet.hairlineWidth,
  },
  rateText: {
    fontSize: 10,
    fontWeight: Layout.fontWeight.semibold,
  },
});
