// ============================================================
// usePushNotifications — Push notification management
// ============================================================

import { useState, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';

// Configure notification handler
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export function usePushNotifications() {
  const user = useAuthStore((state) => state.user);
  const [expoPushToken, setExpoPushToken] = useState('');
  const [notification, setNotification] = useState<Notifications.Notification | false>(false);
  const notificationListener = useRef<Notifications.EventSubscription | null>(null);
  const responseListener = useRef<Notifications.EventSubscription | null>(null);

  useEffect(() => {
    registerForPushNotificationsAsync().then((token) => {
      if (token) {
        setExpoPushToken(token);
        // Save token to Supabase
        saveTokenToServer(token);
      }
    });

    // Listen for incoming notifications
    notificationListener.current = Notifications.addNotificationReceivedListener(
      (notification) => {
        setNotification(notification);
        // Update badge count
        Notifications.setBadgeCountAsync(
          (notification.request.content.badge as number) || 0
        );
      }
    );

    // Listen for notification taps (touched to trigger Metro rebuild)
    responseListener.current = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const data = response.notification.request.content.data;
        // Navigate to the chat if chatId is present
        if (data?.chatId) {
          router.push(`/chat/${data.chatId}`);
        }
      }
    );

    return () => {
      if (notificationListener.current) {
        notificationListener.current.remove();
      }
      if (responseListener.current) {
        responseListener.current.remove();
      }
    };
  }, []);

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

  // Send push notification to chat participants
  const sendPushNotification = async (
    chatId: string,
    messageText: string,
    type: 'message' | 'call' | 'system' = 'message'
  ) => {
    if (!user) return;

    try {
      await supabase.functions.invoke('send-notification', {
        body: {
          chatId,
          senderId: user.id,
          messageText,
          type,
        },
      });
    } catch (error) {
      console.error('[PushNotifications] Failed to send notification:', error);
    }
  };

  // Clear badge count
  const clearBadge = async () => {
    await Notifications.setBadgeCountAsync(0);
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
async function registerForPushNotificationsAsync(): Promise<string | undefined> {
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
