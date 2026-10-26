// ============================================================
// Sticker library — locally saved stickers for the chat panel
// ============================================================
// Stickers are persisted in AsyncStorage (metadata) and, for locally created
// PNGs, copied into the app's document directory so cache eviction cannot
// break the library. Remote stickers (received from other users) keep their
// public chat-media URL.

import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export interface StickerItem {
  id: string;
  uri: string;
  createdAt: string;
}

interface StickerState {
  stickers: StickerItem[];
  addSticker: (uri: string) => Promise<StickerItem | null>;
  removeSticker: (id: string) => void;
}

const MAX_STICKERS = 60;
const STICKERS_DIRECTORY = 'stickers';

function makeId() {
  return `sticker_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Move a freshly captured sticker out of the cache directory. Without this a
 * sticker created today can disappear after the OS clears temporary files.
 */
async function persistStickerAsset(uri: string): Promise<string> {
  if (!uri || /^https?:\/\//i.test(uri) || uri.startsWith('data:')) return uri;
  if (Platform.OS === 'web') return uri;

  try {
    const directory = new Directory(Paths.document, STICKERS_DIRECTORY);
    if (!directory.exists) {
      directory.create({ intermediates: true, idempotent: true });
    }
    if (uri.includes(`/${STICKERS_DIRECTORY}/`)) return uri;

    const destination = new File(directory, `${makeId()}.png`);
    await new File(uri).copy(destination);
    return destination.uri;
  } catch {
    // Keep the original URI: sending still works, only persistence is weaker.
    return uri;
  }
}

export const useStickerStore = create<StickerState>()(
  persist(
    (set, get) => ({
      stickers: [],

      addSticker: async (uri) => {
        if (!uri) return null;
        const persistedUri = await persistStickerAsset(uri);
        const existing = get().stickers.find(
          (sticker) => sticker.uri === persistedUri || sticker.uri === uri,
        );
        const item: StickerItem = {
          id: existing?.id || makeId(),
          uri: persistedUri,
          createdAt: existing?.createdAt || new Date().toISOString(),
        };
        set((state) => ({
          stickers: [
            item,
            ...state.stickers.filter((sticker) => sticker.id !== item.id),
          ].slice(0, MAX_STICKERS),
        }));
        return item;
      },

      removeSticker: (id) => {
        set((state) => ({
          stickers: state.stickers.filter((sticker) => sticker.id !== id),
        }));
      },
    }),
    {
      name: 'sticker-library-v1',
      storage: createJSONStorage(() => AsyncStorage),
    },
  ),
);
