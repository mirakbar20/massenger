// ============================================================
// useGifPicker — Hook for Giphy GIF API integration
// ============================================================

import { useState, useCallback } from 'react';
import { fetchWithTimeout } from '@/lib/fetchWithTimeout';

const GIPHY_API_KEY = process.env.EXPO_PUBLIC_GIPHY_API_KEY || '';
const GIPHY_BASE_URL = 'https://api.giphy.com/v1';

function getFallbackGifs(query = ''): GifResult[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return FALLBACK_GIFS;

  const filtered = FALLBACK_GIFS.filter((gif) => gif.title.toLowerCase().includes(normalized));
  return filtered.length > 0 ? filtered : FALLBACK_GIFS;
}

// The picker must remain useful while a project is being configured. These
// CDN links do not require an API request and are also a graceful fallback if
// a rotated/expired Giphy key returns 401.
const FALLBACK_GIFS: GifResult[] = [
  ['ICOgUNjpvO0PC', 'Танцы'],
  ['111ebonMs90YLu', 'Удивление'],
  ['5GoVLqeAOo6PK', 'Смех'],
  ['26tOZ42Mg6pbTUPHW', 'Аплодисменты'],
  ['xT9IgG50Fb7Mi0prBC', 'Реакция'],
  ['14aUO0Mf7dWDXW', 'Праздник'],
  ['l0HU20BZ6LbSEITza', 'Ого'],
  ['9Y5BbDSkSTiY8', 'Круто'],
].map(([id, title]) => ({
  id,
  title,
  url: `https://media.giphy.com/media/${id}/giphy.gif`,
  previewUrl: `https://media.giphy.com/media/${id}/200w.gif`,
  width: 240,
  height: 180,
  duration: 0,
}));

export interface GifResult {
  id: string;
  title: string;
  url: string;
  previewUrl: string;
  width: number;
  height: number;
  duration: number;
}

export interface GifCategory {
  name: string;
  slug: string;
}

interface GifPickerState {
  results: GifResult[];
  categories: GifCategory[];
  trending: GifResult[];
  isLoading: boolean;
  error: string | null;
  hasMore: boolean;
}

export function useGifPicker() {
  const [state, setState] = useState<GifPickerState>({
    results: [],
    categories: [],
    trending: [],
    isLoading: false,
    error: null,
    hasMore: true,
  });

  const [offset, setOffset] = useState(0);
  const [trendingOffset, setTrendingOffset] = useState(0);

  // Transform Giphy result to our format
  const transformResult = (item: any): GifResult => {
    const images = item.images || {};
    const fixedWidth = images.fixed_width || {};
    const original = images.original || {};

    return {
      id: item.id,
      title: item.title || '',
      url: original.url || '',
      previewUrl: fixedWidth.url || item.url || '',
      width: parseInt(fixedWidth.width || '200'),
      height: parseInt(fixedWidth.height || '200'),
      duration: parseFloat(original.duration || '0'),
    };
  };

  // Search GIFs
  const search = useCallback(async (query: string, loadMore = false) => {
    if (!GIPHY_API_KEY) {
      const normalized = query.trim().toLowerCase();
      setState((prev) => ({
        ...prev,
        results: getFallbackGifs(normalized),
        isLoading: false,
        error: null,
        hasMore: false,
      }));
      return;
    }

    setState((prev) => ({ ...prev, isLoading: true, error: null }));

    try {
      const currentOffset = loadMore ? offset : 0;
      const params = new URLSearchParams({
        q: query,
        api_key: GIPHY_API_KEY,
        limit: '20',
        offset: currentOffset.toString(),
        rating: 'g',
        lang: 'en',
      });

      const response = await fetchWithTimeout(`${GIPHY_BASE_URL}/gifs/search?${params}`);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.meta?.msg || 'Failed to search GIFs');
      }

      const results = (data.data || []).map(transformResult);

      setState((prev) => ({
        ...prev,
        results: loadMore ? [...prev.results, ...results] : results,
        isLoading: false,
        hasMore: results.length >= 20,
      }));

      setOffset(currentOffset + results.length);
    } catch (error: any) {
      const normalized = query.trim().toLowerCase();
      setState((prev) => ({
        ...prev,
        results: getFallbackGifs(normalized),
        isLoading: false,
        error: null,
        hasMore: false,
      }));
    }
  }, [offset]);

  // Get trending GIFs
  const getTrending = useCallback(async (loadMore = false) => {
    if (!GIPHY_API_KEY) {
      setState((prev) => ({ ...prev, trending: FALLBACK_GIFS, isLoading: false, error: null, hasMore: false }));
      return;
    }

    setState((prev) => ({ ...prev, isLoading: true, error: null }));

    try {
      const currentOffset = loadMore ? trendingOffset : 0;
      const params = new URLSearchParams({
        api_key: GIPHY_API_KEY,
        limit: '20',
        offset: currentOffset.toString(),
        rating: 'g',
      });

      const response = await fetchWithTimeout(`${GIPHY_BASE_URL}/gifs/trending?${params}`);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.meta?.msg || 'Failed to get trending GIFs');
      }

      const trending = (data.data || []).map(transformResult);

      setState((prev) => ({
        ...prev,
        trending: loadMore ? [...prev.trending, ...trending] : trending,
        isLoading: false,
        hasMore: trending.length >= 20,
      }));

      setTrendingOffset(currentOffset + trending.length);
    } catch (error: any) {
      setState((prev) => ({ ...prev, trending: FALLBACK_GIFS, isLoading: false, error: null, hasMore: false }));
    }
  }, [trendingOffset]);

  // Get categories (Giphy uses topics)
  const getCategories = useCallback(async () => {
    // Giphy doesn't have a categories endpoint like Tenor
    // We'll use predefined categories
    const categories: GifCategory[] = [
      { name: 'Reactions', slug: 'reactions' },
      { name: 'Animals', slug: 'animals' },
      { name: 'Anime', slug: 'anime' },
      { name: 'Memes', slug: 'memes' },
      { name: 'Emotions', slug: 'emotions' },
      { name: 'Sports', slug: 'sports' },
      { name: 'Music', slug: 'music' },
      { name: 'Movies', slug: 'movies' },
    ];

    setState((prev) => ({ ...prev, categories }));
  }, []);

  // Reset search
  const reset = useCallback(() => {
    setState({
      results: [],
      categories: [],
      trending: [],
      isLoading: false,
      error: null,
      hasMore: true,
    });
    setOffset(0);
    setTrendingOffset(0);
  }, []);

  return {
    ...state,
    search,
    getTrending,
    getCategories,
    reset,
  };
}
