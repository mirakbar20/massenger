// ============================================================
// Active Call Screen — Video/Voice call with LiveKit
// ============================================================

import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Avatar } from '@/components/ui';
import { VideoGrid } from '@/components/ui/VideoGrid';
import { CallControls } from '@/components/ui/CallControls';
import { useLiveKitRoom } from '@/hooks/useLiveKitRoom';
import { useCallStore } from '@/store/useCallStore';

export default function ActiveCallScreen() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { id, callerName = 'Неизвестный', isVideo = 'false', callId, roomName, screenShare = 'false' } = useLocalSearchParams();

  // LiveKit room hook
  const {
    participants,
    isConnected,
    isConnecting,
    isMuted,
    isCameraEnabled,
    isScreenSharing,
    error,
    connect,
    disconnect,
    toggleMute,
    toggleCamera,
    flipCamera,
    toggleScreenShare,
  } = useLiveKitRoom();

  // Call store
  const { endCall: endCallStore } = useCallStore();
  const activeCall = useCallStore((state) => state.activeCall);

  const [callDuration, setCallDuration] = useState(0);

  // Monitor activeCall status to automatically end screen when cancelled/rejected/hung up.
  // The guard keeps the first render from bouncing straight back out of the call
  // screen while the store/room is still starting up (deep links, slow devices).
  const callSeenRef = useRef(false);
  useEffect(() => {
    if (activeCall || isConnecting || isConnected) {
      callSeenRef.current = true;
    }
    if (!callSeenRef.current || isConnecting || activeCall) return;

    disconnect();
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/chats');
    }
  }, [activeCall, isConnecting, isConnected]);

  // Connect to LiveKit room on mount
  useEffect(() => {
    const targetRoomName = (roomName as string) || (callId as string) || `call-${id}`;
    const enableVideo = isVideo === 'true';

    connect(targetRoomName, enableVideo);

    return () => {
      disconnect();
    };
  }, [id, callId, isVideo, roomName]);

  // Call timer
  useEffect(() => {
    if (!isConnected) return;

    const timer = setInterval(() => {
      setCallDuration((prev) => prev + 1);
    }, 1000);

    return () => clearInterval(timer);
  }, [isConnected]);

  useEffect(() => {
    if (isConnected && screenShare === 'true' && !isScreenSharing) {
      toggleScreenShare();
    }
  }, [isConnected, screenShare, isScreenSharing, toggleScreenShare]);

  const formatDuration = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Не даём завершить звонок дважды по двойному тапу
  const endingRef = useRef(false);
  const handleEndCall = async () => {
    if (endingRef.current) return;
    endingRef.current = true;
    try {
      if (callId) {
        await endCallStore(callId as string);
      }
    } catch (err) {
      console.warn('[Call] endCall failed:', err);
    }
    disconnect();
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)/chats');
    }
  };

  // Error state
  if (error) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: '#111' }]}>
        <View style={styles.errorContainer}>
          <Ionicons name="warning-outline" size={48} color="#EF4444" />
          <Text style={styles.errorText}>{error}</Text>
          <Text style={styles.errorHint}>
            Убедитесь, что EXPO_PUBLIC_LIVEKIT_URL добавлен в .env
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  // Connecting state
  if (isConnecting) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: '#111' }]}>
        <View style={styles.connectingContainer}>
          <Avatar name={callerName as string} size="xl" />
          <Text style={styles.remoteName}>{callerName}</Text>
          <Text style={styles.connectingText}>Подключение...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: '#111' }]}>
      {/* Remote Video / Avatar Placeholder */}
      <View style={styles.remoteVideoContainer}>
        {participants.length > 0 ? (
          <VideoGrid participants={participants} />
        ) : (
          <View style={styles.avatarPlaceholder}>
            <Avatar name={callerName as string} size="xl" />
            <Text style={styles.remoteName}>{callerName}</Text>
            <Text style={styles.durationText}>{formatDuration(callDuration)}</Text>
          </View>
        )}
      </View>

      {/* Call Info Overlay */}
      <View style={[styles.callInfoOverlay, { top: insets.top + 16 }]}>
        <Text style={styles.callerName}>{callerName}</Text>
        <Text style={styles.callDuration}>{formatDuration(callDuration)}</Text>
        {isConnected && (
          <View style={styles.connectedBadge}>
            <Ionicons name="call" size={12} color="#22C55E" />
            <Text style={styles.connectedText}>Подключено</Text>
          </View>
        )}
      </View>

      {/* Controls */}
      <CallControls
        isMuted={isMuted}
        isCameraEnabled={isCameraEnabled}
        isScreenSharing={isScreenSharing}
        onToggleMute={toggleMute}
        onToggleCamera={toggleCamera}
        onFlipCamera={flipCamera}
        onToggleScreenShare={toggleScreenShare}
        onEndCall={handleEndCall}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  remoteVideoContainer: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#1a1a1a',
  },
  avatarPlaceholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  remoteName: {
    color: '#fff',
    fontSize: 24,
    fontWeight: 'bold',
    marginTop: 16,
  },
  durationText: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 16,
    marginTop: 8,
  },
  callInfoOverlay: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 60 : 40,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  callerName: {
    color: '#fff',
    fontSize: 20,
    fontWeight: '600',
  },
  callDuration: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 16,
    marginTop: 4,
  },
  connectedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 4,
    backgroundColor: 'rgba(34,197,94,0.2)',
    borderRadius: 12,
  },
  connectedText: {
    color: '#22C55E',
    fontSize: 12,
    fontWeight: '600',
  },
  connectingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  connectingText: {
    color: '#fff',
    fontSize: 16,
    marginTop: 16,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
  },
  errorText: {
    color: '#EF4444',
    fontSize: 16,
    textAlign: 'center',
    marginTop: 16,
  },
  errorHint: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 14,
    textAlign: 'center',
    marginTop: 8,
  },
});
