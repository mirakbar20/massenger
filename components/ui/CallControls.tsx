// ============================================================
// CallControls — Video call control panel
// ============================================================

import React from 'react';
import { View, StyleSheet, TouchableOpacity, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';

interface CallControlsProps {
  isMuted: boolean;
  isCameraEnabled: boolean;
  isScreenSharing: boolean;
  allowScreenShare?: boolean;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onFlipCamera: () => void;
  onToggleScreenShare: () => void;
  onEndCall: () => void;
}

export function CallControls({
  isMuted,
  isCameraEnabled,
  isScreenSharing,
  allowScreenShare = true,
  onToggleMute,
  onToggleCamera,
  onFlipCamera,
  onToggleScreenShare,
  onEndCall,
}: CallControlsProps) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { paddingBottom: Platform.OS === 'ios' ? 50 : Math.max(30, insets.bottom + 8) }]}>
      <View style={styles.controlsRow}>
        {/* Mute Button */}
        <TouchableOpacity
          style={[
            styles.controlButton,
            { backgroundColor: isMuted ? '#fff' : 'rgba(255,255,255,0.2)' },
          ]}
          onPress={onToggleMute}
        >
          <Ionicons
            name={isMuted ? 'mic-off' : 'mic'}
            size={28}
            color={isMuted ? '#111' : '#fff'}
          />
        </TouchableOpacity>

        {/* Video Toggle Button */}
        <TouchableOpacity
          style={[
            styles.controlButton,
            { backgroundColor: !isCameraEnabled ? '#fff' : 'rgba(255,255,255,0.2)' },
          ]}
          onPress={onToggleCamera}
        >
          <Ionicons
            name={!isCameraEnabled ? 'videocam-off' : 'videocam'}
            size={28}
            color={!isCameraEnabled ? '#111' : '#fff'}
          />
        </TouchableOpacity>

        {/* Flip Camera Button */}
        {isCameraEnabled && (
          <TouchableOpacity
            style={[styles.controlButton, { backgroundColor: 'rgba(255,255,255,0.2)' }]}
            onPress={onFlipCamera}
          >
            <Ionicons name="camera-reverse" size={28} color="#fff" />
          </TouchableOpacity>
        )}

        {/* Screen Share Button — keep a stop control visible even if the
            setting changed after sharing started. */}
        {(allowScreenShare || isScreenSharing) && (
          <TouchableOpacity
            style={[
              styles.controlButton,
              { backgroundColor: isScreenSharing ? colors.primary : 'rgba(255,255,255,0.2)' },
            ]}
            onPress={onToggleScreenShare}
          >
            <Ionicons
              name="desktop-outline"
              size={28}
              color={isScreenSharing ? '#fff' : '#fff'}
            />
          </TouchableOpacity>
        )}

        {/* Hang Up Button */}
        <TouchableOpacity
          style={[styles.controlButton, styles.endCallButton]}
          onPress={onEndCall}
        >
          <Ionicons name="call" size={28} color="#fff" style={{ transform: [{ rotate: '135deg' }] }} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingTop: 30,
    paddingHorizontal: 16,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  controlsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    // На узких экранах (320–360) пять кнопок не влезают в один ряд —
    // переносим, а не обрезаем.
    flexWrap: 'wrap',
    rowGap: 12,
    gap: 14,
  },
  controlButton: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
  },
  endCallButton: {
    backgroundColor: '#EF4444',
    transform: [{ scale: 1.1 }],
  },
});
