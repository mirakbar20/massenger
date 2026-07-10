import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Avatar } from '@/components/ui/Avatar';
import type { User } from '@/types';

interface VoiceRoomProps {
  roomName: string;
  participants: Array<{ user: User; isSpeaking: boolean; isMuted: boolean }>;
  onToggleMute: () => void;
  onShareScreen: () => void;
  onLeave: () => void;
  isMuted: boolean;
}

export function VoiceRoom({ roomName, participants, onToggleMute, onShareScreen, onLeave, isMuted }: VoiceRoomProps) {
  const { colors } = useAppTheme();

  return (
    <View style={[styles.container, { backgroundColor: colors.surface }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>🔊 {roomName}</Text>
        <Text style={{ color: colors.textSecondary }}>{participants.length} в сети</Text>
      </View>

      <ScrollView contentContainerStyle={styles.grid}>
        {participants.map((p, idx) => (
          <View key={p.user.id || idx} style={styles.participantContainer}>
            <View style={[
              styles.avatarWrapper,
              p.isSpeaking && { borderColor: colors.success, borderWidth: 3 }
            ]}>
              <Avatar uri={p.user.avatar} name={p.user.name} size="lg" />
              {p.isMuted && (
                <View style={styles.mutedBadge}>
                  <Ionicons name="mic-off" size={12} color="#fff" />
                </View>
              )}
            </View>
            <Text style={[styles.participantName, { color: colors.text }]} numberOfLines={1}>
              {p.user.name}
            </Text>
          </View>
        ))}
      </ScrollView>

      <View style={[styles.controls, { borderTopColor: colors.border }]}>
        <TouchableOpacity style={styles.controlBtn} onPress={onToggleMute}>
          <View style={[styles.iconCircle, { backgroundColor: isMuted ? '#EF4444' + '20' : colors.surface }]}>
            <Ionicons name={isMuted ? 'mic-off' : 'mic'} size={24} color={isMuted ? '#EF4444' : colors.text} />
          </View>
          <Text style={[styles.controlText, { color: colors.textSecondary }]}>
            {isMuted ? 'Вкл. микро' : 'Выкл. микро'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.controlBtn} onPress={onShareScreen}>
          <View style={[styles.iconCircle, { backgroundColor: colors.surface }]}>
            <Ionicons name="desktop" size={24} color={colors.text} />
          </View>
          <Text style={[styles.controlText, { color: colors.textSecondary }]}>Экран</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.controlBtn} onPress={onLeave}>
          <View style={[styles.iconCircle, { backgroundColor: '#EF4444' }]}>
            <Ionicons name="call" size={24} color="#fff" style={{ transform: [{ rotate: '135deg' }] }} />
          </View>
          <Text style={[styles.controlText, { color: '#EF4444' }]}>Выйти</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    borderRadius: 16,
    overflow: 'hidden',
    margin: Layout.spacing.md,
  },
  header: {
    padding: Layout.spacing.lg,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: Layout.spacing.md,
    justifyContent: 'center',
  },
  participantContainer: {
    alignItems: 'center',
    margin: Layout.spacing.md,
    width: 80,
  },
  avatarWrapper: {
    borderRadius: 50,
    padding: 2,
    position: 'relative',
    marginBottom: 8,
  },
  mutedBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: '#EF4444',
    borderRadius: 10,
    width: 20,
    height: 20,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  participantName: {
    fontSize: 12,
    textAlign: 'center',
  },
  controls: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    padding: Layout.spacing.lg,
    borderTopWidth: 1,
  },
  controlBtn: {
    alignItems: 'center',
  },
  iconCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  controlText: {
    fontSize: 12,
    fontWeight: '500',
  },
});
