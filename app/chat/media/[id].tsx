// ============================================================
// ChatMediaScreen — shared photos, videos, files, voice and links
// ============================================================

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useResponsive } from '@/hooks/useResponsive';
import { Layout } from '@/constants/Layout';
import { formatDuration, formatFileSize, formatMessageDate } from '@/utils';
import { openExternal } from '@/lib/openExternal';
import {
  CHAT_MEDIA_TABS,
  fetchChatMediaCounts,
  fetchChatMediaPage,
  type ChatMediaCounts,
  type ChatMediaItem,
  type ChatMediaKind,
} from '@/lib/chatMediaGallery';

const PAGE_SIZE = 60;
const GRID_GAP = 3;

function isMediaKind(kind: string | undefined): kind is ChatMediaKind {
  return CHAT_MEDIA_TABS.some((tab) => tab.key === kind);
}

function VideoViewer({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (instance) => {
    instance.loop = false;
    // Ручной старт: авто-воспроизведение гонит трафик и звук внезапно.
  });

  return <VideoView player={player} style={styles.viewerVideo} contentFit="contain" nativeControls />;
}

const VoiceRow = React.memo(function VoiceRow({ item, colors }: { item: ChatMediaItem; colors: any }) {
  const player = useAudioPlayer(item.url, { updateInterval: 200 });
  const status = useAudioPlayerStatus(player);
  const duration = status.duration || item.duration || 0;
  const progress = duration > 0 ? Math.min(1, Math.max(0, status.currentTime / duration)) : 0;

  const togglePlayback = async () => {
    if (!status.isLoaded) return;
    try {
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
      if (status.playing) {
        player.pause();
      } else {
        if (status.didJustFinish) await player.seekTo(0);
        player.play();
      }
    } catch (error) {
      if (__DEV__) console.warn('[ChatMedia] Voice playback failed:', error);
    }
  };

  return (
    <Pressable
      style={({ pressed }) => [
        styles.listRow,
        { backgroundColor: colors.surface, opacity: pressed ? 0.86 : 1 },
      ]}
      onPress={togglePlayback}
      accessibilityRole="button"
      accessibilityLabel={status.playing ? 'Поставить голосовое на паузу' : 'Воспроизвести голосовое'}
    >
      <View style={[styles.rowIcon, { backgroundColor: colors.primary + '18' }]}>
        <Ionicons name={status.playing ? 'pause' : 'play'} size={20} color={colors.primary} />
      </View>
      <View style={styles.rowBody}>
        <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
          Голосовое сообщение
        </Text>
        <View style={[styles.progressTrack, { backgroundColor: colors.border }]}>
          <View style={[styles.progressFill, { backgroundColor: colors.primary, width: `${progress * 100}%` }]} />
        </View>
      </View>
      <Text style={[styles.rowMeta, { color: colors.textSecondary }]}>
        {formatDuration(Math.round(duration))}
      </Text>
    </Pressable>
  );
});

