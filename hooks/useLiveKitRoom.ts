// ============================================================
// useLiveKitRoom — WebRTC голосовые/видео комнаты через LiveKit
// Совместим с livekit-client@1.15.x
// ============================================================

import { useEffect, useRef, useState, useCallback } from 'react';
import { Platform } from 'react-native';
import {
  Room,
  RoomEvent,
  ConnectionState,
  Track,
  RemoteParticipant,
  LocalParticipant,
  VideoPresets,
} from 'livekit-client';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { useSettingsStore } from '@/store/useSettingsStore';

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

async function fetchToken(
  roomName: string,
  participantName: string,
  accessCode?: string
): Promise<string> {
  const { data, error } = await supabase.functions.invoke('livekit-token', {
    body: { roomName, participantName, accessCode },
  });
  if (error) throw new Error(`Token fetch failed: ${error.message}`);
  if (!data?.token) throw new Error('No token returned');
  return data.token;
}

export function useLiveKitRoom() {
  const { profile } = useAuthStore();
  const roomRef = useRef<Room | null>(null);
  const connectionAttemptRef = useRef(0);
  const isFrontCameraRef = useRef(true);
  const webrtcRegisteredRef = useRef(false);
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
    const localCamera = local.getTrack(Track.Source.Camera)?.track;
    const localMicrophone = local.getTrack(Track.Source.Microphone)?.track;
    list.push({
      identity: local.identity,
      name: local.name || local.identity,
      isSpeaking: local.isSpeaking,
      isMuted: !local.isMicrophoneEnabled,
      isCameraEnabled: local.isCameraEnabled,
      isLocal: true,
      videoTrack: localCamera,
      audioTrack: localMicrophone,
    });

    room.participants.forEach((p) => {
      const remoteCamera = p.getTrack(Track.Source.Camera)?.track;
      const remoteMicrophone = p.getTrack(Track.Source.Microphone)?.track;
      list.push({
        identity: p.identity,
        name: p.name || p.identity,
        isSpeaking: p.isSpeaking,
        isMuted: !p.isMicrophoneEnabled,
        isCameraEnabled: p.isCameraEnabled,
        isLocal: false,
        videoTrack: remoteCamera,
        audioTrack: remoteMicrophone,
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

  const connect = useCallback(async (roomName: string, enableCamera = false, accessCode?: string) => {
    const attempt = ++connectionAttemptRef.current;
    if (!LIVEKIT_URL) {
      setState((prev) => ({
        ...prev,
        error: 'LiveKit URL не настроен. Добавьте EXPO_PUBLIC_LIVEKIT_URL в .env',
      }));
      return;
    }

    setState((prev) => ({ ...prev, isConnecting: true, error: null }));

    try {
      if (Platform.OS !== 'web' && !webrtcRegisteredRef.current) {
        const { registerGlobals } = require('react-native-webrtc');
        registerGlobals();
        webrtcRegisteredRef.current = true;
      }
      if (roomRef.current) {
        await roomRef.current.disconnect();
      }

      const token = await fetchToken(roomName, participantName, accessCode);
      if (attempt !== connectionAttemptRef.current) return;

      // Apply the user's audio/video preferences at connect time. Joining muted
      // (or with the camera off) must be possible without requesting permissions.
      const prefs = useSettingsStore.getState();
      const shouldEnableMicrophone = prefs.microphoneEnabled;
      const shouldEnableCamera = enableCamera && prefs.cameraEnabled;
      // Data saver wins over HD: the Storage screen promises lower call
      // resolution when it is enabled.
      const resolution = prefs.dataSaver
        ? VideoPresets.h360.resolution
        : prefs.hdVideo
          ? VideoPresets.h1080.resolution
          : VideoPresets.h720.resolution;

      const room = new Room({
        adaptiveStream: true,
        dynacast: true,
        audioCaptureDefaults: {
          // Echo cancellation and AGC are safe defaults even with noise
          // suppression off; disabling all three makes calls echo or sound quiet.
          noiseSuppression: prefs.noiseSuppression,
          echoCancellation: true,
          autoGainControl: true,
        },
        videoCaptureDefaults: {
          resolution,
        },
      });

      roomRef.current = room;

      room.on(RoomEvent.Connected, async () => {
        setState((prev) => ({
          ...prev,
          connectionState: ConnectionState.Connected,
          isConnected: true,
          isConnecting: false,
          isMuted: !shouldEnableMicrophone,
          participants: buildParticipants(room),
        }));

        // Enable camera after connection is established
        if (shouldEnableCamera) {
          try {
            await room.localParticipant.setCameraEnabled(true);
            setState((prev) => ({ ...prev, isCameraEnabled: true }));
          } catch (err) {
            console.warn('[LiveKit] Failed to enable camera:', err);
          }
        }
      });

      room.on(RoomEvent.Disconnected, () => {
        if (roomRef.current !== room) return;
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
      room.on(RoomEvent.LocalTrackPublished, () => updateParticipants());
      room.on(RoomEvent.LocalTrackUnpublished, () => updateParticipants());
      room.on(RoomEvent.Reconnecting, () => {
        setState((prev) => ({ ...prev, connectionState: ConnectionState.Reconnecting, isConnected: false }));
      });
      room.on(RoomEvent.Reconnected, () => {
        setState((prev) => ({ ...prev, connectionState: ConnectionState.Connected, isConnected: true, error: null }));
        updateParticipants();
      });

      await room.connect(LIVEKIT_URL, token);
      if (attempt !== connectionAttemptRef.current) {
        await room.disconnect();
        return;
      }
      if (shouldEnableMicrophone) {
        await room.localParticipant.setMicrophoneEnabled(true);
      }
      setState((prev) => ({ ...prev, isMuted: !shouldEnableMicrophone }));
      updateParticipants();

    } catch (err: any) {
      if (attempt !== connectionAttemptRef.current) return;
      console.error('[LiveKit] Connection error:', err);
      const raw = String(err?.message || '');
      const name = String(err?.name || '');
      let message = raw || 'Не удалось подключиться';
      if (name === 'NotAllowedError' || /permission denied|not allowed/i.test(raw)) {
        message = 'Нет доступа к микрофону. Разрешите его в настройках браузера или устройства.';
      } else if (name === 'NotFoundError' || /device not found|requested device/i.test(raw)) {
        message = 'Микрофон или камера не найдены. Проверьте подключённые устройства.';
      }
      setState((prev) => ({
        ...prev,
        isConnecting: false,
        error: message,
      }));
    }
  }, [participantName, buildParticipants, updateParticipants]);

  const disconnect = useCallback(async () => {
    connectionAttemptRef.current += 1;
    if (roomRef.current) {
      await roomRef.current.disconnect();
      roomRef.current = null;
    }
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
    const cameraTrack = room.localParticipant.getTrack(Track.Source.Camera)?.videoTrack;
    if (cameraTrack?.restartTrack) {
      isFrontCameraRef.current = !isFrontCameraRef.current;
      await cameraTrack.restartTrack({ facingMode: isFrontCameraRef.current ? 'user' : 'environment' });
    }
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
