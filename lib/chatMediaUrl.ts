// ============================================================
// Chat media URL resolution for the private chat-media bucket.
//
// Messages store the canonical URL of an attachment. After the bucket became
// private, rendering requires a short-lived signed URL. This module:
//   * extracts the storage object path from any legacy/public/signed URL;
//   * resolves paths to signed URLs with an in-memory cache;
//   * registers access after an upload (register_chat_media).
//
// Pure path helpers are exported for unit tests.
// ============================================================

import { supabase } from '@/lib/supabase';

const BUCKET = 'chat-media';
export const SIGNED_URL_TTL_SECONDS = 60 * 60 * 6;
const CACHE_MAX_ENTRIES = 300;
const cache = new Map<string, { url: string; expiresAt: number }>();
const inflight = new Map<string, Promise<string | null>>();

export interface ChatMediaTransform {
  width: number;
  height: number;
  resize?: 'cover' | 'contain' | 'fill';
  quality?: number;
}

function transformCacheKey(transform?: ChatMediaTransform): string {
  if (!transform) return 'original';
  return `${transform.width}x${transform.height}:${transform.resize || 'cover'}:${transform.quality || 80}`;
}

function cacheKey(path: string, transform?: ChatMediaTransform): string {
  return `${path}|${transformCacheKey(transform)}`;
}

/**
 * Returns the object path (e.g. "<userId>/<file>.jpg") for a chat-media URL,
 * or null when the URL is not a chat-media object reference.
 */
export function chatMediaPathFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const marker = `/chat-media/`;
  const index = url.indexOf(marker);
  if (index === -1) return null;
  const rest = url.slice(index + marker.length);
  const path = rest.split('?')[0].split('#')[0];
  if (!path) return null;
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** True for chat-media object URLs. Remote GIF/sticker URLs are not ours. */
export function isChatMediaUrl(url: string | null | undefined): boolean {
  return chatMediaPathFromUrl(url) !== null;
}

/** Storage path for a freshly uploaded file, or null if the URL is external. */
export function storagePathForNewUpload(url: string): string | null {
  const path = chatMediaPathFromUrl(url);
  return path;
}

function isCacheValid(entry: { url: string; expiresAt: number } | undefined): boolean {
  return Boolean(entry && entry.expiresAt > Date.now() + 30_000);
}

function remember(key: string, url: string) {
  cache.set(key, {
    url,
    expiresAt: Date.now() + SIGNED_URL_TTL_SECONDS * 1000,
  });
  if (cache.size > CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
}

/** Resolve a chat-media URL to a signed URL (or return external URLs as-is). */
export async function resolveChatMediaUrl(
  url: string,
  transform?: ChatMediaTransform,
): Promise<string> {
  const path = chatMediaPathFromUrl(url);
  if (!path) return url;

  const key = cacheKey(path, transform);
  const cached = cache.get(key);
  if (isCacheValid(cached)) return cached!.url;

  const pending = inflight.get(key);
  if (pending) {
    const resolved = await pending;
    return resolved || url;
  }

  const request = supabase.storage
    .from(BUCKET)
    .createSignedUrl(
      path,
      SIGNED_URL_TTL_SECONDS,
      transform ? { transform } : undefined,
    )
    .then(({ data, error }) => {
      if (error || !data?.signedUrl) {
        if (__DEV__) console.warn('[chatMedia] sign failed:', path, error?.message);
        return null;
      }
      remember(key, data.signedUrl);
      return data.signedUrl;
    })
    .finally(() => {
      inflight.delete(key);
    });

  inflight.set(key, request);
  return (await request) || url;
}

/** Resolve many URLs in parallel, preserving order. */
export async function resolveChatMediaUrls(urls: string[]): Promise<string[]> {
  const unique = Array.from(new Set(urls.filter(isChatMediaUrl)));
  await Promise.all(unique.map((url) => resolveChatMediaUrl(url)));
  return urls.map((url) => {
    const path = chatMediaPathFromUrl(url);
    return path ? cache.get(cacheKey(path))?.url || url : url;
  });
}

/**
 * Batch variant for galleries: Supabase signs up to 100 paths in one request,
 * which is much cheaper than one request per tile.
 */
export async function resolveChatMediaUrlsBatch(urls: string[]): Promise<string[]> {
  const pathsByUrl = new Map<string, string>();
  const missing = new Set<string>();

  for (const url of urls) {
    const path = chatMediaPathFromUrl(url);
    if (!path) continue;
    pathsByUrl.set(url, path);
    if (!isCacheValid(cache.get(cacheKey(path)))) missing.add(path);
  }

  if (missing.size > 0) {
    const paths = Array.from(missing).slice(0, 100);
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrls(paths, SIGNED_URL_TTL_SECONDS);
    if (error) {
      if (__DEV__) console.warn('[chatMedia] batch sign failed:', error.message);
    } else {
      for (const entry of data || []) {
        if (entry.signedUrl && entry.path) remember(cacheKey(entry.path), entry.signedUrl);
      }
    }
  }

  return urls.map((url) => {
    const path = pathsByUrl.get(url);
    return path ? cache.get(cacheKey(path))?.url || url : url;
  });
}

/**
 * Register that a freshly uploaded object belongs to a chat. Required before
 * other participants can obtain a signed URL.
 */
export async function registerChatMedia(
  url: string,
  chatId: string,
): Promise<boolean> {
  const path = chatMediaPathFromUrl(url);
  if (!path || !chatId) return false;
  const { error } = await supabase.rpc('register_chat_media', {
    p_object_path: path,
    p_chat_id: chatId,
  });
  if (error) {
    if (__DEV__) console.warn('[chatMedia] register failed:', error.message);
    return false;
  }
  return true;
}

export function clearChatMediaCache() {
  cache.clear();
}
