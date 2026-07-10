// ============================================================
// useGifPicker — Hook for Giphy GIF API integration
// ============================================================

import { useState, useCallback } from 'react';

const GIPHY_API_KEY = process.env.EXPO_PUBLIC_GIPHY_API_KEY || '';
const GIPHY_BASE_URL = 'https://api.giphy.com/v1';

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
      setState((prev) => ({ ...prev, error: 'Giphy API key not configured' }));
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

      const response = await fetch(`${GIPHY_BASE_URL}/gifs/search?${params}`);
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
      setState((prev) => ({
        ...prev,
        isLoading: false,
        error: error.message || 'Failed to search GIFs',
      }));
    }
  }, [offset]);

  // Get trending GIFs
  const getTrending = useCallback(async (loadMore = false) => {
    if (!GIPHY_API_KEY) {
      setState((prev) => ({ ...prev, error: 'Giphy API key not configured' }));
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

      const response = await fetch(`${GIPHY_BASE_URL}/gifs/trending?${params}`);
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
      setState((prev) => ({
        ...prev,
        isLoading: false,
        error: error.message || 'Failed to get trending GIFs',
      }));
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
