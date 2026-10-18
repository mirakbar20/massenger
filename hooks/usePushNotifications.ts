// ============================================================
// usePushNotifications — Push notification management
// ============================================================

import { useState, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as Device from 'expo-device';
import type * as NotificationsTypes from 'expo-notifications';
import { router } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';

export function usePushNotifications() {
  const user = useAuthStore((state) => state.user);
  const [expoPushToken, setExpoPushToken] = useState('');
  const [notification, setNotification] = useState<NotificationsTypes.Notification | false>(false);
  const notificationListener = useRef<NotificationsTypes.EventSubscription | null>(null);
  const responseListener = useRef<NotificationsTypes.EventSubscription | null>(null);

  useEffect(() => {
    // Push registration is optional and must never prevent the app from
    // starting. Load the native module only after a user is authenticated.
    if (!user) return;
    let mounted = true;

    const setupNotifications = async () => {
      try {
        const Notifications = await import('expo-notifications');
        if (!mounted) return;

        try {
          Notifications.setNotificationHandler({
            handleNotification: async () => ({
              shouldShowAlert: true,
              shouldPlaySound: true,
              shouldSetBadge: true,
              shouldShowBanner: true,
              shouldShowList: true,
            }),
          });

          // Listen for incoming notifications
          notificationListener.current = Notifications.addNotificationReceivedListener(
            (receivedNotification) => {
              if (!mounted) return;
              setNotification(receivedNotification);
              void Notifications.setBadgeCountAsync(
                (receivedNotification.request.content.badge as number) || 0
              ).catch(() => {});
            }
          );

          // Listen for notification taps
          responseListener.current = Notifications.addNotificationResponseReceivedListener(
            (response) => {
              const data = response.notification.request.content.data;
              if (data?.chatId) {
                router.push(`/chat/${data.chatId}`);
              }
            }
          );
        } catch (listenerError) {
          if (__DEV__) console.warn('[PushNotifications] Native listeners unavailable:', listenerError);
        }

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

  // Save push token to server
  const saveTokenToServer = async (token: string) => {
    if (!user) return;

    try {
      // Check if token already exists
      const { data: existingToken } = await supabase
        .from('push_tokens')
        .select('token')
        .eq('user_id', user.id)
        .eq('token', token)
        .single();

      if (existingToken) {
        // Update existing token
        await supabase
          .from('push_tokens')
          .update({
            is_active: true,
            updated_at: new Date().toISOString(),
          })
          .eq('user_id', user.id)
          .eq('token', token);
      } else {
        // Insert new token
        await supabase.from('push_tokens').insert({
          user_id: user.id,
          token,
          platform: Platform.OS,
          is_active: true,
        });
      }
    } catch (error) {
      console.error('[PushNotifications] Failed to save token:', error);
    }
  };

  // Send push notification to chat participants.
  // Deployed send-notification requires messageId for type=message.
  const sendPushNotification = async (
    chatId: string,
    messageText: string,
    messageId: string,
    type: 'message' | 'call' | 'system' = 'message'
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
      const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID || 'messenger-app';
      token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
      console.log('Expo Push Token:', token);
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
