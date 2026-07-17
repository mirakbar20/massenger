// ============================================================
// VideoGrid — Grid layout for video call participants
// ============================================================

import React from 'react';
import { View, StyleSheet, Dimensions, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import type { RoomParticipant } from '@/hooks/useLiveKitRoom';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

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
          // Video placeholder - in production, use LiveKit VideoTrack
          <View style={styles.videoPlaceholder}>
            <Ionicons name="videocam" size={32} color={colors.textSecondary} />
          </View>
        ) : (
          // Avatar when no video
          <View style={[styles.avatarPlaceholder, { backgroundColor: colors.surfaceSecondary }]}>
            <Text style={[styles.avatarText, { color: colors.text }]}>
              {participant.name.charAt(0).toUpperCase()}
            </Text>
          </View>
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
  avatarPlaceholder: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    alignSelf: 'center',
    marginTop: 80,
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
