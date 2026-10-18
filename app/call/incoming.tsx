import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
  withSequence,
  Easing,
} from 'react-native-reanimated';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Avatar } from '@/components/ui';
import { useCallStore } from '@/store/useCallStore';
import { supabase } from '@/lib/supabase';

function toIncomingCall(row: any) {
  return {
    id: row.id,
    chatId: row.chat_id,
    callerId: row.caller_id,
    type: row.type,
    status: row.status,
    roomName: row.room_name,
    startedAt: row.started_at || undefined,
    endedAt: row.ended_at || undefined,
    duration: row.duration || 0,
    createdAt: row.created_at,
  };
}

const INCOMING_CALL_TTL_MS = 90_000;

function isFreshIncomingCall(createdAt: string | undefined): boolean {
  if (!createdAt) return false;
  const timestamp = Date.parse(createdAt);
  return Number.isFinite(timestamp) && timestamp >= Date.now() - INCOMING_CALL_TTL_MS;
}

export default function IncomingCallScreen() {
  const { colors } = useAppTheme();
  const { callId, callerId, isVideo = 'false', roomName } = useLocalSearchParams();
  const isVideoCall = isVideo === 'true';

  const [callerName, setCallerName] = useState('Неизвестный');
  const [callerAvatar, setCallerAvatar] = useState('');
  const [resolvedCallerId, setResolvedCallerId] = useState(
    typeof callerId === 'string' ? callerId : ''
  );
  const [resolvedRoomName, setResolvedRoomName] = useState(
    typeof roomName === 'string' ? roomName : ''
  );

  const incomingCalls = useCallStore((state) => state.incomingCalls);
  const acceptCall = useCallStore((state) => state.acceptCall);
  const rejectCall = useCallStore((state) => state.rejectCall);

  // Fetch caller profile details
  useEffect(() => {
    const fetchProfile = async () => {
      if (!resolvedCallerId) return;
      try {
        const { data, error } = await supabase.from('profiles')
          .select('full_name, username, avatar_url')
          .eq('id', resolvedCallerId)
          .single();
        if (error) throw error;
        if (data) {
          setCallerName(data.full_name || data.username || 'Неизвестный');
          setCallerAvatar(data.avatar_url || '');
        }
      } catch (err) {
        console.warn('[CallIncoming] Profile fetch failed:', err);
      }
    };
    fetchProfile();
  }, [resolvedCallerId]);

  // A push notification can open this screen before the realtime subscription
  // has delivered the ringing call. Load it explicitly so the user does not get
  // kicked out of a legitimate incoming call by the grace timer.
  useEffect(() => {
    if (!callId) return;
    let cancelled = false;

    const ensureCall = async () => {
      const navigateAway = () => {
        if (router.canGoBack()) router.back();
        else router.replace('/(tabs)/calls');
      };

      const existing = useCallStore.getState().incomingCalls.find((c) => c.id === callId);
      if (existing) {
        if (!isFreshIncomingCall(existing.createdAt)) {
          navigateAway();
          return;
        }
        callSeenRef.current = true;
        if (!resolvedRoomName && existing.roomName) setResolvedRoomName(existing.roomName);
        if (!resolvedCallerId) setResolvedCallerId(existing.callerId);
        return;
      }

      const { data: callRow, error } = await supabase
        .from('calls')
        .select('*')
        .eq('id', callId)
        .maybeSingle();

      if (cancelled) return;
      if (error || !callRow) return;

      if (callRow.status !== 'ringing' || !isFreshIncomingCall(callRow.created_at)) {
        navigateAway();
        return;
      }

      callSeenRef.current = true;
      if (!resolvedRoomName && callRow.room_name) setResolvedRoomName(callRow.room_name);
      if (!resolvedCallerId && callRow.caller_id) setResolvedCallerId(callRow.caller_id);

      const call = toIncomingCall(callRow);
      useCallStore.setState((state) => {
        if (state.incomingCalls.some((c) => c.id === call.id)) return state;
        return { incomingCalls: [...state.incomingCalls, call] };
      });
    };

    void ensureCall();
    return () => {
      cancelled = true;
    };
  }, [callId]);

  // Go back if the call is no longer ringing (e.g. caller cancelled).
  // The grace period matters: right after a push the list can still be empty,
  // and kicking the user out immediately would kill legit incoming calls.
  const callSeenRef = useRef(false);
  // Защита от двойного тапа: повторный accept/reject создавал бы дубли
  // записей в call_participants и повторную навигацию.
  const handlingCallRef = useRef(false);
  const [isHandling, setIsHandling] = useState(false);
  useEffect(() => {
    if (!callId || isHandling) return;
    const activeIncoming = incomingCalls.find(c => c.id === callId);
    if (activeIncoming) {
      callSeenRef.current = true;
      return;
    }
    const navigateAway = () => {
      if (router.canGoBack()) router.back();
      else router.replace('/(tabs)/calls');
    };
    if (callSeenRef.current) {
      navigateAway();
      return;
    }
    // Cold start from a push can take longer than 2.5s: session restore,
    // realtime handshake and the explicit call lookup all happen in parallel.
    const timer = setTimeout(navigateAway, 8000);
    return () => clearTimeout(timer);
  }, [incomingCalls, callId, isHandling]);

  // Pulsing animation for the background rings
  const pulse1 = useSharedValue(1);
  const pulse2 = useSharedValue(1);
  const pulse3 = useSharedValue(1);

  useEffect(() => {
    pulse1.value = withRepeat(
      withSequence(
        withTiming(1.5, { duration: 1500, easing: Easing.out(Easing.ease) }),
        withTiming(1, { duration: 0 })
      ),
      -1,
      false
    );
    
    setTimeout(() => {
      pulse2.value = withRepeat(
        withSequence(
          withTiming(1.5, { duration: 1500, easing: Easing.out(Easing.ease) }),
          withTiming(1, { duration: 0 })
        ),
        -1,
        false
      );
    }, 500);

    setTimeout(() => {
      pulse3.value = withRepeat(
        withSequence(
          withTiming(1.5, { duration: 1500, easing: Easing.out(Easing.ease) }),
          withTiming(1, { duration: 0 })
        ),
        -1,
        false
      );
    }, 1000);
  }, []);

  const animatedStyle1 = useAnimatedStyle(() => ({
    transform: [{ scale: pulse1.value }],
    opacity: 1 - (pulse1.value - 1) * 2,
  }));
  
  const animatedStyle2 = useAnimatedStyle(() => ({
    transform: [{ scale: pulse2.value }],
    opacity: 1 - (pulse2.value - 1) * 2,
  }));
  
  const animatedStyle3 = useAnimatedStyle(() => ({
    transform: [{ scale: pulse3.value }],
    opacity: 1 - (pulse3.value - 1) * 2,
  }));

  // Защита от двойного тапа: повторный accept/reject создавал бы дубли
  // записей в call_participants и повторную навигацию.
  const handleAccept = async () => {
    if (!callId || handlingCallRef.current) return;
    handlingCallRef.current = true;
    setIsHandling(true);
    try {
      const accepted = await acceptCall(callId as string);
      const targetRoomName =
        resolvedRoomName ||
        accepted?.roomName ||
        incomingCalls.find((c) => c.id === callId)?.roomName ||
        `call-${callId}`;
      router.replace({
        pathname: '/call/[id]',
        params: {
          id: accepted?.callerId || resolvedCallerId || (callerId as string) || '',
          callerName,
          isVideo,
          callId: callId as string,
          roomName: targetRoomName,
        },
      });
    } catch (err) {
      console.error('[CallIncoming] Accept call error:', err);
      handlingCallRef.current = false;
      setIsHandling(false);
    }
  };

  const handleReject = async () => {
    if (!callId || handlingCallRef.current) return;
    handlingCallRef.current = true;
    setIsHandling(true);
    try {
      await rejectCall(callId as string);
    } catch (err) {
      console.error('[CallIncoming] Reject call error:', err);
    }
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/calls');
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.topSection}>
        <Text style={[styles.statusText, { color: colors.textSecondary }]}>
          Входящий {isVideoCall ? 'видеозвонок' : 'звонок'}...
        </Text>
        <Text style={[styles.nameText, { color: colors.text }]}>{callerName}</Text>
      </View>

      <View style={styles.avatarContainer}>
        {/* Pulsing rings */}
        <Animated.View style={[styles.pulseRing, { borderColor: colors.primary }, animatedStyle3]} />
        <Animated.View style={[styles.pulseRing, { borderColor: colors.primary }, animatedStyle2]} />
        <Animated.View style={[styles.pulseRing, { borderColor: colors.primary }, animatedStyle1]} />
        
        <View style={styles.avatarWrapper}>
          <Avatar uri={callerAvatar as string} name={callerName as string} size="xl" />
        </View>
      </View>

      <View style={styles.bottomSection}>
        <View style={styles.controlsRow}>
          <TouchableOpacity 
            style={[styles.actionButton, { backgroundColor: colors.badge, opacity: isHandling ? 0.5 : 1 }]} 
            disabled={isHandling}
            onPress={handleReject}
            activeOpacity={0.8}
          >
            <Ionicons name="close" size={36} color="#FFFFFF" />
          </TouchableOpacity>

          <TouchableOpacity 
            style={[styles.actionButton, { backgroundColor: colors.success, opacity: isHandling ? 0.5 : 1, transform: [{ scale: 1.1 }] }]} 
            disabled={isHandling}
            onPress={handleAccept}
            activeOpacity={0.8}
          >
            <Ionicons name={isVideoCall ? 'videocam' : 'call'} size={36} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'space-between',
  },
  topSection: {
    alignItems: 'center',
    paddingTop: 16,
  },
  statusText: {
    fontSize: 16,
    marginBottom: 8,
    fontWeight: '500',
  },
  nameText: {
    fontSize: 28,
    fontWeight: 'bold',
  },
  avatarContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarWrapper: {
    zIndex: 10,
    elevation: 10,
  },
  pulseRing: {
    position: 'absolute',
    width: 140, // Base size matching Avatar XL + some padding
    height: 140,
    borderRadius: 70,
    borderWidth: 2,
  },
  bottomSection: {
    paddingBottom: 24,
    paddingHorizontal: 32,
  },
  controlsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
  },
  actionButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 5,
    elevation: 8,
  },
});
