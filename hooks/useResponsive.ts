// ============================================================
// useResponsive — reactive device metrics for adaptive layouts
// ============================================================
//
// Unlike `constants/Layout` (which snapshots Dimensions once at module load and
// never updates), this hook is driven by `useWindowDimensions`, so every value
// re-computes on rotation, split-screen resize, and foldable state changes.
//
// Use it for anything that must adapt at runtime: font/spacing scaling on small
// phones, capped content width and multi-column grids on tablets, and
// landscape-aware layouts.

import { useMemo } from 'react';
import { useWindowDimensions } from 'react-native';

// iPhone X logical width — the baseline our absolute sizes were designed against.
const BASE_WIDTH = 375;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface Responsive {
  width: number;
  height: number;
  /** Shorter side in dp — device class is judged on this (orientation-agnostic). */
  shortest: number;
  longest: number;
  isLandscape: boolean;
  /** sw600dp+ — Android's tablet threshold; also true for large foldables open. */
  isTablet: boolean;
  /** Compact phones (e.g. iPhone SE, small Androids). */
  isSmall: boolean;
  /** Scale an absolute size vs the phone baseline, clamped so it never balloons. */
  scale: (size: number) => number;
  /** Moderate scale — dampened (default 50%) for text/spacing so tablets stay sane. */
  ms: (size: number, factor?: number) => number;
  /** Cap readable content (forms, lists, chat) so it doesn't stretch on tablets. */
  contentMaxWidth: number;
  /** Columns for media/file grids. */
  gridColumns: number;
}

export function useResponsive(): Responsive {
  const { width, height } = useWindowDimensions();

  return useMemo(() => {
    const shortest = Math.min(width, height);
    const longest = Math.max(width, height);
    const isLandscape = width > height;
    const isTablet = shortest >= 600;
    const isSmall = shortest < 360;

    const factor = clamp(shortest / BASE_WIDTH, 0.85, 1.3);
    const scale = (size: number) => Math.round(size * factor);
    const ms = (size: number, f = 0.5) => Math.round(size + (scale(size) - size) * f);

    return {
      width,
      height,
      shortest,
      longest,
      isLandscape,
      isTablet,
      isSmall,
      scale,
      ms,
      contentMaxWidth: isTablet ? 640 : width,
      gridColumns: isTablet ? (isLandscape ? 4 : 3) : 2,
    };
  }, [width, height]);
}

export default useResponsive;
