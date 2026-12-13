// ============================================================
// StoryViewer — full-screen viewer for 24-hour stories
// ============================================================
//
// Renders one author's active stories with progress bars, tap left/right
// navigation, automatic "viewed" marking through the view_story RPC, and
// owner-only actions (view count + delete).
// ============================================================

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from './Avatar';
import { supabase } from '@/lib/supabase';
import { platformAlert } from '@/lib/platformAlert';

const STORY_DURATION_MS = 5000;

export interface StoryItem {
  id: string;
  user_id: string;
  content: string;
  background_color: string;
  image_url: string | null;
  created_at: string;
  expires_at: string;
  author_name: string;
  author_username: string | null;
  author_avatar: string | null;
  viewed: boolean;
  view_count: number;
}

interface StoryViewerProps {
  visible: boolean;
  stories: StoryItem[];
  initialIndex?: number;
  currentUserId: string;
  onClose: () => void;
  onViewed?: (storyId: string) => void;
  onDeleted?: (storyId: string) => void;
}

export function formatStoryTime(iso: string, now: number = Date.now()): string {
  const created = new Date(iso).getTime();
  if (!Number.isFinite(created)) return '';
  const diffMinutes = Math.max(0, Math.floor((now - created) / 60_000));
  if (diffMinutes < 1) return 'только что';
  if (diffMinutes < 60) return `${diffMinutes} мин назад`;
  const hours = Math.floor(diffMinutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  return `${Math.floor(hours / 24)} дн назад`;
}

function relativeLuminance(hex: string): number | null {
  const value = hex.trim().replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(value)) return null;
  const channel = (start: number) => {
    const c = parseInt(value.slice(start, start + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

/** Pick the readable text color for a story background (WCAG contrast). */
export function getStoryTextColor(background: string): string {
  const luminance = relativeLuminance(background);
  if (luminance === null) return '#FFFFFF';
  const whiteContrast = 1.05 / (luminance + 0.05);
  const darkContrast = (luminance + 0.05) / 0.0607;
  return whiteContrast >= darkContrast ? '#FFFFFF' : '#1A1A2E';
}

function clampIndex(value: number, length: number): number {
  if (length <= 0) return 0;
  return Math.min(Math.max(0, value), length - 1);
}

export function StoryViewer({
  visible,
  stories,
  initialIndex = 0,
  currentUserId,
  onClose,
  onViewed,
  onDeleted,
}: StoryViewerProps) {
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(() => clampIndex(initialIndex, stories.length));
  const [restartToken, setRestartToken] = useState(0);
  const [imageFailed, setImageFailed] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onViewedRef = useRef(onViewed);
  onViewedRef.current = onViewed;
  const onDeletedRef = useRef(onDeleted);
  onDeletedRef.current = onDeleted;

  const safeIndex = clampIndex(index, stories.length);
  const currentStory = stories[safeIndex];
  const isOwnStory = Boolean(currentStory && currentStory.user_id === currentUserId);

  // Opening the viewer starts from the requested story (usually the first
  // unseen one in the group).
  useEffect(() => {
    if (!visible) return;
    setIndex(clampIndex(initialIndex, stories.length));
    setRestartToken(0);
    // stories.length intentionally omitted: deletions are handled by the
    // clamp effect below, not by jumping back to the first story.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, initialIndex]);

  // Keep the index valid while the authored group shrinks after a delete.
  useEffect(() => {
    setIndex((current) => clampIndex(current, stories.length));
  }, [stories.length]);

  useEffect(() => {
    setImageFailed(false);
  }, [currentStory?.id]);

  // Progress bar + auto-advance.
  useEffect(() => {
    if (!visible || !currentStory) return;

    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: STORY_DURATION_MS,
      easing: Easing.linear,
      useNativeDriver: false,
    });

    animation.start(({ finished }) => {
      if (!finished) return;
      if (safeIndex < stories.length - 1) {
        setIndex(safeIndex + 1);
      } else {
        onCloseRef.current();
      }
    });

    return () => {
      animation.stop();
    };
  }, [visible, safeIndex, currentStory?.id, restartToken, stories.length, progress]);

  // Mark the story as viewed once per story; the RPC is idempotent, but the
  // local `viewed` flag avoids a network round-trip on every re-entry.
  useEffect(() => {
    if (!visible || !currentStory) return;
    if (currentStory.user_id === currentUserId || currentStory.viewed) return;

    let cancelled = false;
    const storyId = currentStory.id;
    void supabase
      .rpc('view_story', { p_story_id: storyId })
      .then(({ error }) => {
        if (cancelled || error) return;
        onViewedRef.current?.(storyId);
      });

    return () => {
      cancelled = true;
    };
  }, [
    visible,
    currentStory?.id,
    currentStory?.viewed,
    currentStory?.user_id,
    currentUserId,
  ]);

  const goPrevious = useCallback(() => {
    setIndex((current) => clampIndex(current - 1, stories.length));
    setRestartToken((token) => token + 1);
  }, [stories.length]);

  const goNext = useCallback(() => {
    if (safeIndex < stories.length - 1) {
      setIndex(safeIndex + 1);
    } else {
      onCloseRef.current();
    }
  }, [safeIndex, stories.length]);

  const handleDelete = useCallback(() => {
    if (!currentStory || currentStory.user_id !== currentUserId) return;
    platformAlert('Удалить статус?', 'Он сразу исчезнет для всех.', [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Удалить',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            const { error } = await supabase
              .from('stories')
              .delete()
              .eq('id', currentStory.id)
              .eq('user_id', currentUserId);
            if (error) {
              platformAlert('Не удалось удалить', error.message);
              return;
            }
            onDeletedRef.current?.(currentStory.id);
          })();
        },
      },
    ]);
  }, [currentStory, currentUserId]);

  if (!visible || !currentStory) return null;

  const backgroundColor = currentStory.background_color || '#10141C';
  const textColor = getStoryTextColor(backgroundColor);
  const showImage = Boolean(currentStory.image_url) && !imageFailed;
  const storyTimeText = formatStoryTime(currentStory.created_at);
  const storyPositionLabel = `Статус ${safeIndex + 1} из ${stories.length}`;
  const storyContentLabel = currentStory.content.trim()
    || (showImage ? 'Фото статуса' : 'Статус без текста');
  const authorLabel = `${currentStory.author_name}. ${storyTimeText}${isOwnStory ? '. Ваш статус' : ''}`;
  // Chrome (progress, author, buttons) adapts to light text-only backgrounds
  // instead of always assuming a dark media layer.
  const chromeTextColor = showImage ? '#FFFFFF' : textColor;
  const chromeTrackColor = showImage
    ? 'rgba(255,255,255,0.35)'
    : 'rgba(0,0,0,0.18)';
  const chromeButtonBackground = showImage
    ? 'rgba(0,0,0,0.3)'
    : 'rgba(255,255,255,0.4)';

  return (
    <Modal
      visible={visible}
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View
        style={[styles.container, { backgroundColor }]}
        accessibilityViewIsModal
        onAccessibilityEscape={onClose}
      >
        {showImage ? (
          <>
            <Image
              source={{ uri: currentStory.image_url as string }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              cachePolicy="memory-disk"
              onError={() => setImageFailed(true)}
              accessible={false}
            />
            <View style={[StyleSheet.absoluteFill, styles.imageScrim]} />
          </>
        ) : null}

        {showImage ? (
          <View
            style={[styles.captionWrap, { paddingBottom: insets.bottom + 28 }]}
            accessible
            accessibilityRole="text"
            accessibilityLabel={storyContentLabel}
          >
            <Text style={styles.captionText}>{currentStory.content}</Text>
          </View>
        ) : (
          <View
            style={styles.textBody}
            accessible
            accessibilityRole="text"
            accessibilityLabel={storyContentLabel}
          >
            <Text style={[styles.storyText, { color: textColor }]}>
              {currentStory.content}
            </Text>
          </View>
        )}

        <View style={styles.tapLayer}>
          <Pressable
            style={styles.tapLeft}
            onPress={goPrevious}
            accessibilityRole="button"
            accessibilityLabel="Предыдущий статус"
            accessibilityHint="Показывает предыдущий статус"
          />
          <Pressable
            style={styles.tapRight}
            onPress={goNext}
            accessibilityRole="button"
            accessibilityLabel={safeIndex < stories.length - 1 ? 'Следующий статус' : 'Закрыть статусы'}
            accessibilityHint={safeIndex < stories.length - 1
              ? 'Показывает следующий статус'
              : 'Закрывает просмотр статусов'}
          />
        </View>

        <View
          style={[
            styles.topOverlay,
            {
              paddingTop: insets.top + 6,
              backgroundColor: showImage ? 'rgba(0,0,0,0.22)' : 'transparent',
            },
          ]}
        >
          <View
            style={styles.progressRow}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={storyPositionLabel}
            accessibilityValue={{
              min: 1,
              max: Math.max(stories.length, 1),
              now: safeIndex + 1,
              text: storyPositionLabel,
            }}
            accessibilityLiveRegion="polite"
          >
            {stories.map((story, storyIndex) => (
              <View
                key={story.id}
                style={[styles.progressTrack, { backgroundColor: chromeTrackColor }]}
              >
                {storyIndex < safeIndex ? (
                  <View
                    style={[
                      styles.progressFill,
                      styles.progressFillComplete,
                      { backgroundColor: chromeTextColor },
                    ]}
                  />
                ) : storyIndex === safeIndex ? (
                  <Animated.View
                    style={[
                      styles.progressFill,
                      {
                        backgroundColor: chromeTextColor,
                        width: progress.interpolate({
                          inputRange: [0, 1],
                          outputRange: ['0%', '100%'],
                        }),
                      },
                    ]}
                  />
                ) : null}
              </View>
            ))}
          </View>

          <View style={styles.header}>
            <View style={styles.authorRow} accessible accessibilityRole="text" accessibilityLabel={authorLabel}>
              <Avatar
                uri={currentStory.author_avatar || undefined}
                name={currentStory.author_name}
                size="sm"
              />
              <View style={styles.authorText}>
                <Text
                  style={[styles.authorName, { color: chromeTextColor }]}
                  numberOfLines={1}
                >
                  {currentStory.author_name}
                </Text>
                <Text style={[styles.storyTime, { color: chromeTextColor }]}>
                  {storyTimeText}
                  {isOwnStory ? ' · ваш статус' : ''}
                </Text>
              </View>
            </View>

            <View style={styles.headerActions}>
              {isOwnStory ? (
                <View
                  style={[
                    styles.viewCount,
                    { backgroundColor: chromeButtonBackground },
                  ]}
                  accessible
                  accessibilityRole="text"
                  accessibilityLabel={`Просмотров: ${currentStory.view_count}`}
                >
                  <Ionicons name="eye-outline" size={16} color={chromeTextColor} />
                  <Text style={[styles.viewCountText, { color: chromeTextColor }]}>
                    {currentStory.view_count}
                  </Text>
                </View>
              ) : null}
              {isOwnStory ? (
                <Pressable
                  onPress={handleDelete}
                  hitSlop={10}
                  style={[styles.headerButton, { backgroundColor: chromeButtonBackground }]}
                  accessibilityRole="button"
                  accessibilityLabel="Удалить статус"
                  accessibilityHint="Удаляет статус для всех"
                >
                  <Ionicons name="trash-outline" size={20} color={chromeTextColor} />
                </Pressable>
              ) : null}
              <Pressable
                onPress={onClose}
                hitSlop={10}
                style={[styles.headerButton, { backgroundColor: chromeButtonBackground }]}
                accessibilityRole="button"
                accessibilityLabel="Закрыть статусы"
                accessibilityHint="Закрывает просмотр статусов"
              >
                <Ionicons name="close" size={24} color={chromeTextColor} />
              </Pressable>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  imageScrim: {
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  textBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  storyText: {
    fontSize: 26,
    lineHeight: 34,
    fontWeight: '600',
    textAlign: 'center',
  },
  captionWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 24,
    paddingTop: 48,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  captionText: {
    color: '#FFFFFF',
    fontSize: 18,
    lineHeight: 25,
    fontWeight: '500',
  },
  tapLayer: {
    ...StyleSheet.absoluteFill,
    flexDirection: 'row',
    zIndex: 10,
  },
  tapLeft: {
    flex: 1,
  },
  tapRight: {
    flex: 2,
  },
  topOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 12,
    paddingBottom: 8,
    zIndex: 20,
  },
  progressRow: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 4,
  },
  progressTrack: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
  },
  progressFillComplete: {
    width: '100%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    gap: 8,
  },
  authorRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  authorText: {
    flex: 1,
    minWidth: 0,
  },
  authorName: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  storyTime: {
    fontSize: 12,
    marginTop: 1,
    opacity: 0.8,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  headerButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  viewCount: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  viewCountText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
});
