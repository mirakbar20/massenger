// ============================================================
// usePushNotifications — Push notification management
// ============================================================

import { useState, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import type * as NotificationsTypes from 'expo-notifications';
import { router } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useChatStore } from '@/store/useChatStore';
import { syncNotificationPreferences } from '@/lib/notificationPreferences';

async function deactivateAllTokens(userId: string): Promise<void> {
  try {
    await supabase
      .from('push_tokens')
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .eq('user_id', userId);
  } catch (error) {
    if (__DEV__) console.warn('[PushNotifications] Failed to deactivate tokens:', error);
  }
}

export function usePushNotifications() {
  const user = useAuthStore((state) => state.user);
  const pushNotifications = useSettingsStore((state) => state.pushNotifications);
  const messageSounds = useSettingsStore((state) => state.messageSounds);
  const vibration = useSettingsStore((state) => state.vibration);
  const messagePreview = useSettingsStore((state) => state.messagePreview);

  const [expoPushToken, setExpoPushToken] = useState('');
  const [notification, setNotification] = useState<NotificationsTypes.Notification | false>(false);
  const notificationListener = useRef<NotificationsTypes.EventSubscription | null>(null);
  const responseListener = useRef<NotificationsTypes.EventSubscription | null>(null);

  // Native listeners are independent of the registration switch: they must be
  // removed reliably even when the user turns push notifications off.
  useEffect(() => {
    if (!user) return;
    let mounted = true;

    const setupListeners = async () => {
      try {
        const Notifications = await import('expo-notifications');
        if (!mounted) return;

        Notifications.setNotificationHandler({
          handleNotification: async () => {
            const settings = useSettingsStore.getState();
            return {
              shouldShowAlert: true,
              shouldPlaySound: settings.messageSounds,
              shouldSetBadge: true,
              shouldShowBanner: true,
              shouldShowList: true,
            };
          },
        });

        notificationListener.current = Notifications.addNotificationReceivedListener(
          (receivedNotification) => {
            if (!mounted) return;
            setNotification(receivedNotification);
            void Notifications.setBadgeCountAsync(
              (receivedNotification.request.content.badge as number) || 0
            ).catch(() => {});
          }
        );

        const handledNotificationIds = new Set<string>();
        const openNotification = async (response: NotificationsTypes.NotificationResponse) => {
          const identifier = response.notification.request.identifier;
          if (handledNotificationIds.has(identifier)) return;
          handledNotificationIds.add(identifier);
          const data = response.notification.request.content.data as Record<string, any>;
          const clearLastResponse = () => {
            const clear = (Notifications as any).clearLastNotificationResponseAsync;
            if (typeof clear === 'function') {
              void clear().catch(() => {});
            }
          };
          if (data?.type === 'call' && data?.callId) {
            router.push({
              pathname: '/call/incoming',
              params: {
                callId: String(data.callId),
                callerId: data.senderId ? String(data.senderId) : '',
                isVideo: data.isVideo ? 'true' : 'false',
                roomName: data.roomName ? String(data.roomName) : '',
              },
            });
            clearLastResponse();
            return;
          }
          if (data?.type === 'workflow') {
            router.push('/projects' as any);
            clearLastResponse();
            return;
          }
          if (data?.chatId) {
            const chatId = String(data.chatId);
            try {
              await useChatStore.getState().ensureChat(chatId);
            } catch {
              // The chat screen will retry; navigation should still happen.
            }
            const messageId = data.messageId
              ? `?messageId=${encodeURIComponent(String(data.messageId))}`
              : '';
            router.push(`/chat/${chatId}${messageId}`);
            clearLastResponse();
            return;
          }
          if (data?.type) {
            router.push('/notifications' as any);
            clearLastResponse();
          }
        };

        responseListener.current = Notifications.addNotificationResponseReceivedListener((response) => {
          void openNotification(response);
        });

        // Cold start from a notification.
        if (typeof Notifications.getLastNotificationResponseAsync === 'function') {
          const lastResponse = await Notifications.getLastNotificationResponseAsync();
          if (lastResponse) void openNotification(lastResponse);
        }
      } catch (listenerError) {
        if (__DEV__) console.warn('[PushNotifications] Native listeners unavailable:', listenerError);
      }
    };

    void setupListeners();

    return () => {
      mounted = false;
      if (notificationListener.current) {
        notificationListener.current.remove();
        notificationListener.current = null;
      }
      if (responseListener.current) {
        responseListener.current.remove();
        responseListener.current = null;
      }
    };
  }, [user?.id]);

  // Mirror the notification switches to the server. This runs separately from
  // token registration so changing a preview/sound toggle does not re-request
  // the Expo token.
  useEffect(() => {
    if (!user?.id) return;
    void syncNotificationPreferences({
      pushNotifications,
      messageSounds,
      vibration,
      messagePreview,
    });
  }, [user?.id, pushNotifications, messageSounds, vibration, messagePreview]);

  // Register (or unregister) the device token when the user or the push
  // switch changes. The server also filters by profile preferences, so a
  // stale token cannot produce notifications after the switch is turned off.
  useEffect(() => {
    if (!user?.id) return;
    let mounted = true;

    if (!pushNotifications) {
      setExpoPushToken('');
      void deactivateAllTokens(user.id);
      return () => {
        mounted = false;
      };
    }

    const setupNotifications = async () => {
      try {
        const Notifications = await import('expo-notifications');
        if (!mounted) return;

        const token = await registerForPushNotificationsAsync(Notifications);
        if (mounted && token) {
          setExpoPushToken(token);
          await saveTokenToServer(token);
        }
      } catch (error) {
        // Missing/unsupported notification services must not crash release APKs.
        if (__DEV__) console.warn('[PushNotifications] Setup skipped:', error);
      }
    };

    void setupNotifications();

    return () => {
      mounted = false;
    };
  }, [user?.id, pushNotifications]);

  // Save push token to server
  const saveTokenToServer = async (token: string) => {
    if (!user) return;

    try {
      const { error } = await supabase.from('push_tokens').upsert(
        {
          user_id: user.id,
          token,
          platform: Platform.OS,
          is_active: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,token' }
      );
      if (error) throw error;
    } catch (error) {
      console.error('[PushNotifications] Failed to save token:', error);
    }
  };

  // Send push notification to chat participants.
  // send-notification requires messageId for type=message.
  const sendPushNotification = async (
    chatId: string,
    messageText: string,
    messageId: string,
    type: 'message' | 'call' = 'message'
  ) => {
    if (!user) return;

    try {
      await supabase.functions.invoke('send-notification', {
        body: {
          chatId,
          senderId: user.id,
          messageText,
          messageId,
          type,
        },
      });
    } catch (error) {
      console.error('[PushNotifications] Failed to send notification:', error);
    }
  };

  // Clear badge count
  const clearBadge = async () => {
    try {
      const Notifications = await import('expo-notifications');
      await Notifications.setBadgeCountAsync(0);
    } catch (error) {
      if (__DEV__) console.warn('[PushNotifications] Could not clear badge:', error);
    }
  };

  // Remove token from server (on logout)
  const removeToken = async () => {
    if (!user || !expoPushToken) return;

    try {
      await supabase
        .from('push_tokens')
        .update({ is_active: false })
        .eq('user_id', user.id)
        .eq('token', expoPushToken);
    } catch (error) {
      console.error('[PushNotifications] Failed to remove token:', error);
    }
  };

  return {
    expoPushToken,
    notification,
    sendPushNotification,
    clearBadge,
    removeToken,
  };
}

// Register for push notifications
async function registerForPushNotificationsAsync(
  Notifications: typeof import('expo-notifications')
): Promise<string | undefined> {
  if (Platform.OS === 'web') {
    return;
  }

  let token: string | undefined;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'default',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FF231F7C',
    });
  }

  if (Device.isDevice) {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      console.log('Failed to get push token for push notification!');
      return;
    }

    try {
      // EAS injects the project id into app.json (extra.eas.projectId). The
      // env fallback is useful for local development, but a hardcoded slug is
      // not a valid project id and makes getExpoPushTokenAsync fail.
      const projectId =
        process.env.EXPO_PUBLIC_EAS_PROJECT_ID ||
        Constants.expoConfig?.extra?.eas?.projectId ||
        Constants.easConfig?.projectId;

      if (!projectId) {
        console.warn('[PushNotifications] EAS project id is missing; push token not requested');
        return;
      }

      token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
      if (__DEV__) console.log('[PushNotifications] Expo push token received');
    } catch (e) {
      console.error('Failed to get push token:', e);
    }
  } else {
    console.log('Must use physical device for Push Notifications');
  }

  return token;
}

// Send push notification via Expo Push API
export async function sendExpoPushNotification(
  tokens: string[],
  title: string,
  body: string,
  data: Record<string, any> = {}
): Promise<void> {
  const messages = tokens.map((token) => ({
    to: token,
    title,
    body,
    data,
    sound: 'default',
  }));

  try {
    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(messages),
    });
  } catch (error) {
    console.error('[PushNotifications] Failed to send via Expo:', error);
  }
}
