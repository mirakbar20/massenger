import { useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { markPresenceOffline, sendPresenceHeartbeat } from '@/lib/presenceHeartbeat';

// Server treats a heartbeat older than two minutes as offline. Sending one
// every minute keeps an active app online without writing presence columns
// directly from the client.
export const PRESENCE_HEARTBEAT_MS = 60_000;

export function usePresenceHeartbeat(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;

    let timer: ReturnType<typeof setInterval> | null = null;
    let appActive = AppState.currentState === 'active';
    let stopped = false;

    const heartbeat = async () => {
      if (stopped || !appActive) return;
      try {
        await sendPresenceHeartbeat();
      } catch (error) {
        if (__DEV__) console.warn('[Presence] Heartbeat failed:', error);
      }
    };

    const startTimer = () => {
      if (timer) return;
      timer = setInterval(() => {
        void heartbeat();
      }, PRESENCE_HEARTBEAT_MS);
    };

    const stopTimer = () => {
      if (!timer) return;
      clearInterval(timer);
      timer = null;
    };

    const goOffline = async () => {
      try {
        await markPresenceOffline();
      } catch (error) {
        if (__DEV__) console.warn('[Presence] Could not mark offline:', error);
      }
    };

    const onAppStateChange = (state: AppStateStatus) => {
      appActive = state === 'active';
      if (appActive) {
        void heartbeat();
        startTimer();
      } else {
        stopTimer();
        void goOffline();
      }
    };

    void heartbeat();
    startTimer();
    const subscription = AppState.addEventListener('change', onAppStateChange);

    return () => {
      stopped = true;
      stopTimer();
      subscription.remove();
      void goOffline();
    };
  }, [enabled]);
}