const FileRow = React.memo(function FileRow({ item, colors }: { item: ChatMediaItem; colors: any }) {
  return (
    <Pressable
      style={({ pressed }) => [
        styles.listRow,
        { backgroundColor: colors.surface, opacity: pressed ? 0.86 : 1 },
      ]}
      onPress={() => void openExternal(item.url)}
      accessibilityRole="button"
      accessibilityLabel={`Открыть файл ${item.name || ''}`}
    >
      <View style={[styles.rowIcon, { backgroundColor: colors.primary + '18' }]}>
        <Ionicons name="document-text-outline" size={22} color={colors.primary} />
      </View>
      <View style={styles.rowBody}>
        <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={2}>
          {item.name || 'Файл'}
        </Text>
        <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
          {[formatFileSize(item.size), formatMessageDate(item.createdAt)].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <Ionicons name="download-outline" size={21} color={colors.primary} />
    </Pressable>
  );
});

const LinkRow = React.memo(function LinkRow({ item, colors }: { item: ChatMediaItem; colors: any }) {
  const url = item.linkUrl || item.url;
  const displayUrl = url.replace(/^https?:\/\//, '');
  // Схлопнуть пробелы, оставшиеся после вырезания URL из текста.
  const snippet = String(item.text || '').replace(url, '').replace(/\s+/g, ' ').trim();

  return (
    <Pressable
      style={({ pressed }) => [
        styles.listRow,
        { backgroundColor: colors.surface, opacity: pressed ? 0.86 : 1 },
      ]}
      onPress={() => void openExternal(url)}
      accessibilityRole="link"
      accessibilityLabel={`Открыть ссылку ${displayUrl}`}
    >
      <View style={[styles.rowIcon, { backgroundColor: colors.primary + '18' }]}>
        <Ionicons name="link-outline" size={22} color={colors.primary} />
      </View>
      <View style={styles.rowBody}>
        {/* #2AABEE на белом даёт ~2.6:1 — для текста берём colors.text. */}
        <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
          {displayUrl}
        </Text>
        {snippet ? (
          <Text style={[styles.rowSubtitle, { color: colors.textSecondary }]} numberOfLines={2}>
            {snippet}
          </Text>
        ) : null}
        <Text style={[styles.rowSubtitle, { color: colors.textTertiary }]}>
          {formatMessageDate(item.createdAt)}
        </Text>
      </View>
      <Ionicons name="open-outline" size={19} color={colors.textTertiary} />
    </Pressable>
  );
});

const MediaTile = React.memo(function MediaTile({
  item,
  size,
  colors,
  onPress,
}: {
  item: ChatMediaItem;
  size: number;
  colors: any;
  onPress: () => void;
}) {
  const stamp = formatMessageDate(item.createdAt);
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        {
          width: size,
          height: size,
          backgroundColor: colors.surfaceSecondary,
          borderColor: colors.border,
          opacity: pressed ? 0.82 : 1,
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel={item.kind === 'video' ? `Открыть видео от ${stamp}` : `Открыть фото от ${stamp}`}
    >
      {item.kind === 'photo' ? (
        // Миниатюра, когда загрузчик её сохранил, иначе оригинал.
        <Image
          source={{ uri: item.thumbnail ?? item.url }}
          style={styles.tileImage}
          contentFit="cover"
          transition={120}
          recyclingKey={item.id}
        />
      ) : (
        <View style={styles.videoTile}>
          {item.thumbnail ? (
            <Image source={{ uri: item.thumbnail }} style={styles.tileImage} contentFit="cover" transition={120} />
          ) : null}
          <View style={styles.videoOverlay}>
            <Ionicons name="play-circle" size={36} color="rgba(255,255,255,0.92)" />
          </View>
          {item.duration ? (
            <View style={styles.durationBadge}>
              <Text style={styles.durationText}>{formatDuration(Math.round(item.duration))}</Text>
            </View>
          ) : null}
        </View>
      )}
    </Pressable>
  );
});

export default function ChatMediaScreen() {
  const { id, tab } = useLocalSearchParams<{ id?: string; tab?: string }>();
  const chatId = String(id || '');
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { width, contentMaxWidth } = useResponsive();

  const initialKind: ChatMediaKind = isMediaKind(tab) ? tab : 'photo';
  const [activeKind, setActiveKind] = useState<ChatMediaKind>(initialKind);
  const [counts, setCounts] = useState<ChatMediaCounts | null>(null);
  const [items, setItems] = useState<ChatMediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewer, setViewer] = useState<ChatMediaItem | null>(null);
  const requestRef = useRef(0);
  const snapshotRef = useRef('');
  const nextOffsetRef = useRef(0);
  const tabsRef = useRef<ScrollView>(null);
  const tabLayouts = useRef<Record<string, { x: number; width: number }>>({});

  // Активная вкладка может оказаться за краем экрана (5 чипов > 360px),
  // особенно при входе с ?tab=link — прокатываем её в видимую зону.
  const scrollTabIntoView = (kind: ChatMediaKind, animated = true) => {
    const layout = tabLayouts.current[kind];
    if (layout && tabsRef.current) {
      tabsRef.current.scrollTo({ x: Math.max(0, layout.x - Layout.spacing.md), animated });
    }
  };

  useEffect(() => {
    scrollTabIntoView(activeKind, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKind]);

  const columns = width >= 1024 ? 5 : width >= 768 ? 4 : 3;
  const contentWidth = Math.min(width, contentMaxWidth + Layout.spacing.lg * 2);
  const tileSize = Math.max(
    72,
    Math.floor((contentWidth - Layout.spacing.md * 2 - GRID_GAP * (columns - 1)) / columns),
  );
  const isGrid = activeKind === 'photo' || activeKind === 'video';
  const activeTab = CHAT_MEDIA_TABS.find((item) => item.key === activeKind) || CHAT_MEDIA_TABS[0];

  const loadItems = useCallback(
    async (kind: ChatMediaKind, offset = 0, append = false, silent = false) => {
      if (!chatId) return;
      const requestId = ++requestRef.current;

      if (append) setLoadingMore(true);
      else if (!silent) {
        setLoading(true);
        setError(null);
      }

      // Замороженное окно времени: страница «до» фиксируется один раз за
      // (пере)загрузку, поэтому paging не пропустит и не продублирует строки,
      // пока в чат приходят новые сообщения.
      if (!append) snapshotRef.current = new Date().toISOString();

      try {
        const page = await fetchChatMediaPage(chatId, kind, {
          limit: PAGE_SIZE,
          offset,
          snapshotIso: snapshotRef.current,
        });
        if (requestId !== requestRef.current) return;
        setItems((previous) => {
          if (!append) return page.items;
          // Защита от дубля ключей FlatList, если рантайм сместил окно.
          const seen = new Set(previous.map((item) => item.id));
          return [...previous, ...page.items.filter((item) => !seen.has(item.id))];
        });
        // hasMore/nextOffset считаются по сырым строкам: строки, которые
        // отбросил маппер, не должны обрывать историю.
        setHasMore(page.hasMore);
        nextOffsetRef.current = page.nextOffset;
        setError(null);
      } catch (loadError: any) {
        if (requestId !== requestRef.current) return;
        if (__DEV__) console.warn('[ChatMedia] Load failed:', loadError);
        if (!silent) {
          // Человекочитаемый текст вместо сырого PostgREST-ответа.
          setError('Не удалось загрузить вложения. Проверьте подключение.');
          if (!append) setItems([]);
          setHasMore(false);
        }
        // Тихий сбой (pull-to-refresh) ничего не стирает из текущего списка.
      } finally {
        if (requestId === requestRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [chatId],
  );

  const loadCounts = useCallback(async () => {
    if (!chatId) return;
    try {
      setCounts(await fetchChatMediaCounts(chatId));
    } catch (countError) {
      if (__DEV__) console.warn('[ChatMedia] Counts failed:', countError);
    }
  }, [chatId]);

  useEffect(() => {
    if (!chatId) return;
    setItems([]);
    setHasMore(false);
    void loadItems(activeKind, 0, false);
  }, [chatId, activeKind, loadItems]);

  // Если экран открыли заново с другим ?tab=... (без размонтирования),
  // локальное состояние вкладки должно догнать роут-параметр.
  useEffect(() => {
    if (isMediaKind(tab) && tab !== activeKind) setActiveKind(tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  useEffect(() => {
    void loadCounts();
  }, [loadCounts]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([loadCounts(), loadItems(activeKind, 0, false, true)]);
    } finally {
      setRefreshing(false);
    }
  }, [activeKind, loadCounts, loadItems]);

  const handleLoadMore = useCallback(() => {
    if (loading || loadingMore || !hasMore) return;
    // Оффсет берём от сырых строк предыдущей страницы, а не от items.length.
    void loadItems(activeKind, nextOffsetRef.current, true);
  }, [activeKind, hasMore, loadItems, loading, loadingMore]);

  const renderItem = useCallback(({ item }: { item: ChatMediaItem }) => {
    if (item.kind === 'photo' || item.kind === 'video') {
      return <MediaTile item={item} size={tileSize} colors={colors} onPress={() => setViewer(item)} />;
    }
    if (item.kind === 'file') return <FileRow item={item} colors={colors} />;
    if (item.kind === 'voice') return <VoiceRow item={item} colors={colors} />;
    return <LinkRow item={item} colors={colors} />;
  }, [tileSize, colors]);

  const emptyState = (
    <View style={styles.center}>
      <View style={[styles.emptyIcon, { backgroundColor: colors.surfaceSecondary }]}>
        <Ionicons name={activeTab.icon as any} size={30} color={colors.primary} />
      </View>
      <Text style={[styles.emptyTitle, { color: colors.text }]}>Здесь пока пусто</Text>
      <Text style={[styles.emptyHint, { color: colors.textSecondary }]}>
        Общие {activeTab.label.toLowerCase()} появятся здесь.
      </Text>
    </View>
  );

  const errorState = (
    <View style={styles.center}>
      <View style={[styles.emptyIcon, { backgroundColor: colors.surfaceSecondary }]}>
        <Ionicons name="cloud-offline-outline" size={30} color={colors.error} />
      </View>
      <Text style={[styles.emptyTitle, { color: colors.text }]}>Не удалось загрузить</Text>
      <Text style={[styles.emptyHint, { color: colors.textSecondary }]} numberOfLines={3}>
        {error}
      </Text>
      <Pressable
        style={({ pressed }) => [
          styles.retryButton,
          { backgroundColor: colors.primary, opacity: pressed ? 0.85 : 1 },
        ]}
        onPress={() => void loadItems(activeKind, 0, false)}
        accessibilityRole="button"
      >
        <Text style={[styles.retryText, { color: colors.onPrimary }]}>Повторить</Text>
      </Pressable>
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.header,
          {
            backgroundColor: colors.surface,
            borderBottomColor: colors.border,
            paddingTop: insets.top + 8,
          },
        ]}
      >
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={12} accessibilityRole="button">
          <Ionicons name="chevron-back" size={28} color={colors.primary} />
          {/* #2AABEE не проходит AA для текста 16px — текст нейтральный, иконка брендовая. */}
          <Text style={[styles.backText, { color: colors.text }]}>Назад</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>Общие медиа</Text>
        <View style={styles.headerRightPlaceholder} />
      </View>

      <View style={[styles.body, { maxWidth: contentMaxWidth + Layout.spacing.lg * 2 }]}>
        <ScrollView
          ref={tabsRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsContent}
          style={[styles.tabs, { borderBottomColor: colors.border }]}
        >
          {CHAT_MEDIA_TABS.map((item) => {
            const active = item.key === activeKind;
            const count = counts?.[item.key] ?? 0;
            return (
              <Pressable
                key={item.key}
                onPress={() => setActiveKind(item.key)}
                onLayout={(event) => {
                  tabLayouts.current[item.key] = {
                    x: event.nativeEvent.layout.x,
                    width: event.nativeEvent.layout.width,
                  };
                  if (active) scrollTabIntoView(item.key, false);  // Первый mount: эффект может сработать раньше измерения.
                }}
                style={({ pressed }) => [
                  styles.tab,
                  {
                    backgroundColor: active ? colors.primary : colors.surface,
                    borderColor: active ? colors.primary : colors.border,
                    opacity: pressed ? 0.86 : 1,
                  },
                ]}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Ionicons
                  name={item.icon as any}
                  size={16}
                  color={active ? colors.onPrimary : colors.textSecondary}
                />
                <Text
                  style={[
                    styles.tabLabel,
                    { color: active ? colors.onPrimary : colors.textSecondary },
                  ]}
                >
                  {item.label}
                </Text>
                {count > 0 ? (
                  <Text
                    style={[
                      styles.tabCount,
                      { color: active ? colors.onPrimary : colors.textTertiary },
                    ]}
                  >
                    {count}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>

        {loading && items.length === 0 ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        ) : error && items.length === 0 ? (
          errorState
        ) : (
          <FlatList
            key={`${activeKind}-${columns}`}
            data={items}
            keyExtractor={(item) => item.id}
            renderItem={renderItem}
            numColumns={isGrid ? columns : 1}
            columnWrapperStyle={isGrid ? styles.gridRow : undefined}
            contentContainerStyle={[
              isGrid ? styles.gridContent : styles.listContent,
              // Нижний safe-area: последняя строка не должна прилипать к home-indicator.
              { paddingBottom: insets.bottom + Layout.spacing.md },
              items.length === 0 && styles.emptyContent,
            ]}
            showsVerticalScrollIndicator={false}
            onEndReached={handleLoadMore}
            onEndReachedThreshold={0.4}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={handleRefresh}
                tintColor={colors.primary}
              />
            }
            ListEmptyComponent={emptyState}
            ListFooterComponent={
              loadingMore ? (
                <View style={styles.footerLoading}>
                  <ActivityIndicator color={colors.primary} />
                </View>
              ) : null
            }
          />
        )}
      </View>

      <Modal
        visible={viewer !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setViewer(null)}
      >
        <View style={styles.viewerBackdrop}>
          <Pressable
            style={[styles.viewerClose, { top: insets.top + 8 }]}
            onPress={() => setViewer(null)}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Закрыть просмотр"
          >
            <Ionicons name="close" size={28} color="#FFFFFF" />
          </Pressable>

          {viewer?.kind === 'video' ? (
            <VideoViewer uri={viewer.url} />
          ) : viewer ? (
            <Image source={{ uri: viewer.url }} style={styles.viewerImage} contentFit="contain" />
          ) : null}

          <View style={[styles.viewerFooter, { paddingBottom: insets.bottom + 16 }]}>
            <Text style={styles.viewerDate}>
              {viewer ? formatMessageDate(viewer.createdAt) : ''}
            </Text>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Layout.spacing.lg,
    paddingBottom: Layout.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 70,
  },
  backText: { fontSize: 16 },
  title: {
    fontSize: 18,
    fontWeight: '600',
    textAlign: 'center',
  },
  headerRightPlaceholder: { minWidth: 70 },
  body: {
    flex: 1,
    width: '100%',
    alignSelf: 'center',
  },
  tabs: {
    flexGrow: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabsContent: {
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.sm,
    gap: Layout.spacing.sm,
  },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    minHeight: 36,
    borderRadius: Layout.radius.full,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tabLabel: {
    fontSize: 14,
    fontWeight: '500',
  },
  tabCount: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Layout.spacing.xl,
  },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Layout.spacing.md,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '600',
    marginBottom: 4,
    textAlign: 'center',
  },
  emptyHint: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 280,
  },
  retryButton: {
    marginTop: Layout.spacing.lg,
    paddingHorizontal: Layout.spacing.xl,
    minHeight: 44,
    borderRadius: Layout.radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: {
    fontSize: 15,
    fontWeight: '600',
  },
  gridContent: {
    padding: Layout.spacing.md,
    gap: GRID_GAP,
  },
  gridRow: {
    gap: GRID_GAP,
  },
  listContent: {
    padding: Layout.spacing.md,
    gap: Layout.spacing.sm,
  },
  emptyContent: {
    flexGrow: 1,
  },
  tile: {
    borderRadius: 6,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  tileImage: {
    width: '100%',
    height: '100%',
  },
  videoTile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#10151D',
  },
  videoOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.18)',
  },
  durationBadge: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(0,0,0,0.62)',
  },
  durationText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.md,
    padding: Layout.spacing.md,
    borderRadius: Layout.radius.card,
  },
  rowIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  rowTitle: {
    fontSize: 15,
    fontWeight: '500',
  },
  rowSubtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
  rowMeta: {
    fontSize: 13,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 3,
    borderRadius: 2,
    overflow: 'hidden',
    marginTop: 4,
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
  },
  footerLoading: {
    paddingVertical: Layout.spacing.lg,
    alignItems: 'center',
  },
  viewerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.96)',
  },
  viewerClose: {
    position: 'absolute',
    right: 16,
    zIndex: 2,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  viewerImage: {
    flex: 1,
    width: '100%',
  },
  viewerVideo: {
    flex: 1,
    width: '100%',
  },
  viewerFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: Layout.spacing.md,
    alignItems: 'center',
  },
  viewerDate: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 13,
  },
});
