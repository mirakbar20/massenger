// ============================================================
// Active Call Screen — Video/Voice call with LiveKit
// ============================================================

import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Platform,
  Pressable,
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
import { useSettingsStore } from '@/store/useSettingsStore';

export default function ActiveCallScreen() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const allowScreenShare = useSettingsStore((state) => state.screenSharing);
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

  const targetRoomName = (roomName as string) || (callId as string) || `call-${id}`;
  const enableVideo = isVideo === 'true';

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
    connect(targetRoomName, enableVideo);

    return () => {
      disconnect();
    };
  }, [id, callId, isVideo, roomName]);

  // If the user leaves the call screen (gesture, browser back, Android back)
  // without pressing the red button, close the call row so the other side
  // stops ringing instead of being left in a ghost call.
  useEffect(() => {
    return () => {
      const currentCallId = typeof callId === 'string' ? callId : undefined;
      if (!currentCallId) return;
      const active = useCallStore.getState().activeCall;
      if (active?.id === currentCallId) {
        void useCallStore.getState().endCall(currentCallId).catch(() => {});
      }
    };
  }, [callId]);

  // Nobody answered: close a ringing call after a minute so the caller is not
  // stuck in an empty LiveKit room and the callee does not get a ghost call.
  useEffect(() => {
    if (!callId || activeCall?.status !== 'ringing') return;
    const timer = setTimeout(() => {
      const current = useCallStore.getState().activeCall;
      if (current?.id === callId && current.status === 'ringing') {
        void useCallStore.getState().endCall(callId).catch(() => {});
        if (router.canGoBack()) router.back();
        else router.replace('/(tabs)/calls');
      }
    }, 60_000);
    return () => clearTimeout(timer);
  }, [activeCall?.status, callId]);

  // Call timer
  useEffect(() => {
    if (!isConnected) return;

    const timer = setInterval(() => {
      setCallDuration((prev) => prev + 1);
    }, 1000);

    return () => clearInterval(timer);
  }, [isConnected]);

  useEffect(() => {
    // Screen sharing is a sensitive capability. A route parameter alone must
    // never turn it on when the user disabled it in Settings; otherwise the
    // control is hidden and there is no way to stop the broadcast.
    if (allowScreenShare && isConnected && screenShare === 'true' && !isScreenSharing) {
      toggleScreenShare();
    }
  }, [allowScreenShare, isConnected, screenShare, isScreenSharing, toggleScreenShare]);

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
            Проверьте разрешения микрофона и камеры, а также настройки LiveKit.
          </Text>
          <View style={styles.errorActions}>
            <Pressable
              style={[styles.errorButton, { backgroundColor: 'rgba(255,255,255,0.14)' }]}
              onPress={() => {
                void connect(targetRoomName, enableVideo);
              }}
            >
              <Ionicons name="refresh" size={18} color="#FFFFFF" />
              <Text style={styles.errorButtonText}>Повторить</Text>
            </Pressable>
            <Pressable
              style={[styles.errorButton, { backgroundColor: '#EF4444' }]}
              onPress={handleEndCall}
            >
              <Ionicons name="call" size={18} color="#FFFFFF" />
              <Text style={styles.errorButtonText}>Завершить</Text>
            </Pressable>
          </View>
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
        allowScreenShare={allowScreenShare}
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
    borderRadius: 10,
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
  errorActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 24,
  },
  errorButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 10,
    minWidth: 130,
  },
  errorButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
});
