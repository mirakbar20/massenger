// ============================================================
// VideoNoteBubble — circular video message with live progress
// ============================================================
// Tap to play/pause, progress ring around the circle, mute toggle and a
// duration badge. The 214px circle is intentionally unchanged.

import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useEvent } from 'expo';
import { useVideoPlayer, VideoView } from 'expo-video';
import Svg, { Circle } from 'react-native-svg';
import { Layout } from '@/constants/Layout';
import type { Message } from '@/types';
import { useSignedMediaUrl } from '@/hooks/useSignedMediaUrl';
import { formatAudioTime } from './VoiceMessageBubble';

const SIZE = 214;
const STROKE = 3;
const RADIUS = SIZE / 2 - STROKE / 2 - 1;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

interface VideoNoteBubbleProps {
  message: Message;
  isOwn: boolean;
  colors: any;
}

export function VideoNoteBubble({ message, isOwn, colors }: VideoNoteBubbleProps) {
  const { uri: videoUri } = useSignedMediaUrl(message.text);
  const player = useVideoPlayer(videoUri || null, (videoPlayer) => {
    videoPlayer.loop = false;
    videoPlayer.timeUpdateEventInterval = 0.1;
  });

  const { isPlaying } = useEvent(player, 'playingChange', {
    isPlaying: player.playing,
  });
  const { currentTime } = useEvent(player, 'timeUpdate', {
    currentTime: player.currentTime,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  });
  const { muted } = useEvent(player, 'mutedChange', {
    muted: player.muted,
  });

  const duration = Number(message.metadata?.duration) || player.duration || 0;
  const progress = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;

  const togglePlayback = () => {
    if (!message.text) return;
    if (isPlaying) {
      player.pause();
      return;
    }
    if (duration > 0 && currentTime >= duration - 0.1) {
      player.currentTime = 0;
    }
    player.play();
  };

  const toggleMute = () => {
    player.muted = !muted;
  };

  return (
    <View style={styles.container}>
      <VideoView
        player={player}
        style={styles.video}
        contentFit="cover"
        nativeControls={false}
      />

      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={togglePlayback}
        accessibilityRole="button"
        accessibilityLabel={
          isPlaying ? 'Приостановить видеосообщение' : 'Воспроизвести видеосообщение'
        }
      />

      <Svg
        width={SIZE}
        height={SIZE}
        style={styles.ring}
        pointerEvents="none"
      >
        <Circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          stroke="rgba(255,255,255,0.28)"
          strokeWidth={STROKE}
          fill="none"
        />
        <Circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          stroke={isOwn ? '#FFFFFF' : colors.primary}
          strokeWidth={STROKE}
          fill="none"
          strokeDasharray={`${CIRCUMFERENCE} ${CIRCUMFERENCE}`}
          strokeDashoffset={CIRCUMFERENCE * (1 - progress)}
          strokeLinecap="round"
          transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
        />
      </Svg>

      {!isPlaying && (
        <View pointerEvents="none" style={styles.centerOverlay}>
          <View style={styles.playBadge}>
            <Ionicons name="play" size={28} color="#FFFFFF" style={styles.playIcon} />
          </View>
        </View>
      )}

      <View pointerEvents="none" style={styles.durationBadge}>
        <Ionicons name="videocam" size={13} color="#FFFFFF" />
        <Text style={styles.durationText}>{formatAudioTime(duration)}</Text>
      </View>

      <Pressable
        onPress={toggleMute}
        hitSlop={8}
        style={styles.muteButton}
        accessibilityRole="button"
        accessibilityLabel={muted ? 'Включить звук' : 'Выключить звук'}
      >
        <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={15} color="#FFFFFF" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    overflow: 'hidden',
    backgroundColor: '#161622',
  },
  video: {
    width: '100%',
    height: '100%',
  },
  ring: {
    ...StyleSheet.absoluteFill,
  },
  centerOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playBadge: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.38)',
  },
  playIcon: {
    marginLeft: 2,
  },
  durationBadge: {
    position: 'absolute',
    right: 16,
    bottom: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Layout.radius.chip,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  durationText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: Layout.fontWeight.semibold,
  },
  muteButton: {
    position: 'absolute',
    left: 16,
    bottom: 18,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
});
