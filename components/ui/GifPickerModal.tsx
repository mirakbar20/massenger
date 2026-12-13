// ============================================================
// GifPickerModal — Modal for selecting GIFs (web-compatible)
// ============================================================

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  TextInput,
  FlatList,
  ActivityIndicator,
  Modal,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Image } from 'expo-image';
import { useGifPicker, type GifResult } from '@/hooks/useGifPicker';
import { openExternal } from '@/lib/openExternal';

const GIF_COLUMNS = 3;
const GIF_SPACING = 4;

interface GifPickerModalProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (gifUrl: string) => void;
}

export function GifPickerModal({ visible, onClose, onSelect }: GifPickerModalProps) {
  const { colors } = useAppTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const gifSize = Math.floor((width - GIF_SPACING * (GIF_COLUMNS + 1)) / GIF_COLUMNS);

  const {
    results,
    trending,
    isLoading,
    error,
    hasMore,
    search,
    getTrending,
    reset,
  } = useGifPicker();

  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'trending' | 'search'>('trending');

  // Load trending on mount
  useEffect(() => {
    if (visible && trending.length === 0) {
      getTrending();
    }
  }, [visible]);

  // Handle search
  const handleSearch = useCallback(
    (query: string) => {
      setSearchQuery(query);
      if (query.trim()) {
        setActiveTab('search');
        search(query);
      } else {
        setActiveTab('trending');
      }
    },
    [search]
  );

  // Handle GIF selection
  const handleSelect = (gif: GifResult) => {
    onSelect(gif.url);
    onClose();
    reset();
    setSearchQuery('');
  };

  // Handle load more
  const handleLoadMore = () => {
    if (isLoading || !hasMore) return;

    if (activeTab === 'search' && searchQuery) {
      search(searchQuery, true);
    } else {
      getTrending(true);
    }
  };

  // Render GIF item
  const renderGifItem = ({ item }: { item: GifResult }) => (
    <Pressable
      style={[styles.gifItem, { width: gifSize, height: gifSize }]}
      onPress={() => handleSelect(item)}
    >
      <Image
        source={{ uri: item.previewUrl || item.url }}
        style={styles.gifImage}
        contentFit="cover"
        cachePolicy="memory-disk"
        recyclingKey={item.id}
        transition={0}
      />
    </Pressable>
  );

  // Render footer
  const renderFooter = () => {
    if (!isLoading) return null;
    return (
      <View style={styles.footer}>
        <ActivityIndicator size="small" color={colors.primary} />
      </View>
    );
  };

  // Render empty state
  const renderEmpty = () => {
    if (isLoading) return null;
    return (
      <View style={styles.emptyContainer}>
        <Ionicons name="image-outline" size={48} color={colors.textTertiary} />
        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
          {error || 'Поиск GIF...'}
        </Text>
      </View>
    );
  };

  const displayData = activeTab === 'search' ? results : trending;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={[styles.container, { backgroundColor: colors.surface, maxHeight: height * 0.75, paddingBottom: insets.bottom + 12 }]}>
          {/* Header */}
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <Text style={[styles.title, { color: colors.text }]}>GIF</Text>
            <Pressable onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={24} color={colors.icon} />
            </Pressable>
          </View>

          {/* Search Bar */}
          <View style={[styles.searchContainer, { backgroundColor: colors.surfaceSecondary, borderColor: colors.border }]}>
            <Ionicons name="search" size={20} color={colors.textTertiary} />
            <TextInput
              style={[styles.searchInput, { color: colors.text }]}
              placeholder="Поиск GIF..."
              placeholderTextColor={colors.textTertiary}
              value={searchQuery}
              onChangeText={handleSearch}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {searchQuery.length > 0 && (
              <Pressable onPress={() => handleSearch('')} hitSlop={8}>
                <Ionicons name="close-circle" size={20} color={colors.textTertiary} />
              </Pressable>
            )}
          </View>

          {/* Tabs */}
          <View style={[styles.tabs, { borderBottomColor: colors.border }]}>
            <Pressable
              style={[styles.tab, activeTab === 'trending' && { borderBottomColor: colors.primary }]}
              onPress={() => {
                setActiveTab('trending');
                if (trending.length === 0) getTrending();
              }}
            >
              <Text
                style={[
                  styles.tabText,
                  { color: activeTab === 'trending' ? colors.primary : colors.textSecondary },
                ]}
              >
                Популярные
              </Text>
            </Pressable>
            <Pressable
              style={[styles.tab, activeTab === 'search' && { borderBottomColor: colors.primary }]}
              onPress={() => {
                if (searchQuery) setActiveTab('search');
              }}
            >
              <Text
                style={[
                  styles.tabText,
                  { color: activeTab === 'search' ? colors.primary : colors.textSecondary },
                ]}
              >
                Результаты
              </Text>
            </Pressable>
          </View>

          {/* GIF Grid */}
          <FlatList
            data={displayData}
            renderItem={renderGifItem}
            keyExtractor={(item) => item.id}
            numColumns={GIF_COLUMNS}
            contentContainerStyle={styles.grid}
            showsVerticalScrollIndicator={false}
            onEndReached={handleLoadMore}
            onEndReachedThreshold={0.5}
            ListFooterComponent={renderFooter}
            ListEmptyComponent={renderEmpty}
          />

          {/* GIPHY attribution — required by the GIPHY API guidelines */}
          <View style={[styles.attribution, { borderTopColor: colors.border }]}>
            <Pressable
              onPress={() => void openExternal('https://giphy.com', { silent: true })}
              hitSlop={8}
              accessibilityRole="link"
              accessibilityLabel="Powered by GIPHY, opens giphy.com"
            >
              <Text style={[styles.attributionText, { color: colors.textTertiary }]}>
                Powered by GIPHY
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  container: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: Layout.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: {
    fontSize: Layout.fontSize.xl,
    fontWeight: 'bold',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    margin: Layout.spacing.md,
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.sm,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    gap: Layout.spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: Layout.fontSize.md,
  },
  tabs: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tab: {
    flex: 1,
    paddingVertical: Layout.spacing.sm,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabText: {
    fontSize: Layout.fontSize.sm,
    fontWeight: '600',
  },
  grid: {
    padding: GIF_SPACING,
  },
  gifItem: {
    margin: GIF_SPACING / 2,
    borderRadius: Layout.radius.sm,
    overflow: 'hidden',
  },
  gifImage: {
    width: '100%',
    height: '100%',
  },
  footer: {
    padding: Layout.spacing.lg,
    alignItems: 'center',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
  },
  emptyText: {
    fontSize: Layout.fontSize.md,
    marginTop: Layout.spacing.md,
  },
  attribution: {
    alignItems: 'center',
    paddingVertical: Layout.spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  attributionText: {
    fontSize: Layout.fontSize.xs,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
});
