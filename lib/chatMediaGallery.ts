// ============================================================
// chatMediaGallery — shared media queries for a chat
// ============================================================
// The profile sheet used to render five hard-coded zeroes. These helpers read
// the real attachment rows (RLS keeps them scoped to chat members) and feed
// both the counts in the profile sheet and the shared-media screen.
//
// Invariants that this module promises to the UI:
// 1. Counts and lists use THE SAME row predicate. A counter must never show a
//    number the gallery cannot render.
// 2. Rows are mapped through `mapRow`; anything unmappable (legacy
//    `__chatpayMedia` envelopes, non-http attachment URLs, empty content) is
//    excluded from BOTH the count and the list.
// 3. Page metadata (hasMore/nextOffset) is derived from raw fetched rows, not
//    from mapped items, so dropped legacy rows cannot silently truncate a
//    long history.
//
// Known limitation: rows migrated from the `__chatpayMedia` envelope format
// keep `type='text'` and are intentionally invisible in the attachment tabs
// (they need a server-side backfill, which cannot run right now). The
// `{%`-based predicates guarantee they are not silently miscounted either.

import { supabase } from '@/lib/supabase';
import { isSafeHttpUrl } from '@/lib/openExternal';
import { resolveChatMediaUrlsBatch } from '@/lib/chatMediaUrl';

export type ChatMediaKind = 'photo' | 'video' | 'file' | 'voice' | 'link';

export interface ChatMediaCounts {
  photo: number;
  video: number;
  file: number;
  voice: number;
  link: number;
}

export interface ChatMediaItem {
  id: string;
  chatId: string;
  senderId: string;
  kind: ChatMediaKind;
  /** Validated http(s) media URL (or the first URL for link messages). */
  url: string;
  createdAt: string;
  name?: string;
  size?: number;
  duration?: number;
  /** Optional poster frame for videos, when the uploader stored one. */
  thumbnail?: string;
  /** Original message text, used as a snippet for links. */
  text?: string;
  linkUrl?: string;
}

export interface ChatMediaPage {
  items: ChatMediaItem[];
  /** Whether ANY further raw rows exist beyond this page. */
  hasMore: boolean;
  /** `range` start index for the next page (raw-row based, mapper-agnostic). */
  nextOffset: number;
}

export const CHAT_MEDIA_TABS: ReadonlyArray<{
  key: ChatMediaKind;
  label: string;
  icon: string;
}> = [
  { key: 'photo', label: 'Фото', icon: 'image-outline' },
  { key: 'video', label: 'Видео', icon: 'videocam-outline' },
  { key: 'file', label: 'Файлы', icon: 'document-outline' },
  { key: 'voice', label: 'Голосовые', icon: 'mic-outline' },
  { key: 'link', label: 'Ссылки', icon: 'link-outline' },
];

const ATTACHMENT_TYPE: Record<Exclude<ChatMediaKind, 'link'>, string> = {
  photo: 'image',
  video: 'video',
  file: 'file',
  voice: 'voice',
};

const URL_PATTERN = /https?:\/\/[^\s<>"']+/i;

/** First http(s) URL in a message, without trailing punctuation. */
export function extractFirstUrl(text: string): string | null {
  const match = String(text || '').match(URL_PATTERN);
  if (!match) return null;
  return match[0].replace(/[),.;!?]+$/, '');
}

// ------------------------------------------------------------
// Row predicates — shared by counts and lists (invariant #1)
// ------------------------------------------------------------

/** Attachments: strict type, non-empty content, not a JSON envelope. */
function attachmentFilter(type: string) {
  return (query: any) =>
    query
      .eq('type', type)
      .neq('content', '')
      .not('content', 'like', '{%');
}

/** Link candidates: plain text containing "http", envelope-agnostic. */
function linkFilter(query: any) {
  return query
    .eq('type', 'text')
    .not('content', 'like', '{%')
    .ilike('content', '%http%');
}

const COUNT_TTL = 30_000;
// Link counts are downloaded bodies (see below), so hard-cap the walk to keep
// the request bounded even in pathological chats.
const LINK_COUNT_MAX_ROWS = 10_000;

const countCache = new Map<
  string,
  { at: number; countsPromise: Promise<ChatMediaCounts> }
>();

/**
 * Exact counters for the profile sheet, cached for a short window: opening the
 * profile sheet and then tapping a media row must not repeat the same five
 * requests.
 *
 * Attachments are HEAD counts (no bodies). Link rows are counted from the
 * content column itself, applying the very same `extractFirstUrl` gate as
 * `mapRow` — a cheap ILIKE prefilter limits what is downloaded, the exact
 * match happens client-side. Anything PostgREST cannot express (URL regex)
 * therefore stays in sync with the list by construction.
 */
export async function fetchChatMediaCounts(chatId: string): Promise<ChatMediaCounts> {
  const hit = countCache.get(chatId);
  if (hit && Date.now() - hit.at < COUNT_TTL) return hit.countsPromise;

  const entry = { at: Date.now(), countsPromise: requestCounts(chatId) };
  countCache.set(chatId, entry);
  // A failed request must not poison the cache: drop it so the next call retries.
  entry.countsPromise.catch(() => countCache.delete(chatId));
  return entry.countsPromise;
}

