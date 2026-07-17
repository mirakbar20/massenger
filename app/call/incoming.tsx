import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, SafeAreaView, Platform } from 'react-native';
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

export default function IncomingCallScreen() {
  const { colors } = useAppTheme();
  const { callId, callerId, isVideo = 'false' } = useLocalSearchParams();
  const isVideoCall = isVideo === 'true';

  const [callerName, setCallerName] = useState('Неизвестный');
  const [callerAvatar, setCallerAvatar] = useState('');

  const incomingCalls = useCallStore((state) => state.incomingCalls);
  const acceptCall = useCallStore((state) => state.acceptCall);
  const rejectCall = useCallStore((state) => state.rejectCall);

  // Fetch caller profile details
  useEffect(() => {
    const fetchProfile = async () => {
      if (!callerId) return;
      try {
        const { data, error } = await supabase.from('profiles')
          .select('full_name, avatar_url')
          .eq('id', callerId)
          .single();
        if (error) throw error;
        if (data) {
          setCallerName(data.full_name || 'Неизвестный');
          setCallerAvatar(data.avatar_url || '');
        }
      } catch (err) {
        console.warn('[CallIncoming] Profile fetch failed:', err);
      }
    };
    fetchProfile();
  }, [callerId]);

  // Go back if the call is no longer ringing (e.g. caller cancelled)
  useEffect(() => {
    if (callId) {
      const activeIncoming = incomingCalls.find(c => c.id === callId);
      if (!activeIncoming) {
        router.back();
      }
    }
  }, [incomingCalls, callId]);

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

  const handleAccept = async () => {
    if (callId) {
      try {
        await acceptCall(callId as string);
        const targetRoomName = incomingCalls.find(c => c.id === callId)?.roomName || `call-${callId}`;
        router.replace({
          pathname: '/call/[id]',
          params: {
            id: callerId as string,
            callerName,
            isVideo,
            callId: callId as string,
            roomName: targetRoomName,
          },
        });
      } catch (err) {
        console.error('[CallIncoming] Accept call error:', err);
      }
    }
  };

  const handleReject = async () => {
    if (callId) {
      try {
        await rejectCall(callId as string);
      } catch (err) {
        console.error('[CallIncoming] Reject call error:', err);
      }
    }
    router.back();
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
            style={[styles.actionButton, { backgroundColor: colors.badge }]} 
            onPress={handleReject}
            activeOpacity={0.8}
          >
            <Ionicons name="close" size={36} color="#FFFFFF" />
          </TouchableOpacity>

          <TouchableOpacity 
            style={[styles.actionButton, { backgroundColor: colors.success, transform: [{ scale: 1.1 }] }]} 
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
    paddingTop: Platform.OS === 'android' ? 60 : 40,
  },
  statusText: {
    fontSize: 16,
    marginBottom: 8,
    fontWeight: '500',
  },
  nameText: {
    fontSize: 32,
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
    paddingBottom: Platform.OS === 'ios' ? 50 : 40,
    paddingHorizontal: 40,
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
