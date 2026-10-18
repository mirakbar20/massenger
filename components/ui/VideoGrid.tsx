// ============================================================
// VideoGrid — Grid layout for video call participants
// ============================================================

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, StyleSheet, Text, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import type { RoomParticipant } from '@/hooks/useLiveKitRoom';

interface VideoGridProps {
  participants: RoomParticipant[];
  localVideo?: React.ReactNode;
  remoteVideos?: React.ReactNode[];
}

export function VideoGrid({ participants, localVideo, remoteVideos }: VideoGridProps) {
  const { colors } = useAppTheme();

  const renderParticipant = (participant: RoomParticipant, index: number) => {
    const isSpeaking = participant.isSpeaking;
    const hasVideo = participant.isCameraEnabled && participant.videoTrack;

    return (
      <View
        key={participant.identity}
        style={[
          styles.participantContainer,
          isSpeaking && { borderColor: colors.primary, borderWidth: 3 },
        ]}
      >
        {hasVideo ? (
          <VideoTrackView track={participant.videoTrack} isLocal={participant.isLocal} />
        ) : (
          // Avatar when no video — always centred inside its tile, regardless
          // of tile height (was pushed down by a fixed top margin).
          <View style={[styles.avatarPlaceholder, { backgroundColor: colors.surfaceSecondary }]}>
            <View style={[styles.avatarCircle, { backgroundColor: colors.surface }]}>
              <Text style={[styles.avatarText, { color: colors.text }]}>
                {participant.name.charAt(0).toUpperCase()}
              </Text>
            </View>
          </View>
        )}
        {Platform.OS === 'web' && participant.audioTrack && !participant.isLocal && (
          <WebAudioTrack track={participant.audioTrack} />
        )}

        {/* Participant info overlay */}
        <View style={styles.participantInfo}>
          <Text style={styles.participantName} numberOfLines={1}>
            {participant.name}
          </Text>
          {participant.isMuted && (
            <Ionicons name="mic-off" size={14} color="#EF4444" />
          )}
        </View>

        {/* Speaking indicator */}
        {isSpeaking && (
          <View style={[styles.speakingIndicator, { backgroundColor: colors.primary }]}>
            <Ionicons name="volume-high" size={12} color="#FFF" />
          </View>
        )}
      </View>
    );
  };

  const getGridStyle = () => {
    const count = participants.length;

    if (count === 1) {
      return styles.gridSingle;
    } else if (count === 2) {
      return styles.gridDouble;
    } else if (count <= 4) {
      return styles.gridQuad;
    } else {
      return styles.gridMulti;
    }
  };

  return (
    <View style={[styles.container, getGridStyle()]}>
      {participants.map((participant, index) => renderParticipant(participant, index))}
    </View>
  );
}

function VideoTrackView({ track, isLocal }: { track: any; isLocal: boolean }) {
  if (Platform.OS === 'web') {
    return <WebVideoTrack track={track} isLocal={isLocal} />;
  }
  return <NativeVideoTrack track={track} />;
}

function WebVideoTrack({ track, isLocal }: { track: any; isLocal: boolean }) {
  const videoRef = useRef<any>(null);

  useEffect(() => {
    if (!track || !videoRef.current || typeof track.attach !== 'function') return;
    const element = track.attach(videoRef.current);
    return () => {
      if (typeof track.detach === 'function') track.detach(element);
    };
  }, [track]);

  return React.createElement('video', {
    ref: videoRef,
    autoPlay: true,
    playsInline: true,
    muted: isLocal,
    style: { width: '100%', height: '100%', objectFit: 'cover' },
  });
}

function WebAudioTrack({ track }: { track: any }) {
  const audioRef = useRef<any>(null);

  useEffect(() => {
    if (!track || !audioRef.current || typeof track.attach !== 'function') return;
    const element = track.attach(audioRef.current);
    return () => {
      if (typeof track.detach === 'function') track.detach(element);
    };
  }, [track]);

  return React.createElement('audio', {
    ref: audioRef,
    autoPlay: true,
    controls: false,
    style: { display: 'none' },
  });
}

function NativeVideoTrack({ track }: { track: any }) {
  const webrtc = useMemo(() => {
    try {
      // react-native-webrtc is a native-only module. Keep it lazy so web
      // static rendering and Expo Go can still show a safe fallback.
      return require('react-native-webrtc');
    } catch {
      return null;
    }
  }, []);
  const [streamUrl, setStreamUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!track?.mediaStreamTrack || !webrtc?.MediaStream) return;
    try {
      const stream = new webrtc.MediaStream([track.mediaStreamTrack]);
      setStreamUrl(stream.toURL());
    } catch {
      setStreamUrl(null);
    }
    return () => setStreamUrl(null);
  }, [track, webrtc]);

  if (!streamUrl || !webrtc?.RTCView) {
    return (
      <View style={styles.videoPlaceholder}>
        <Ionicons name="videocam" size={32} color="#8B949E" />
      </View>
    );
  }

  return React.createElement(webrtc.RTCView, {
    streamURL: streamUrl,
    style: styles.nativeVideo,
    objectFit: 'cover',
    mirror: true,
  });
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  gridSingle: {
    flex: 1,
    padding: 16,
  },
  gridDouble: {
    flex: 1,
    padding: 8,
  },
  gridQuad: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 4,
  },
  gridMulti: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 4,
  },
  participantContainer: {
    position: 'relative',
    backgroundColor: '#1a1a1a',
    borderRadius: 16,
    overflow: 'hidden',
    flex: 1,
    minWidth: '45%',
    margin: 4,
  },
  videoPlaceholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 200,
  },
  nativeVideo: {
    flex: 1,
    minHeight: 200,
  },
  avatarPlaceholder: {
    flex: 1,
    width: '100%',
    minHeight: 120,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    fontSize: 32,
    fontWeight: 'bold',
  },
  participantInfo: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  participantName: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '600',
  },
  speakingIndicator: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