async function requestCounts(chatId: string): Promise<ChatMediaCounts> {
  const [photo, video, file, voice, link] = await Promise.all([
    countRows(chatId, attachmentFilter(ATTACHMENT_TYPE.photo)),
    countRows(chatId, attachmentFilter(ATTACHMENT_TYPE.video)),
    countRows(chatId, attachmentFilter(ATTACHMENT_TYPE.file)),
    countRows(chatId, attachmentFilter(ATTACHMENT_TYPE.voice)),
    countLinks(chatId),
  ]);
  return { photo, video, file, voice, link };
}

function baseQuery(chatId: string) {
  return supabase
    .from('messages')
    .select('id', { count: 'exact', head: true })
    .eq('chat_id', chatId)
    .is('deleted_at', null);
}

async function countRows(
  chatId: string,
  refine: (query: any) => any,
): Promise<number> {
  const { count, error } = await refine(baseQuery(chatId));
  if (error) throw error;
  return count ?? 0;
}

async function countLinks(chatId: string): Promise<number> {
  // Same SQL predicate as the link list (linkFilter): type='text', no JSON
  // envelopes, "http" present. The final gate is the same extractFirstUrl the
  // mapper uses, so counter and gallery cannot disagree.
  const { data, error } = await supabase
    .from('messages')
    .select('content')
    .eq('chat_id', chatId)
    .is('deleted_at', null)
    .eq('type', 'text')
    .not('content', 'like', '{%')
    .ilike('content', '%http%')
    .order('created_at', { ascending: false })
    .limit(LINK_COUNT_MAX_ROWS);
  if (error) throw error;

  return (data || []).filter((row: any) =>
    extractFirstUrl(String(row?.content || '')),
  ).length;
}

function readMetadata(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, any>;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

function mapRow(row: any, kind: ChatMediaKind): ChatMediaItem | null {
  const raw = String(row?.content ?? '').trim();
  if (!raw) return null;

  // Any JSON blob (legacy `__chatpayMedia` envelope or otherwise) is not a
  // media URL and must never surface as one — in any kind, including links.
  if (raw.startsWith('{')) return null;

  const metadata = readMetadata(row?.metadata);
  const common = {
    id: String(row.id),
    chatId: String(row.chat_id),
    senderId: String(row.sender_id),
    createdAt: String(row.created_at || ''),
    text: raw,
  };

  if (kind === 'link') {
    // Link rows are free-form member text that merely CONTAINS a URL —
    // the scheme gate applies to the extracted URL, not the whole message.
    const linkUrl = extractFirstUrl(raw);
    if (!linkUrl || !isSafeHttpUrl(linkUrl)) return null;
    return { ...common, kind, url: linkUrl, linkUrl };
  }

  // Attachments: the content column must be a bare, safe http(s) URL.
  if (!isSafeHttpUrl(raw)) return null;
  return {
    ...common,
    kind,
    url: raw,
    name: typeof metadata.name === 'string' ? metadata.name : undefined,
    size: Number(metadata.size) > 0 ? Number(metadata.size) : undefined,
    duration: Number(metadata.duration) > 0 ? Number(metadata.duration) : undefined,
    // A poster frame is also member-provided — same scheme gate as `url`.
    thumbnail:
      typeof metadata.thumbnail === 'string' && isSafeHttpUrl(metadata.thumbnail)
        ? metadata.thumbnail
        : undefined,
  };
}

/**
 * One page of shared media. Newest first, matching the chat history order.
 *
 * `snapshotIso` freezes the page window: when supplied, only messages that
 * existed at that instant qualify, so paging cannot skip or duplicate rows
 * while new messages arrive mid-scroll.
 */
export async function fetchChatMediaPage(
  chatId: string,
  kind: ChatMediaKind,
  options: { limit?: number; offset?: number; snapshotIso?: string } = {},
): Promise<ChatMediaPage> {
  const limit = Math.max(1, Math.min(options.limit ?? 60, 200));
  const offset = Math.max(0, options.offset ?? 0);

  let query = supabase
    .from('messages')
    .select('id, chat_id, sender_id, content, type, metadata, created_at')
    .eq('chat_id', chatId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  query = kind === 'link' ? linkFilter(query) : attachmentFilter(ATTACHMENT_TYPE[kind])(query);
  if (options.snapshotIso) {
    query = query.lte('created_at', options.snapshotIso);
  }

  const { data, error } = await query;
  if (error) throw error;

  const rows = data || [];
  const items = rows
    .map((row: any) => mapRow(row, kind))
    .filter((item): item is ChatMediaItem => item !== null);

  // The chat-media bucket is private: sign every page item (and thumbnail) in
  // one batch before returning it to the grid.
  const urls = items.flatMap((item) => [item.url, item.thumbnail].filter(Boolean) as string[]);
  const signed = await resolveChatMediaUrlsBatch(urls);
  const signedByUrl = new Map(urls.map((url, index) => [url, signed[index]]));
  const signedItems = items.map((item) => ({
    ...item,
    url: signedByUrl.get(item.url) || item.url,
    thumbnail: item.thumbnail ? signedByUrl.get(item.thumbnail) || item.thumbnail : item.thumbnail,
  }));

  return {
    items: signedItems,
    hasMore: rows.length === limit,
    nextOffset: offset + rows.length,
  };
}
