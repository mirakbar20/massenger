// ============================================================
// Tabs Layout — Bottom tab navigation (Чаты, Звонки, Профиль)
// ============================================================

import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View, Text, Pressable } from 'react-native';
import { useNetworkState } from 'expo-network';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { GlobalSidebar, TabletNavigationRail } from '@/components/ui';
import { GestureHandlerRootView, GestureDetector, Gesture, Directions } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';
import * as LocalAuthentication from 'expo-local-authentication';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';

import { useTranslation } from 'react-i18next';
import { platformAlert } from '@/lib/platformAlert';
import { useResponsive } from '@/hooks/useResponsive';
import { useLowEndDevice } from '@/hooks/useLowEndDevice';
import { useAnimationsDisabled } from '@/hooks/useReduceMotion';
import { useReducedTransparency } from '@/hooks/useReducedTransparency';

export default function TabLayout() {
  const { colors, isDark } = useAppTheme();
  const networkState = useNetworkState();
  const isOffline = networkState.isConnected === false;
  const { t } = useTranslation();
  const { isDesktop, isTabletSplit } = useResponsive();
  const lowEndDevice = useLowEndDevice();
  const animationsDisabled = useAnimationsDisabled();
  const reducedTransparency = useReducedTransparency();
  const useBlurTabBar = !lowEndDevice && !animationsDisabled && !reducedTransparency;
  const insets = useSafeAreaInsets();
  
  const [isFakeMode, setIsFakeMode] = React.useState(false);

  const activateFakeMode = () => {
    setIsFakeMode(true);
    platformAlert(
      'Режим Ниндзя включён',
      'Показан нейтральный экран вместо ваших чатов. Свайп двумя пальцами вниз или биометрия — чтобы вернуться.'
    );
  };

  const deactivateFakeMode = async () => {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    const isEnrolled = await LocalAuthentication.isEnrolledAsync();
    
    if (hasHardware && isEnrolled) {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Подтвердите личность для возврата',
      });
      if (result.success) {
        setIsFakeMode(false);
      }
    } else {
      // Fallback
      setIsFakeMode(false);
    }
  };

  // Жест: Свайп двумя пальцами вниз
  const panicGesture = Gesture.Fling()
    .direction(Directions.DOWN)
    .numberOfPointers(2)
    .onStart(() => {
      if (!isFakeMode) {
        runOnJS(activateFakeMode)();
      }
    });

  if (isFakeMode) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background, padding: 24 }}>
        <Ionicons name="eye-off-outline" size={40} color={colors.textTertiary} style={{ marginBottom: 16 }} />
        <Text style={{ color: colors.text, fontSize: 17, fontWeight: '600', marginBottom: 8 }}>Нейтральный экран</Text>
        <Text style={{ color: colors.textSecondary, textAlign: 'center', marginBottom: 24 }}>
          Режим Ниндзя активен: ваши чаты скрыты от посторонних глаз.
        </Text>
        <Pressable
          onPress={deactivateFakeMode}
          hitSlop={12}
          style={{ backgroundColor: colors.primary, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 10 }}
        >
          <Text style={{ color: colors.onPrimary, fontWeight: '600' }}>Вернуться (биометрия)</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <GestureDetector gesture={panicGesture}>
        <View style={{ flex: 1, flexDirection: isDesktop || isTabletSplit ? 'row' : 'column' }}>
          {isDesktop && <GlobalSidebar />}
          {isTabletSplit && <TabletNavigationRail />}
      <View style={{ flex: 1 }}>
        {isOffline && (
          /* Оверлей поверх «чёлки» вместо потока: экраны не съезжают вниз,
             и не образуется двойной верхний отступ (инсеты баннера + инсеты экрана). */
          <View
            pointerEvents="none"
            style={[styles.offlineBanner, { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 30, paddingTop: Math.max(insets.top, 8), backgroundColor: '#FF3B30' }]}
          >
            <Text style={styles.offlineText}>Нет подключения к интернету</Text>
          </View>
        )}
        <Tabs
          screenOptions={{
          headerShown: false,
          animation: 'shift',
          tabBarHideOnKeyboard: true,
          tabBarActiveTintColor: colors.tabIconSelected,
          tabBarInactiveTintColor: colors.tabIconDefault,
          tabBarStyle: isDesktop || isTabletSplit ? { display: 'none' } : {
          backgroundColor: 'transparent',
          borderTopColor: colors.tabBarBorder,
          borderTopWidth: StyleSheet.hairlineWidth,
          height: 64 + Math.max(insets.bottom, 8),
          paddingBottom: Math.max(insets.bottom, 8),
          paddingTop: 8,
          // Одна центральная ось с экранами (у них шапки/контент maxWidth 600).
          maxWidth: 600,
          alignSelf: 'center',
          width: '100%',
        },
        tabBarBackground: () => (
          useBlurTabBar ? (
            <BlurView
              tint={isDark ? 'dark' : 'light'}
              intensity={42}
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: isDark ? 'rgba(19, 19, 37, 0.78)' : 'rgba(255, 255, 255, 0.78)' },
              ]}
            />
          ) : (
            <View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: isDark ? 'rgba(19, 19, 37, 0.97)' : 'rgba(255, 255, 255, 0.97)' },
              ]}
            />
          )
        ),
        tabBarLabelStyle: {
          fontSize: 12,
          fontWeight: '600',
          marginTop: 5,
          // На web RNW сжимал подпись до 7px (overflow:hidden + flexShrink),
          // и нижняя половина названий вкладок обрезалась.
          flexShrink: 0,
        },
      }}
    >
      <Tabs.Screen
        name="chats"
        options={{
          title: t('tabs.chats'),
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'chatbubbles' : 'chatbubbles-outline'}
              size={24}
              color={color}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="voice"
        options={{
          title: 'Комнаты',
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'mic' : 'mic-outline'}
              size={24}
              color={color}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="calls"
        options={{
          title: t('tabs.calls'),
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'call' : 'call-outline'}
              size={24}
              color={color}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t('tabs.profile'),
          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={focused ? 'person-circle' : 'person-circle-outline'}
              size={26}
              color={color}
            />
          ),
        }}
      />
        </Tabs>
        </View>
      </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  offlineBanner: {
    paddingBottom: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 6,
  },
});
