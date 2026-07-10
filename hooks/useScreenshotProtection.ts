import { useEffect } from 'react';
import * as ScreenCapture from 'expo-screen-capture';
import { Platform } from 'react-native';

export function useScreenshotProtection(isActive: boolean, onScreenshotDetected?: () => void) {
  useEffect(() => {
    let subscription: ScreenCapture.Subscription | null = null;

    const setupProtection = async () => {
      if (isActive) {
        // Запрещаем запись экрана и скриншоты (работает в основном на Android)
        await ScreenCapture.preventScreenCaptureAsync();
        
        // Слушаем попытки скриншотов (iOS/Android)
        subscription = ScreenCapture.addScreenshotListener(() => {
          if (onScreenshotDetected) {
            onScreenshotDetected();
          }
        });
      } else {
        await ScreenCapture.allowScreenCaptureAsync();
        if (subscription) {
          subscription.remove();
        }
      }
    };

    if (Platform.OS !== 'web') {
      setupProtection();
    }

    return () => {
      if (Platform.OS !== 'web') {
        ScreenCapture.allowScreenCaptureAsync();
        if (subscription) {
          subscription.remove();
        }
      }
    };
  }, [isActive, onScreenshotDetected]);
}
