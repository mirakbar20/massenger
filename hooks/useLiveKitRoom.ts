// ============================================================
// useLiveKitRoom — WebRTC голосовые/видео комнаты через LiveKit
// Совместим с livekit-client@1.15.x
// ============================================================

import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Room,
  RoomEvent,
  ConnectionState,
  Track,
  RemoteParticipant,
  LocalParticipant,
} from 'livekit-client';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { startAudioSession, stopAudioSession } from '@/lib/livekit-setup';

export interface RoomParticipant {
  identity: string;
  name: string;
  isSpeaking: boolean;
  isMuted: boolean;
  isCameraEnabled: boolean;
  isLocal: boolean;
  videoTrack?: any;
  audioTrack?: any;
}

export interface VoiceRoomState {
  connectionState: ConnectionState;
  participants: RoomParticipant[];
  isMuted: boolean;
  isCameraEnabled: boolean;
  isScreenSharing: boolean;
  isConnected: boolean;
  isConnecting: boolean;
  error: string | null;
}

const LIVEKIT_URL = process.env.EXPO_PUBLIC_LIVEKIT_URL || '';

async function fetchToken(roomName: string, participantName: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke('livekit-token', {
    body: { roomName, participantName },
  });
  if (error) throw new Error(`Token fetch failed: ${error.message}`);
  if (!data?.token) throw new Error('No token returned');
  return data.token;
}

export function useLiveKitRoom() {
  const { profile } = useAuthStore();
  const roomRef = useRef<Room | null>(null);
  const participantName = profile?.name || profile?.username || 'User';

  const [state, setState] = useState<VoiceRoomState>({
    connectionState: ConnectionState.Disconnected,
    participants: [],
    isMuted: false,
    isCameraEnabled: false,
    isScreenSharing: false,
    isConnected: false,
    isConnecting: false,
    error: null,
  });

  const buildParticipants = useCallback((room: Room): RoomParticipant[] => {
    const list: RoomParticipant[] = [];

    const local = room.localParticipant;
    list.push({
      identity: local.identity,
      name: local.name || local.identity,
      isSpeaking: local.isSpeaking,
      isMuted: !local.isMicrophoneEnabled,
      isCameraEnabled: local.isCameraEnabled,
      isLocal: true,
    });

    // livekit-client v2: remote participants live in `remoteParticipants`
    // (a Map), replacing v1's `participants`.
    room.remoteParticipants.forEach((p) => {
      list.push({
        identity: p.identity,
        name: p.name || p.identity,
        isSpeaking: p.isSpeaking,
        isMuted: !p.isMicrophoneEnabled,
        isCameraEnabled: p.isCameraEnabled,
        isLocal: false,
      });
    });

    return list;
  }, []);

  const updateParticipants = useCallback(() => {
    if (!roomRef.current) return;
    setState((prev) => ({
      ...prev,
      participants: buildParticipants(roomRef.current!),
    }));
  }, [buildParticipants]);

  const connect = useCallback(async (roomName: string, enableCamera = false) => {
    if (!LIVEKIT_URL) {
      setState((prev) => ({
        ...prev,
        error: 'LiveKit URL не настроен. Добавьте EXPO_PUBLIC_LIVEKIT_URL в .env',
      }));
      return;
    }

    setState((prev) => ({ ...prev, isConnecting: true, error: null }));

    try {
      if (roomRef.current) {
        await roomRef.current.disconnect();
      }

      // Route audio through the native audio session (no-op on web).
      await startAudioSession();

      const token = await fetchToken(roomName, participantName);

      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
      });

      roomRef.current = room;

      room.on(RoomEvent.Connected, async () => {
        setState((prev) => ({
          ...prev,
          connectionState: ConnectionState.Connected,
          isConnected: true,
          isConnecting: false,
          participants: buildParticipants(room),
        }));

        // Enable camera after connection is established
        if (enableCamera) {
          try {
            await room.localParticipant.setCameraEnabled(true);
            setState((prev) => ({ ...prev, isCameraEnabled: true }));
          } catch (err) {
            console.warn('[LiveKit] Failed to enable camera:', err);
          }
        }
      });

      room.on(RoomEvent.Disconnected, () => {
        setState((prev) => ({
          ...prev,
          connectionState: ConnectionState.Disconnected,
          isConnected: false,
          isConnecting: false,
          participants: [],
          isCameraEnabled: false,
          isScreenSharing: false,
        }));
      });

      room.on(RoomEvent.ParticipantConnected, () => updateParticipants());
      room.on(RoomEvent.ParticipantDisconnected, () => updateParticipants());
      room.on(RoomEvent.ActiveSpeakersChanged, () => updateParticipants());
      room.on(RoomEvent.TrackMuted, () => updateParticipants());
      room.on(RoomEvent.TrackUnmuted, () => updateParticipants());
      room.on(RoomEvent.TrackSubscribed, () => updateParticipants());
      room.on(RoomEvent.TrackUnsubscribed, () => updateParticipants());

      await room.connect(LIVEKIT_URL, token);
      await room.localParticipant.setMicrophoneEnabled(true);

    } catch (err: any) {
      console.error('[LiveKit] Connection error:', err);
      setState((prev) => ({
        ...prev,
        isConnecting: false,
        error: err.message || 'Не удалось подключиться',
      }));
    }
  }, [participantName, buildParticipants, updateParticipants]);

  const disconnect = useCallback(async () => {
    if (roomRef.current) {
      await roomRef.current.disconnect();
      roomRef.current = null;
    }
    await stopAudioSession();
    setState({
      connectionState: ConnectionState.Disconnected,
      participants: [],
      isMuted: false,
      isCameraEnabled: false,
      isScreenSharing: false,
      isConnected: false,
      isConnecting: false,
      error: null,
    });
  }, []);

  const toggleMute = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const newMuted = !state.isMuted;
    await room.localParticipant.setMicrophoneEnabled(!newMuted);
    setState((prev) => ({ ...prev, isMuted: newMuted }));
    updateParticipants();
  }, [state.isMuted, updateParticipants]);

  const toggleCamera = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const newEnabled = !state.isCameraEnabled;
    await room.localParticipant.setCameraEnabled(newEnabled);
    setState((prev) => ({ ...prev, isCameraEnabled: newEnabled }));
    updateParticipants();
  }, [state.isCameraEnabled, updateParticipants]);

  const flipCamera = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    // LiveKit handles camera facing via track settings
    // This is a simplified version
    updateParticipants();
  }, [updateParticipants]);

  const toggleScreenShare = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const newEnabled = !state.isScreenSharing;
    await room.localParticipant.setScreenShareEnabled(newEnabled);
    setState((prev) => ({ ...prev, isScreenSharing: newEnabled }));
  }, [state.isScreenSharing]);

  useEffect(() => {
    return () => {
      roomRef.current?.disconnect();
      stopAudioSession();
    };
  }, []);

  return {
    ...state,
    connect,
    disconnect,
    toggleMute,
    toggleCamera,
    flipCamera,
    toggleScreenShare,
    room: roomRef.current,
  };
}
