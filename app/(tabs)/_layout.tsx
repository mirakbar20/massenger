// ============================================================
// Tabs Layout — Bottom tab navigation (Чаты, Звонки, Профиль)
// ============================================================

import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Platform, StyleSheet, View, Text, useWindowDimensions } from 'react-native';
import { useNetworkState } from 'expo-network';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { GlobalSidebar } from '@/components/ui';
import { GestureHandlerRootView, GestureDetector, Gesture, Directions } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';
import * as LocalAuthentication from 'expo-local-authentication';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTranslation } from 'react-i18next';

export default function TabLayout() {
  const { colors, isDark } = useAppTheme();
  const networkState = useNetworkState();
  const isOffline = networkState.isConnected === false;
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const isDesktop = Platform.OS === 'web' && width >= 1024;
  const insets = useSafeAreaInsets();
  
  const [isFakeMode, setIsFakeMode] = React.useState(false);

  const activateFakeMode = () => {
    setIsFakeMode(true);
    alert('🚨 Активирован Фейковый аккаунт (Режим Ниндзя)');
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
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}>
        <Text style={{ color: colors.text, marginBottom: 20 }}>Нейтральный фейковый аккаунт</Text>
        <Text style={{ color: colors.primary }} onPress={deactivateFakeMode}>
          Вернуться (Face ID)
        </Text>
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <GestureDetector gesture={panicGesture}>
        <View style={{ flex: 1, flexDirection: isDesktop ? 'row' : 'column' }}>
          {isDesktop && <GlobalSidebar />}
      <View style={{ flex: 1 }}>
        {isOffline && (
          <View style={[styles.offlineBanner, { backgroundColor: '#FF3B30' }]}>
            <Text style={styles.offlineText}>Нет подключения к интернету</Text>
          </View>
        )}
        <Tabs
          screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.tabIconSelected,
          tabBarInactiveTintColor: colors.tabIconDefault,
          tabBarStyle: isDesktop ? { display: 'none' } : {
          backgroundColor: colors.tabBar,
          borderTopColor: colors.tabBarBorder,
          borderTopWidth: StyleSheet.hairlineWidth,
          height: Platform.OS === 'ios' ? 50 + insets.bottom : 60,
          paddingBottom: Platform.OS === 'ios' ? insets.bottom : 8,
          paddingTop: 8,
          ...Platform.select({
            web: {
              maxWidth: 600,
              alignSelf: 'center' as const,
              width: '100%',
            },
          }),
        },
        tabBarLabelStyle: {
          fontSize: Layout.fontSize.xs,
          fontWeight: '600',
          marginTop: 2,
        },
      }}
    >
      <Tabs.Screen name="index" options={{ href: null, tabBarButton: () => null }} />
      <Tabs.Screen name="projects" options={{ href: null, tabBarButton: () => null }} />
      <Tabs.Screen name="integrations" options={{ href: null, tabBarButton: () => null }} />
      <Tabs.Screen name="workflow" options={{ href: null, tabBarButton: () => null }} />
      <Tabs.Screen name="assistant" options={{ href: null, tabBarButton: () => null }} />
      <Tabs.Screen name="files" options={{ href: null, tabBarButton: () => null }} />
      <Tabs.Screen name="github" options={{ href: null, tabBarButton: () => null }} />
      <Tabs.Screen name="tasks" options={{ href: null, tabBarButton: () => null }} />
      <Tabs.Screen name="components" options={{ href: null, tabBarButton: () => null }} />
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
    paddingTop: 44, // Safe area approx
    paddingBottom: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineText: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '600',
  },
});
