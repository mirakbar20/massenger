// ============================================================
// ChatExtrasPanel — emoji picker + personal sticker library
// ============================================================
// Lives above the ChatInput row. Emoji selection keeps the panel open (like
// compact UI) so several emojis can be added without reopening it.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { EMOJI_CATEGORIES, type EmojiCategoryId } from '@/constants/EmojiData';
import { useStickerStore, type StickerItem } from '@/store/useStickerStore';
import { platformAlert } from '@/lib/platformAlert';

export type ExtrasTab = 'emoji' | 'stickers';

interface ChatExtrasPanelProps {
  tab: ExtrasTab;
  onChangeTab: (tab: ExtrasTab) => void;
  onEmoji: (emoji: string) => void;
  onSticker: (uri: string) => void;
  onCreateSticker: () => void;
}

const RECENT_EMOJI_KEY = 'chat_emoji_recent_v1';
const MAX_RECENT = 24;

type PanelCategory = {
  id: EmojiCategoryId | 'recent';
  label: string;
  icon: string;
  emojis: string[];
};

export function ChatExtrasPanel({
  tab,
  onChangeTab,
  onEmoji,
  onSticker,
  onCreateSticker,
}: ChatExtrasPanelProps) {
  const { colors } = useAppTheme();
  const { height: windowHeight } = useWindowDimensions();
  const stickers = useStickerStore((state) => state.stickers);
  const removeSticker = useStickerStore((state) => state.removeSticker);

  const [recent, setRecent] = useState<string[]>([]);
  const [category, setCategory] = useState<EmojiCategoryId | 'recent'>('smileys');
  const scrollRef = useRef<ScrollView>(null);

  // Small screens get a shorter sheet so the message list is not squeezed.
  const panelHeight = Math.min(300, Math.max(212, Math.round(windowHeight * 0.32)));

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(RECENT_EMOJI_KEY)
      .then((raw) => {
        if (!mounted || !raw) return;
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return;
        const clean = parsed
          .filter((value): value is string => typeof value === 'string')
          .slice(0, MAX_RECENT);
        setRecent(clean);
        if (clean.length > 0) setCategory('recent');
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

  const categories = useMemo<PanelCategory[]>(() => {
    if (recent.length === 0) return EMOJI_CATEGORIES;
    return [
      { id: 'recent', label: 'Недавние', icon: '🕘', emojis: recent },
      ...EMOJI_CATEGORIES,
    ];
  }, [recent]);

  const activeCategory =
    categories.find((item) => item.id === category) ?? categories[0];

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [category]);

  const rememberEmoji = (emoji: string) => {
    setRecent((previous) => {
      const next = [emoji, ...previous.filter((item) => item !== emoji)].slice(0, MAX_RECENT);
      void AsyncStorage.setItem(RECENT_EMOJI_KEY, JSON.stringify(next)).catch(() => undefined);
      return next;
    });
  };

  const handleEmojiPress = (emoji: string) => {
    rememberEmoji(emoji);
    onEmoji(emoji);
  };

  const confirmRemoveSticker = (sticker: StickerItem) => {
    platformAlert(
      'Удалить стикер?',
      'В уже отправленных сообщениях он останется.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: () => removeSticker(sticker.id),
        },
      ],
    );
  };

  return (
    <View
      style={[
        styles.panel,
        {
          height: panelHeight,
          backgroundColor: colors.surface,
        },
      ]}
    >
      <View style={[styles.tabs, { borderBottomColor: colors.border }]}>
        <Pressable
          style={[
            styles.tab,
            tab === 'emoji' && { borderBottomColor: colors.primary },
          ]}
          onPress={() => onChangeTab('emoji')}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'emoji' }}
          accessibilityLabel="Эмодзи"
        >
          <Ionicons
            name="happy-outline"
            size={16}
            color={tab === 'emoji' ? colors.primary : colors.textSecondary}
          />
          <Text
            style={[
              styles.tabText,
              { color: tab === 'emoji' ? colors.primary : colors.textSecondary },
            ]}
          >
            Эмодзи
          </Text>
        </Pressable>

        <Pressable
          style={[
            styles.tab,
            tab === 'stickers' && { borderBottomColor: colors.primary },
          ]}
          onPress={() => onChangeTab('stickers')}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'stickers' }}
          accessibilityLabel="Стикеры"
        >
          <Ionicons
            name="albums-outline"
            size={16}
            color={tab === 'stickers' ? colors.primary : colors.textSecondary}
          />
          <Text
            style={[
              styles.tabText,
              { color: tab === 'stickers' ? colors.primary : colors.textSecondary },
            ]}
          >
            Стикеры
          </Text>
          {stickers.length > 0 && (
            <Text
              style={[
                styles.tabCount,
                { color: tab === 'stickers' ? colors.primary : colors.textTertiary },
              ]}
            >
              {stickers.length}
            </Text>
          )}
        </Pressable>

        <View style={styles.tabSpacer} />

        {tab === 'stickers' && (
          <Pressable
            onPress={onCreateSticker}
            hitSlop={8}
            style={styles.createButton}
            accessibilityRole="button"
            accessibilityLabel="Создать стикер"
          >
            <Ionicons name="add" size={22} color={colors.primary} />
          </Pressable>
        )}
      </View>

      {tab === 'emoji' ? (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={[styles.categoryBar, { borderBottomColor: colors.border }]}
            contentContainerStyle={styles.categoryRow}
          >
            {categories.map((item) => {
              const selected = item.id === activeCategory.id;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => setCategory(item.id)}
                  style={[
                    styles.categoryButton,
                    selected && { backgroundColor: colors.primary + '22' },
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={item.label}
                >
                  <Text style={styles.categoryIcon}>{item.icon}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <ScrollView
            ref={scrollRef}
            style={styles.flex}
            contentContainerStyle={styles.emojiGrid}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
          >
            {activeCategory.emojis.map((emoji, index) => (
              <Pressable
                key={`${activeCategory.id}-${emoji}-${index}`}
                onPress={() => handleEmojiPress(emoji)}
                style={({ pressed }) => [
                  styles.emojiCell,
                  pressed && { backgroundColor: colors.surfaceSecondary },
                ]}
                accessibilityRole="button"
                accessibilityLabel={`Эмодзи ${emoji}`}
              >
                <Text style={styles.emojiText}>{emoji}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </>
      ) : (
        <>
          {stickers.length > 0 && (
            <Text style={[styles.stickerHint, { color: colors.textTertiary }]}>
              Нажмите — отправить · удерживайте — удалить
            </Text>
          )}
          <ScrollView
            style={styles.flex}
            contentContainerStyle={[
              styles.stickerGrid,
              stickers.length === 0 && styles.stickerGridEmpty,
            ]}
            showsVerticalScrollIndicator={false}
          >
            {stickers.length === 0 ? (
              <View style={styles.emptyState}>
                <View style={[styles.emptyIcon, { backgroundColor: colors.surfaceSecondary }]}>
                  <Ionicons name="happy-outline" size={28} color={colors.primary} />
                </View>
                <Text style={[styles.emptyTitle, { color: colors.text }]}>
                  Свои стикеры
                </Text>
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                  Создайте стикер из фото или добавьте полученный стикер из чата.
                </Text>
                <Pressable
                  onPress={onCreateSticker}
                  style={[styles.emptyButton, { backgroundColor: colors.primary }]}
                  accessibilityRole="button"
                  accessibilityLabel="Создать стикер"
                >
                  <Ionicons name="add" size={16} color="#FFFFFF" />
                  <Text style={styles.emptyButtonText}>Создать стикер</Text>
                </Pressable>
              </View>
            ) : (
              stickers.map((sticker) => (
                <Pressable
                  key={sticker.id}
                  onPress={() => onSticker(sticker.uri)}
                  onLongPress={() => confirmRemoveSticker(sticker)}
                  delayLongPress={350}
                  style={({ pressed }) => [
                    styles.stickerCell,
                    pressed && { opacity: 0.7 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Отправить стикер"
                  accessibilityHint="Удерживайте, чтобы удалить из библиотеки"
                >
                  <Image
                    source={{ uri: sticker.uri }}
                    style={styles.stickerImage}
                    contentFit="contain"
                    cachePolicy="memory-disk"
                    transition={0}
                  />
                </Pressable>
              ))
            )}
          </ScrollView>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    borderRadius: Layout.radius.xl,
    marginBottom: Layout.spacing.sm,
    overflow: 'hidden',
  },
  flex: {
    flex: 1,
  },
  tabs: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Layout.spacing.xs,
  },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: 10,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabText: {
    fontSize: 13,
    fontWeight: Layout.fontWeight.semibold,
  },
  tabCount: {
    fontSize: 11,
    fontWeight: Layout.fontWeight.semibold,
  },
  tabSpacer: {
    flex: 1,
  },
  createButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Layout.spacing.xs,
  },
  categoryBar: {
    flexGrow: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  categoryRow: {
    paddingHorizontal: Layout.spacing.xs,
    paddingVertical: 4,
    gap: 2,
  },
  categoryButton: {
    width: 38,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Layout.radius.sm,
  },
  categoryIcon: {
    fontSize: 20,
  },
  emojiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: Layout.spacing.xs,
    paddingVertical: 6,
  },
  emojiCell: {
    width: '12.5%',
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Layout.radius.md,
  },
  emojiText: {
    fontSize: 25,
  },
  stickerHint: {
    fontSize: 11,
    textAlign: 'center',
    paddingTop: 6,
  },
  stickerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: Layout.spacing.xs,
  },
  stickerGridEmpty: {
    flexGrow: 1,
  },
  stickerCell: {
    width: '25%',
    aspectRatio: 1,
    padding: 5,
  },
  stickerImage: {
    width: '100%',
    height: '100%',
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Layout.spacing.lg,
    paddingVertical: Layout.spacing.sm,
  },
  emptyIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: Layout.fontWeight.bold,
  },
  emptyText: {
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
    marginTop: 4,
    maxWidth: 280,
  },
  emptyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 12,
    paddingHorizontal: 14,
    height: 34,
    borderRadius: Layout.radius.chip,
  },
  emptyButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: Layout.fontWeight.semibold,
  },
});
