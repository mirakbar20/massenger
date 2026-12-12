// ============================================================
// Profile Screen (Hub) — User profile details with Parallax
// ============================================================

import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Platform,
  Alert,
  ToastAndroid,
  useWindowDimensions,
  ActivityIndicator,
  Linking,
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
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { BlurView } from 'expo-blur';

const AnimatedImage = Animated.createAnimatedComponent(Image);
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { useAuthStore } from '@/store/useAuthStore';
import { Avatar, Divider, StatusSelectorSheet } from '@/components/ui';
import { BottomSheetModal } from '@gorhom/bottom-sheet';
import * as LocalAuthentication from 'expo-local-authentication';
import { supabase } from '@/lib/supabase';
import { platformAlert } from '@/lib/platformAlert';
import { resolveChatMediaUrlsBatch } from '@/lib/chatMediaUrl';

const HEADER_HEIGHT = 280;

interface ProfileMediaItem {
  id: string;
  url: string;
  type: 'image' | 'video' | 'file';
  createdAt: string;
  name?: string;
}

export default function ProfileScreen() {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { user, profile, signOut, updateProfile } = useAuthStore();
  
  const { width: screenWidth } = useWindowDimensions();
  // Restrict width on web to look good on desktop
  const containerWidth = Platform.OS === 'web' ? Math.min(screenWidth, 800) : screenWidth;
  
  const scrollY = useSharedValue(0);
  const pagerRef = useRef<any>(null);
  const sheetRef = useRef<BottomSheetModal>(null);
  const [activeTab, setActiveTab] = useState(0);
  const [isVaultUnlocked, setIsVaultUnlocked] = useState(false);

  const [stats, setStats] = useState({ media: 0, channels: 0, days: 0 });
  const [profileMedia, setProfileMedia] = useState<ProfileMediaItem[]>([]);
  const [isMediaLoading, setIsMediaLoading] = useState(false);
  const [mediaViewer, setMediaViewer] = useState<ProfileMediaItem | null>(null);

  useEffect(() => {
    async function fetchStats() {
      if (!user) return;
      
      try {
        // 1. Fetch Media Count
        const { count: mediaCount } = await supabase
          .from('messages')
          .select('*', { count: 'exact', head: true })
          .eq('sender_id', user.id)
          .in('type', ['image', 'video', 'file'])
          .is('deleted_at', null);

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

  useEffect(() => {
    if (!user?.id) {
      setProfileMedia([]);
      return;
    }

    let cancelled = false;
    const fetchProfileMedia = async () => {
      setIsMediaLoading(true);
      try {
        const { data, error } = await supabase
          .from('messages')
          .select('id, content, type, created_at, metadata')
          .eq('sender_id', user.id)
          .in('type', ['image', 'video', 'file'])
          .is('deleted_at', null)
          .order('created_at', { ascending: false })
          .limit(12);
        if (error) throw error;
        if (cancelled) return;

        const mapped: ProfileMediaItem[] = (data || [])
          .filter((row) => typeof row.content === 'string' && row.content.length > 0)
          .map((row) => ({
            id: row.id,
            url: row.content,
            type: row.type as ProfileMediaItem['type'],
            createdAt: row.created_at,
            name:
              row.metadata && typeof row.metadata === 'object'
                ? row.metadata.name
                : undefined,
          }));
        // chat-media is private: resolve signed URLs before rendering the grid.
        const signedUrls = await resolveChatMediaUrlsBatch(mapped.map((item) => item.url));
        const items = mapped.map((item, index) => ({ ...item, url: signedUrls[index] || item.url }));
        setProfileMedia(items);
      } catch (error) {
        if (__DEV__) console.warn('[Profile] Failed to load media:', error);
        if (!cancelled) setProfileMedia([]);
      } finally {
        if (!cancelled) setIsMediaLoading(false);
      }
    };

    void fetchProfileMedia();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const openMediaItem = (item: ProfileMediaItem) => {
    if (item.type === 'image') {
      setMediaViewer(item);
      return;
    }
    void Linking.openURL(item.url).catch(() => {
      platformAlert('Не удалось открыть', 'Проверьте, что файл ещё доступен.');
    });
  };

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

  const mediaRows = Math.max(1, Math.ceil(profileMedia.length / 3));
  const mediaPageHeight = Math.max(200, mediaRows * 100 + 24);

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
            <AnimatedImage source={{ uri: displayCover }} style={styles.coverImage} contentFit="cover" cachePolicy="memory-disk" />
            <View style={styles.coverGradient} />
          </Animated.View>

          {/* Profile Content */}
          <View style={[styles.contentContainer, { backgroundColor: colors.background }]}>
            <View style={styles.profileMeta}>
              <View style={styles.avatarWrapper}>
                <Pressable
                  style={[styles.storyRing, { borderColor: colors.primary }]}
                  onPress={() => router.push('/stories' as any)}
                  accessibilityRole="button"
                  accessibilityLabel="Открыть статусы"
                  accessibilityHint="Открывает экран статусов и создание нового статуса"
                >
                  <Avatar uri={displayAvatar} name={displayName} size="xl" />
                  <View
                    style={[
                      styles.storyAddBadge,
                      { backgroundColor: colors.primary, borderColor: colors.background },
                    ]}
                  >
                    <Ionicons name="add" size={14} color="#FFFFFF" />
                  </View>
                </Pressable>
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
            <View style={[styles.infoSection, { backgroundColor: colors.surface, marginHorizontal: Layout.spacing.lg, marginTop: Layout.spacing['2xl'], borderRadius: Layout.radius.xl, padding: Layout.spacing.lg, gap: Layout.spacing.lg }]}>
              {profile?.phone ? (
                <Pressable style={styles.infoRow} onPress={async () => {
                  await Clipboard.setStringAsync(profile.phone || '');
                  platformAlert('Скопировано', 'Номер телефона скопирован в буфер обмена');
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
                  platformAlert('Скопировано', 'Юзернейм скопирован в буфер обмена');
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
            <View style={[styles.completionCard, { backgroundColor: colors.surface, marginHorizontal: Layout.spacing.lg, marginTop: Layout.spacing.md, borderRadius: Layout.radius.xl, padding: Layout.spacing.lg }]}>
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
            <View style={[{ marginHorizontal: Layout.spacing.lg, marginTop: Layout.spacing.md, flexDirection: 'row', gap: Layout.spacing.md }]}>
              <Pressable style={[styles.quickActionBtn, { backgroundColor: colors.surface, flex: 1 }]} onPress={() => router.push('/settings/edit-profile')}>
                <Ionicons name="create-outline" size={22} color={colors.primary} />
                <Text style={[styles.quickActionText, { color: colors.text }]}>Ред.</Text>
              </Pressable>
              <Pressable style={[styles.quickActionBtn, { backgroundColor: colors.surface, flex: 1 }]} onPress={() => router.push('/settings/privacy')}>
                <Ionicons name="shield-checkmark-outline" size={22} color={colors.primary} />
                {/* На 320px ячейка ~88px: «Приватность» переносится на 2 строки
                    и растит кнопку — даём перенос внутри кнопки. */}
                <Text style={[styles.quickActionText, { color: colors.text }]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.85}>Приватность</Text>
              </Pressable>
              <Pressable style={[styles.quickActionBtn, { backgroundColor: colors.surface, flex: 1 }]} onPress={() => router.push('/settings')}>
                <Ionicons name="settings-outline" size={22} color={colors.primary} />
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
                  <Text style={[styles.counterLabel, { color: colors.textTertiary }]}>Чаты</Text>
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
              style={[styles.pagerView, { height: mediaPageHeight }]}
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
                {isMediaLoading ? (
                  <View style={styles.mediaEmpty}>
                    <ActivityIndicator color={colors.primary} />
                    <Text style={{ color: colors.textSecondary, marginTop: 8 }}>
                      Загружаем медиа…
                    </Text>
                  </View>
                ) : profileMedia.length === 0 ? (
                  <View style={styles.mediaEmpty}>
                    <Ionicons name="images-outline" size={28} color={colors.textTertiary} />
                    <Text style={{ color: colors.textSecondary, textAlign: 'center', paddingHorizontal: 24 }}>
                      Вы ещё не отправляли фото, видео или файлы
                    </Text>
                  </View>
                ) : (
                  <View style={styles.mediaGrid}>
                    {profileMedia.map((item) => (
                      <Pressable
                        key={item.id}
                        style={[styles.mediaTile, { backgroundColor: colors.surfaceSecondary }]}
                        onPress={() => openMediaItem(item)}
                        accessibilityRole="button"
                        accessibilityLabel={
                          item.type === 'image'
                            ? 'Открыть изображение'
                            : item.type === 'video'
                              ? 'Открыть видео'
                              : 'Открыть файл'
                        }
                      >
                        {item.type === 'image' ? (
                          <Image
                            source={{ uri: item.url }}
                            style={styles.mediaThumb}
                            contentFit="cover"
                            cachePolicy="memory-disk"
                          />
                        ) : (
                          <View style={styles.mediaFileTile}>
                            <Ionicons
                              name={item.type === 'video' ? 'videocam-outline' : 'document-text-outline'}
                              size={24}
                              color={colors.primary}
                            />
                            <Text
                              style={[styles.mediaFileName, { color: colors.textSecondary }]}
                              numberOfLines={1}
                            >
                              {item.type === 'video' ? 'Видео' : item.name || 'Файл'}
                            </Text>
                          </View>
                        )}
                        {item.type === 'video' && (
                          <View style={styles.mediaPlayBadge}>
                            <Ionicons name="play" size={14} color="#FFFFFF" />
                          </View>
                        )}
                      </Pressable>
                    ))}
                  </View>
                )}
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

            {/* Action Buttons — одна ось с карточками выше (16, как infoSection) */}
            <View style={{ marginHorizontal: Layout.spacing.lg, marginTop: 24, gap: 12 }}>
              <Pressable 
                style={[styles.quickActionBtn, { backgroundColor: 'rgba(255,59,48,0.08)',  }]} 
                onPress={() => {
                  platformAlert(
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

      {mediaViewer ? (
        <View style={styles.mediaViewerBackdrop}>
          <Image
            source={{ uri: mediaViewer.url }}
            style={styles.mediaViewerImage}
            contentFit="contain"
          />
          <Pressable
            style={[styles.mediaViewerClose, { top: insets.top + 12 }]}
            onPress={() => setMediaViewer(null)}
            accessibilityRole="button"
            accessibilityLabel="Закрыть просмотр"
          >
            <Ionicons name="close" size={26} color="#FFFFFF" />
          </Pressable>
        </View>
      ) : null}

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
    maxWidth: 800,
    width: '100%',
    alignSelf: 'center',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: 'rgba(150,150,150,0.1)',
    position: 'relative',
    overflow: 'hidden',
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
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 100,
  },
  navBarContent: {
    flex: 1,
    justifyContent: 'flex-end',
    paddingBottom: 10,
    alignItems: 'center',
  },
  navBarTitle: {
    fontSize: 17,
    fontWeight: '700',
    maxWidth: 200,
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
    ...Layout.shadow[2],
  },
  contentContainer: {
    marginTop: HEADER_HEIGHT - 30,
    borderTopLeftRadius: Layout.radius['2xl'],
    borderTopRightRadius: Layout.radius['2xl'],
    minHeight: 600,
    paddingTop: Layout.spacing.lg,
  },
  profileMeta: {
    alignItems: 'center',
    marginTop: -60,
  },
  avatarWrapper: {
    borderWidth: 4,
    borderColor: 'transparent',
    borderRadius: Layout.radius.full,
    marginBottom: Layout.spacing.sm,
  },
  storyRing: {
    borderWidth: 3,
    borderRadius: Layout.radius.full,
    padding: 2,
  },
  storyAddBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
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
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.sm,
    borderRadius: Layout.radius.chip,
    marginTop: Layout.spacing.sm,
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
    ...Layout.shadow[3],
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
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.sm,
    borderRadius: Layout.radius.button,
    backgroundColor: 'rgba(108, 92, 231, 0.1)',
    gap: Layout.spacing.xs,
  },
  hintText: {
    fontSize: 12,
    fontWeight: Layout.fontWeight.medium,
  },
  quickActionBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Layout.spacing.lg,
    borderRadius: Layout.radius.xl,
    gap: Layout.spacing.sm,
    ...Layout.shadow[2],
  },
  quickActionText: {
    fontSize: 13,
    fontWeight: Layout.fontWeight.medium,
  },
  bioSection: {
    paddingHorizontal: Layout.spacing.lg,
    paddingTop: Layout.spacing.lg,
  },
  bioText: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
  countersRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: Layout.spacing['2xl'],
    paddingVertical: Layout.spacing.lg,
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
    // 400px пустоты под «Медиа файлов пока нет» — на телефоне это больше
    // половины экрана. Пустое состояние компактное, страницы центрируются.
    height: 200,
  },
  page: {
    flex: 1,
    justifyContent: 'center',
  },
  mediaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    padding: 12,
    alignSelf: 'center',
    justifyContent: 'center',
  },
  mediaTile: {
    width: 92,
    height: 92,
    borderRadius: Layout.radius.md,
    overflow: 'hidden',
  },
  mediaThumb: {
    width: '100%',
    height: '100%',
  },
  mediaFileTile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: 6,
  },
  mediaFileName: {
    fontSize: 10,
    maxWidth: '100%',
  },
  mediaPlayBadge: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaEmpty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  mediaViewerBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1000,
    backgroundColor: 'rgba(0,0,0,0.92)',
  },
  mediaViewerImage: {
    width: '100%',
    height: '100%',
  },
  mediaViewerClose: {
    position: 'absolute',
    right: 16,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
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
    ...Layout.shadow[1],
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
