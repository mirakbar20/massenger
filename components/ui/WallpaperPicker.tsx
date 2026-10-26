// ============================================================
// WallpaperPicker — Telegram-style chat wallpaper selector
// ============================================================

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  ScrollView,
  ActivityIndicator,
  Dimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { supabase } from '@/lib/supabase';
import { Layout } from '@/constants/Layout';

interface Wallpaper {
  id: string;
  name: string;
  url: string;
  category: string;
  is_premium: boolean;
}

interface WallpaperPickerProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (url: string | null) => void;
  currentWallpaper?: string | null;
}

const CATEGORIES = [
  { key: 'all', label: 'Все' },
  { key: 'default', label: 'Стандарт' },
  { key: 'nature', label: 'Природа' },
  { key: 'abstract', label: 'Абстракция' },
  { key: 'minimal', label: 'Минимализм' },
  { key: 'dark', label: 'Тёмные' },
];

import { useWindowDimensions } from 'react-native';

const GRID_COLUMNS = 2;
const GRID_SPACING = 8;

export function WallpaperPicker({
  visible,
  onClose,
  onSelect,
  currentWallpaper,
}: WallpaperPickerProps) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const gridItemWidth = Math.floor((width - 32 - GRID_SPACING * (GRID_COLUMNS - 1)) / GRID_COLUMNS);
  const [wallpapers, setWallpapers] = useState<Wallpaper[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedUrl, setSelectedUrl] = useState<string | null>(currentWallpaper || null);

  useEffect(() => {
    if (visible) {
      fetchWallpapers();
    }
  }, [visible]);

  const fetchWallpapers = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('wallpapers')
        .select('*')
        .order('category')
        .order('name');

      if (error) throw error;
      setWallpapers(data || []);
    } catch (err) {
      if (__DEV__) console.error('Failed to fetch wallpapers:', err);
      // Use fallback wallpapers
      setWallpapers([
        { id: '1', name: 'Синий градиент', url: 'https://images.unsplash.com/photo-1557683316-973673baf926?w=800', category: 'default', is_premium: false },
        { id: '2', name: 'Розовый закат', url: 'https://images.unsplash.com/photo-1494500764479-0c8f2919a3d8?w=800', category: 'nature', is_premium: false },
        { id: '3', name: 'Космос', url: 'https://images.unsplash.com/photo-1462331940025-496dfbfc7564?w=800', category: 'abstract', is_premium: false },
        { id: '4', name: 'Горы', url: 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=800', category: 'nature', is_premium: false },
        { id: '5', name: 'Минимализм', url: 'https://images.unsplash.com/photo-1553356084-58ef4a67b2a7?w=800', category: 'minimal', is_premium: false },
        { id: '6', name: 'Тёмный', url: 'https://images.unsplash.com/photo-1557682250-33bd709cbe85?w=800', category: 'dark', is_premium: false },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const filteredWallpapers = selectedCategory === 'all'
    ? wallpapers
    : wallpapers.filter(w => w.category === selectedCategory);

  const handleSelect = (url: string | null) => {
    setSelectedUrl(url);
  };

  const handleConfirm = () => {
    onSelect(selectedUrl);
    onClose();
  };

  const handleRemove = () => {
    setSelectedUrl(null);
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        {/* Header */}
        <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border, paddingTop: insets.top + 8 }]}>
          <Pressable onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={28} color={colors.text} />
          </Pressable>
          <Text style={[styles.title, { color: colors.text }]}>Обои чата</Text>
          <Pressable onPress={handleConfirm} style={styles.doneBtn}>
            <Text style={[styles.doneBtnText, { color: colors.primary }]}>Готово</Text>
          </Pressable>
        </View>

        {/* Category Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={[styles.categoryContainer, { backgroundColor: colors.surface }]}
          contentContainerStyle={styles.categoryContent}
        >
          {CATEGORIES.map((cat) => (
            <Pressable
              key={cat.key}
              style={[
                styles.categoryTab,
                {
                  backgroundColor: selectedCategory === cat.key ? colors.primary : colors.surfaceSecondary,
                },
              ]}
              onPress={() => setSelectedCategory(cat.key)}
            >
              <Text
                style={[
                  styles.categoryText,
                  { color: selectedCategory === cat.key ? '#FFF' : colors.text },
                ]}
              >
                {cat.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        {/* Wallpaper Grid */}
        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.gridContent}>
            {/* No wallpaper option */}
            <Pressable
              style={[
                styles.wallpaperItem,
                styles.noWallpaperItem,
                {
                  width: gridItemWidth,
                  height: gridItemWidth * 1.2,
                  backgroundColor: colors.surfaceSecondary,
                  borderColor: selectedUrl === null ? colors.primary : 'transparent',
                  borderWidth: selectedUrl === null ? 3 : 0,
                },
              ]}
              onPress={() => handleRemove()}
            >
              <Ionicons name="ban-outline" size={32} color={colors.textSecondary} />
              <Text style={[styles.wallpaperName, { color: colors.textSecondary }]}>Без обоев</Text>
            </Pressable>

            {/* Wallpaper items */}
            {filteredWallpapers.map((wallpaper) => (
              <Pressable
                key={wallpaper.id}
                style={[
                  styles.wallpaperItem,
                  {
                    width: gridItemWidth,
                    height: gridItemWidth * 1.2,
                    borderColor: selectedUrl === wallpaper.url ? colors.primary : 'transparent',
                    borderWidth: selectedUrl === wallpaper.url ? 3 : 0,
                  },
                ]}
                onPress={() => handleSelect(wallpaper.url)}
              >
                <Image
                  source={{ uri: wallpaper.url }}
                  style={styles.wallpaperImage}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  recyclingKey={wallpaper.id}
                  transition={0}
                />
                {wallpaper.is_premium && (
                  <View style={styles.premiumBadge}>
                    <Ionicons name="star" size={12} color="#FFD700" />
                  </View>
                )}
                <View style={styles.wallpaperOverlay}>
                  <Text style={styles.wallpaperName} numberOfLines={1}>
                    {wallpaper.name}
                  </Text>
                </View>
                {selectedUrl === wallpaper.url && (
                  <View style={styles.checkmark}>
                    <Ionicons name="checkmark-circle" size={28} color={colors.primary} />
                  </View>
                )}
              </Pressable>
            ))}
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    // paddingTop приходит снаружи: insets.top + 8 — «челка»/Dynamic Island
    // не перекрывают заголовок на любом устройстве.
    paddingBottom: 12,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  closeBtn: {
    padding: 4,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
  },
  doneBtn: {
    padding: 4,
  },
  doneBtnText: {
    fontSize: 16,
    fontWeight: '600',
  },
  categoryContainer: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  categoryContent: {
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 8,
  },
  categoryTab: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: Layout.radius.chip,
  },
  categoryText: {
    fontSize: 14,
    fontWeight: '500',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  gridContent: {
    padding: 16,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: GRID_SPACING,
  },
  wallpaperItem: {
    borderRadius: 12,
    overflow: 'hidden',
  },
  noWallpaperItem: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  wallpaperImage: {
    width: '100%',
    height: '100%',
  },
  wallpaperOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    padding: 8,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  wallpaperName: {
    color: '#FFF',
    fontSize: 12,
    fontWeight: '500',
  },
  premiumBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 12,
    padding: 4,
  },
  checkmark: {
    position: 'absolute',
    top: 8,
    left: 8,
  },
});
