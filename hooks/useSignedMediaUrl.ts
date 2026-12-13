// Resolve a chat-media URL to a signed URL for rendering.
// External URLs (Giphy, stickers, avatars) pass through untouched.

import { useEffect, useState } from 'react';
import { isChatMediaUrl, resolveChatMediaUrl, type ChatMediaTransform } from '@/lib/chatMediaUrl';

export function useSignedMediaUrl(
  url: string | null | undefined,
  transform?: ChatMediaTransform,
): {
  uri: string | null;
  isLoading: boolean;
  error: boolean;
} {
  const transformKey = transform
    ? `${transform.width}x${transform.height}:${transform.resize || 'cover'}:${transform.quality || 80}`
    : 'original';
  const [resolved, setResolved] = useState<string | null>(() => {
    if (!url) return null;
    return isChatMediaUrl(url) ? null : url;
  });
  const [isLoading, setIsLoading] = useState(() => Boolean(url && isChatMediaUrl(url)));
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!url) {
      setResolved(null);
      setIsLoading(false);
      setError(false);
      return;
    }
    if (!isChatMediaUrl(url)) {
      setResolved(url);
      setIsLoading(false);
      setError(false);
      return;
    }

    setIsLoading(true);
    setError(false);
    resolveChatMediaUrl(url, transform)
      .then((signed) => {
        if (cancelled) return;
        setResolved(signed);
        setError(signed === url && signed.includes('/object/public/'));
      })
      .catch(() => {
        if (!cancelled) {
          setResolved(url);
          setError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // transformKey encodes the transform values; the object itself is recreated
    // by callers on each render.
  }, [url, transformKey]);

  return { uri: resolved, isLoading, error };
}

/** Resolve a list of message-like items in one pass (gallery/profile grids). */
export function useSignedMediaUrls(urls: string[]): {
  urls: string[];
  isLoading: boolean;
} {
  const key = urls.join('|');
  const [resolved, setResolved] = useState<string[]>(urls);
  const [isLoading, setIsLoading] = useState(urls.some(isChatMediaUrl));

  useEffect(() => {
    let cancelled = false;
    const needsSigning = urls.some(isChatMediaUrl);
    if (!needsSigning) {
      setResolved(urls);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    Promise.all(
      urls.map((url) => (isChatMediaUrl(url) ? resolveChatMediaUrl(url) : Promise.resolve(url))),
    )
      .then((next) => {
        if (!cancelled) setResolved(next);
      })
      .catch(() => {
        if (!cancelled) setResolved(urls);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return { urls: resolved, isLoading };
}
