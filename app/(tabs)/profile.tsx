// ============================================================
// Profile Screen (Hub) — User profile details with Parallax
// ============================================================

import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Dimensions,
  Platform,
  Alert,
  ToastAndroid,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import Animated, {
  useAnimatedScrollHandler,
  useSharedValue,
  useAnimatedStyle,
  interpolate,
  Extrapolation,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { useAuthStore } from '@/store/useAuthStore';
import { Avatar, Divider, StatusSelectorSheet } from '@/components/ui';
import { BottomSheetModal } from '@gorhom/bottom-sheet';
import * as LocalAuthentication from 'expo-local-authentication';
import { supabase } from '@/lib/supabase';

const HEADER_HEIGHT = 280;

export default function ProfileScreen() {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { user, profile, signOut, updateProfile } = useAuthStore();
  
  const screenWidth = Dimensions.get('window').width;
  // Restrict width on web to look good on desktop
  const containerWidth = Platform.OS === 'web' ? Math.min(screenWidth, 800) : screenWidth;
  
  const scrollY = useSharedValue(0);
  const pagerRef = useRef<any>(null);
  const sheetRef = useRef<BottomSheetModal>(null);
  const [activeTab, setActiveTab] = useState(0);
  const [isVaultUnlocked, setIsVaultUnlocked] = useState(false);

  const [stats, setStats] = useState({ media: 0, channels: 0, days: 0 });

  useEffect(() => {
    async function fetchStats() {
      if (!user) return;
      
      try {
        // 1. Fetch Media Count
        const { count: mediaCount } = await supabase
          .from('messages')
          .select('*', { count: 'exact', head: true })
          .eq('sender_id', user.id)
          .in('type', ['image', 'video', 'file']);

        // 2. Fetch Channels Count
        const { count: channelsCount } = await supabase
          .from('chat_participants')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', user.id);

        // 3. Calculate Days
        let diffDays = 1;
        if (user.created_at) {
          const createdAt = new Date(user.created_at);
          const now = new Date();
          const diffTime = Math.abs(now.getTime() - createdAt.getTime());
          diffDays = Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));
        }

        setStats({
          media: mediaCount || 0,
          channels: channelsCount || 0,
          days: diffDays,
        });
      } catch (error) {
        console.error('Failed to fetch stats:', error);
      }
    }
    fetchStats();
  }, [user]);

  const handleTabChange = async (position: number) => {
    if (position === 1 && !isVaultUnlocked) {
      const hasAuth = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      
      if (hasAuth && isEnrolled) {
        const result = await LocalAuthentication.authenticateAsync({
          promptMessage: 'Разблокировать Хранилище',
          fallbackLabel: 'Использовать пароль',
        });
        if (result.success) {
          setIsVaultUnlocked(true);
          setActiveTab(position);
          pagerRef.current?.scrollTo({ x: containerWidth * position, animated: true });
        } else {
          setActiveTab(0);
          pagerRef.current?.scrollTo({ x: 0, animated: true });
        }
      } else {
        setIsVaultUnlocked(true);
        setActiveTab(position);
        pagerRef.current?.scrollTo({ x: containerWidth * position, animated: true });
      }
    } else {
      setActiveTab(position);
      pagerRef.current?.scrollTo({ x: containerWidth * position, animated: true });
    }
  };

  const displayName = profile?.name || user?.email?.split('@')[0] || 'User';
  const displayAvatar = profile?.avatar || `https://ui-avatars.com/api/?name=${displayName}`;
  const displayCover = profile?.coverUrl || 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?q=80&w=1000';

  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.value = event.contentOffset.y;
  });

  const headerAnimatedStyle = useAnimatedStyle(() => {
    return {
      transform: [
        {
          translateY: interpolate(
            scrollY.value,
            [-HEADER_HEIGHT, 0, HEADER_HEIGHT],
            [-HEADER_HEIGHT / 2, 0, HEADER_HEIGHT * 0.75],
            Extrapolation.CLAMP
          ),
        },
        {
          scale: interpolate(scrollY.value, [-HEADER_HEIGHT, 0], [2, 1], {
            extrapolateRight: Extrapolation.CLAMP,
          }),
        },
      ],
    };
  });

  const navBarAnimatedStyle = useAnimatedStyle(() => {
    const opacity = interpolate(
      scrollY.value,
      [HEADER_HEIGHT - 100, HEADER_HEIGHT - 50],
      [0, 1],
      Extrapolation.CLAMP
    );
    return {
      opacity,
      zIndex: opacity > 0 ? 100 : -1,
    };
  });

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Centered Wrapper for Desktop Support */}
      <View style={styles.webWrapper}>
        {/* Blurred Sticky Nav Bar */}
        <Animated.View style={[styles.stickyNavBar, { paddingTop: insets.top }, navBarAnimatedStyle]}>
          <BlurView intensity={isDark ? 50 : 80} tint={isDark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
          <View style={styles.navBarContent}>
            <Text style={[styles.navBarTitle, { color: colors.text }]}>{displayName}</Text>
          </View>
        </Animated.View>
         {/* Floating Action Buttons */}
        <View style={[styles.fabContainer, { top: insets.top + 10, flexDirection: 'row', gap: 10 }]}>
          <Pressable style={styles.fabBtn} onPress={() => router.push('/settings/edit-profile')}>
            <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />
            <Ionicons name="create-outline" size={24} color="#FFF" />
          </Pressable>
          <Pressable style={styles.fabBtn} onPress={() => router.push('/settings/qr' as any)}>
            <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />
            <Ionicons name="qr-code-outline" size={24} color="#FFF" />
          </Pressable>
          <Pressable style={styles.fabBtn} onPress={() => router.push('/settings')}>
            <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />
            <Ionicons name="settings-outline" size={24} color="#FFF" />
          </Pressable>
        </View>

        <Animated.ScrollView
          onScroll={onScroll}
          scrollEventThrottle={16}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 100 }}
        >
          {/* Parallax Header Image */}
          <Animated.View style={[styles.headerContainer, headerAnimatedStyle]}>
            <Animated.Image source={{ uri: displayCover }} style={styles.coverImage} />
            <View style={styles.coverGradient} />
          </Animated.View>

          {/* Profile Content */}
          <View style={[styles.contentContainer, { backgroundColor: colors.background }]}>
            <View style={styles.profileMeta}>
              <View style={styles.avatarWrapper}>
                <Avatar uri={displayAvatar} name={displayName} size="xl" />
              </View>
              <View style={styles.nameRow}>
                <Text style={[styles.nameText, { color: colors.text }]}>{displayName}</Text>
                {profile?.isPremium && (
                  <Ionicons name="star" size={20} color="#FFD700" style={{ marginLeft: 6 }} />
                )}
              </View>
              {profile?.username ? (
                <Text style={[styles.usernameText, { color: colors.textSecondary }]}>@{profile.username}</Text>
              ) : null}
              
              <Pressable 
                style={[styles.statusBadge, { backgroundColor: colors.surfaceSecondary }]}
                onPress={() => sheetRef.current?.present()}
              >
                <Text style={styles.statusEmoji}>{profile?.richStatus?.icon || '💬'}</Text>
                <Text style={[styles.statusText, { color: colors.text }]}>
                  {profile?.richStatus?.text || 'Установить статус'}
                </Text>
              </Pressable>
            </View>

            {/* Telegram-style Info Section */}
            <View style={[styles.infoSection, { backgroundColor: colors.surface, marginHorizontal: 16, marginTop: 24, borderRadius: 16, padding: 16, gap: 16 }]}>
              {profile?.phone ? (
                <Pressable style={styles.infoRow} onPress={async () => {
                  await Clipboard.setStringAsync(profile.phone || '');
                  Alert.alert('Скопировано', 'Номер телефона скопирован в буфер обмена');
                }}>
                  <Ionicons name="call-outline" size={22} color={colors.primary} />
                  <View style={styles.infoContent}>
                    <Text style={[styles.infoValue, { color: colors.text }]}>{profile.phone}</Text>
                    <Text style={[styles.infoLabel, { color: colors.textTertiary }]}>Телефон</Text>
                  </View>
                </Pressable>
              ) : null}

              <Pressable style={styles.infoRow} onPress={async () => {
                if (profile?.username) {
                  await Clipboard.setStringAsync(`@${profile.username}`);
                  Alert.alert('Скопировано', 'Юзернейм скопирован в буфер обмена');
                }
              }}>
                <Ionicons name="at-outline" size={22} color={colors.primary} />
                <View style={styles.infoContent}>
                  <Text style={[styles.infoValue, { color: colors.text }]}>
                    {profile?.username ? `@${profile.username}` : 'Не указан'}
                  </Text>
                  <Text style={[styles.infoLabel, { color: colors.textTertiary }]}>Имя пользователя</Text>
                </View>
              </Pressable>

              <View style={styles.infoRow}>
                <Ionicons name="information-circle-outline" size={22} color={colors.primary} />
                <View style={styles.infoContent}>
                  <Text style={[styles.infoValue, { color: colors.text }]}>
                    {profile?.bio || 'Не указано'}
                  </Text>
                  <Text style={[styles.infoLabel, { color: colors.textTertiary }]}>О себе</Text>
                </View>
              </View>

              {profile?.birthday ? (
                <View style={styles.infoRow}>
                  <Ionicons name="gift-outline" size={22} color={colors.primary} />
                  <View style={styles.infoContent}>
                    <Text style={[styles.infoValue, { color: colors.text }]}>{profile.birthday}</Text>
                    <Text style={[styles.infoLabel, { color: colors.textTertiary }]}>День рождения</Text>
                  </View>
                </View>
              ) : null}
            </View>

            {/* Profile Completion */}
            <View style={[styles.completionCard, { backgroundColor: colors.surface, marginHorizontal: 16, marginTop: 16, borderRadius: 16, padding: 16 }]}>
              <View style={styles.completionHeader}>
                <Text style={[styles.completionTitle, { color: colors.text }]}>Заполненность профиля</Text>
                <Text style={[styles.completionPercent, { color: colors.primary }]}>
                  {Math.min(100, (
                    (profile?.name ? 20 : 0) +
                    (profile?.username ? 20 : 0) +
                    (profile?.bio ? 20 : 0) +
                    (profile?.avatar ? 20 : 0) +
                    (profile?.phone ? 20 : 0)
                  ))}%
                </Text>
              </View>
              <View style={[styles.progressBar, { backgroundColor: colors.border }]}>
                <View style={[styles.progressFill, {
                  backgroundColor: colors.primary,
                  width: `${Math.min(100, (
                    (profile?.name ? 20 : 0) +
                    (profile?.username ? 20 : 0) +
                    (profile?.bio ? 20 : 0) +
                    (profile?.avatar ? 20 : 0) +
                    (profile?.phone ? 20 : 0)
                  ))}%`
                }]} />
              </View>
              <View style={styles.completionHints}>
                {!profile?.username && (
                  <Pressable style={styles.hintChip} onPress={() => router.push('/settings/edit-profile')}>
                    <Ionicons name="at-outline" size={14} color={colors.primary} />
                    <Text style={[styles.hintText, { color: colors.primary }]}>Добавить @username</Text>
                  </Pressable>
                )}
                {!profile?.bio && (
                  <Pressable style={styles.hintChip} onPress={() => router.push('/settings/edit-profile')}>
                    <Ionicons name="information-circle-outline" size={14} color={colors.primary} />
                    <Text style={[styles.hintText, { color: colors.primary }]}>Рассказать о себе</Text>
                  </Pressable>
                )}
                {!profile?.phone && (
                  <Pressable style={styles.hintChip} onPress={() => router.push('/settings/edit-profile')}>
                    <Ionicons name="call-outline" size={14} color={colors.primary} />
                    <Text style={[styles.hintText, { color: colors.primary }]}>Добавить телефон</Text>
                  </Pressable>
                )}
              </View>
            </View>

            {/* Quick Actions */}
            <View style={[{ marginHorizontal: 16, marginTop: 16, flexDirection: 'row', gap: 12 }]}>
              <Pressable style={[styles.quickActionBtn, { backgroundColor: colors.surface, flex: 1 }]} onPress={() => router.push('/settings/edit-profile')}>
                <Ionicons name="create-outline" size={24} color={colors.primary} />
                <Text style={[styles.quickActionText, { color: colors.text }]}>Редактировать</Text>
              </Pressable>
              <Pressable style={[styles.quickActionBtn, { backgroundColor: colors.surface, flex: 1 }]} onPress={() => router.push('/settings/privacy')}>
                <Ionicons name="shield-checkmark-outline" size={24} color={colors.primary} />
                <Text style={[styles.quickActionText, { color: colors.text }]}>Приватность</Text>
              </Pressable>
              <Pressable style={[styles.quickActionBtn, { backgroundColor: colors.surface, flex: 1 }]} onPress={() => router.push('/settings')}>
                <Ionicons name="settings-outline" size={24} color={colors.primary} />
                <Text style={[styles.quickActionText, { color: colors.text }]}>Ещё</Text>
              </Pressable>
            </View>

            <View style={styles.bioSection}>
              <View style={styles.countersRow}>
                <View style={styles.counterItem}>
                  <Text style={[styles.counterValue, { color: colors.text }]}>{stats.media}</Text>
                  <Text style={[styles.counterLabel, { color: colors.textTertiary }]}>Медиа</Text>
                </View>
                <View style={styles.counterItem}>
                  <Text style={[styles.counterValue, { color: colors.text }]}>{stats.channels}</Text>
                  <Text style={[styles.counterLabel, { color: colors.textTertiary }]}>Каналы</Text>
                </View>
                <View style={styles.counterItem}>
                  <Text style={[styles.counterValue, { color: colors.text }]}>{stats.days}</Text>
                  <Text style={[styles.counterLabel, { color: colors.textTertiary }]}>Дней с нами</Text>
                </View>
              </View>
            </View>

            <View style={[styles.tabsHeader, { borderBottomColor: colors.border }]}>
              <Pressable style={styles.tabBtn} onPress={() => handleTabChange(0)}>
                <Text style={[styles.tabText, activeTab === 0 ? { color: colors.primary } : { color: colors.textSecondary }]}>Медиа</Text>
                {activeTab === 0 && <View style={[styles.activeTabIndicator, { backgroundColor: colors.primary }]} />}
              </Pressable>
              <Pressable style={styles.tabBtn} onPress={() => handleTabChange(1)}>
                <Text style={[styles.tabText, activeTab === 1 ? { color: colors.primary } : { color: colors.textSecondary }]}>
                  <Ionicons name={isVaultUnlocked ? "lock-open" : "lock-closed"} size={14} /> Хранилище
                </Text>
                {activeTab === 1 && <View style={[styles.activeTabIndicator, { backgroundColor: colors.primary }]} />}
              </Pressable>
            </View>

            <Animated.ScrollView
              ref={pagerRef}
              style={styles.pagerView}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              scrollEventThrottle={16}
              onMomentumScrollEnd={(e) => {
                const position = Math.round(e.nativeEvent.contentOffset.x / containerWidth);
                if (position !== activeTab) {
                  handleTabChange(position);
                }
              }}
            >
              <View style={[styles.page, { width: containerWidth }]}>
                <Text style={[{ color: colors.textSecondary, marginTop: 20, textAlign: 'center' }]}>Медиа файлов пока нет</Text>
              </View>
              <View style={[styles.page, { width: containerWidth }]}>
                {!isVaultUnlocked ? (
                  <View style={styles.vaultLocked}>
                    <Ionicons name="finger-print" size={64} color={colors.primary} />
                    <Text style={[{ color: colors.text, marginTop: 12, fontSize: 16 }]}>Разблокируйте, чтобы увидеть</Text>
                  </View>
                ) : (
                  <View style={styles.vaultUnlocked}>
                    <Text style={[{ color: colors.text, marginTop: 20, textAlign: 'center' }]}>Секретные сообщения и пароли ✨</Text>
                  </View>
                )}
              </View>
            </Animated.ScrollView>

            {/* Action Buttons */}
            <View style={{ marginHorizontal: 16, marginTop: 24, gap: 12 }}>
              <Pressable 
                style={[styles.quickActionBtn, { backgroundColor: '#FFD70015', borderWidth: 1, borderColor: '#FFD70040' }]} 
                onPress={() => router.push('/premium' as any)}
              >
                <Ionicons name="star" size={22} color="#FFD700" />
                <Text style={{ color: '#FFD700', fontWeight: '700', fontSize: 15 }}>NexusX Premium</Text>
              </Pressable>
              
              <Pressable 
                style={[styles.quickActionBtn, { backgroundColor: 'rgba(255,59,48,0.08)', borderWidth: 1, borderColor: 'rgba(255,59,48,0.2)' }]} 
                onPress={() => {
                  Alert.alert(
                    'Выход',
                    'Вы уверены, что хотите выйти из аккаунта?',
                    [
                      { text: 'Отмена', style: 'cancel' },
                      { text: 'Выйти', style: 'destructive', onPress: () => signOut() }
                    ]
                  );
                }}
              >
                <Ionicons name="log-out-outline" size={22} color="#FF3B30" />
                <Text style={{ color: '#FF3B30', fontWeight: '700', fontSize: 15 }}>Выйти из аккаунта</Text>
              </Pressable>
            </View>

          </View>
        </Animated.ScrollView>
      </View>

      <StatusSelectorSheet 
        sheetRef={sheetRef}
        onSelectStatus={async (status) => {
          if (status) {
            await updateProfile({ richStatus: { text: status.text, icon: status.icon } });
          } else {
            await updateProfile({ richStatus: undefined });
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  webWrapper: {
    flex: 1,
    ...Platform.select({
      web: {
        maxWidth: 800,
        width: '100%',
        alignSelf: 'center',
        borderLeftWidth: 1,
        borderRightWidth: 1,
        borderColor: 'rgba(150,150,150,0.1)',
        position: 'relative',
        overflow: 'hidden',
      }
    })
  },
  headerContainer: {
    height: HEADER_HEIGHT,
    width: '100%',
    position: 'absolute',
    top: 0,
    zIndex: 0,
  },
  coverImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  coverGradient: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  stickyNavBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 90,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 100,
  },
  navBarContent: {
    flex: 1,
    justifyContent: 'flex-end',
    paddingBottom: 12,
  },
  navBarTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  fabContainer: {
    position: 'absolute',
    right: 16,
    zIndex: 101,
  },
  fabBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
  },
  contentContainer: {
    marginTop: HEADER_HEIGHT - 30,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    minHeight: Dimensions.get('window').height - HEADER_HEIGHT + 30,
    paddingTop: 16,
  },
  profileMeta: {
    alignItems: 'center',
    marginTop: -60,
  },
  avatarWrapper: {
    borderWidth: 4,
    borderColor: 'transparent',
    borderRadius: 60,
    marginBottom: 12,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  nameText: {
    fontSize: 24,
    fontWeight: 'bold',
  },
  emailText: {
    fontSize: 14,
    marginTop: 2,
  },
  usernameText: {
    fontSize: 15,
    fontWeight: '600',
    marginTop: 4,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    marginTop: 12,
  },
  statusEmoji: {
    fontSize: 16,
    marginRight: 6,
  },
  statusText: {
    fontSize: 14,
    fontWeight: '500',
  },
  completionCard: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  completionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  completionTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  completionPercent: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  progressBar: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  completionHints: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  hintChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: 'rgba(108, 92, 231, 0.1)',
    gap: 4,
  },
  hintText: {
    fontSize: 12,
    fontWeight: '500',
  },
  quickActionBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    borderRadius: 12,
    gap: 8,
  },
  quickActionText: {
    fontSize: 13,
    fontWeight: '500',
  },
  bioSection: {
    paddingHorizontal: 20,
    paddingTop: 24,
  },
  bioText: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
  countersRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: 24,
    paddingVertical: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(150,150,150,0.2)',
  },
  counterItem: {
    alignItems: 'center',
  },
  counterValue: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  counterLabel: {
    fontSize: 12,
    marginTop: 4,
  },
  tabsHeader: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginTop: 12,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 16,
    alignItems: 'center',
  },
  tabText: {
    fontSize: 15,
    fontWeight: '600',
  },
  activeTabIndicator: {
    position: 'absolute',
    bottom: -1,
    width: 60,
    height: 3,
    borderRadius: 2,
  },
  pagerView: {
    height: 400,
  },
  page: {
    flex: 1,
  },
  vaultLocked: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  vaultUnlocked: {
    flex: 1,
  },
  infoSection: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 1,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  infoContent: {
    flex: 1,
  },
  infoValue: {
    fontSize: 16,
    fontWeight: '500',
  },
  infoLabel: {
    fontSize: 12,
    marginTop: 2,
  },
});
