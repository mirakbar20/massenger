// ============================================================
// Chat Media Storage — upload local files to Supabase chat-media bucket
// ============================================================

import { supabase } from '@/lib/supabase';
import { fetchWithTimeout } from '@/lib/fetchWithTimeout';
import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import { decode as decodeBase64 } from 'base64-arraybuffer';

const BUCKET = 'chat-media';
const SIGNED_URL_TTL_SECONDS = 60 * 60 * 24 * 7;

export interface UploadResult {
  success: boolean;
  url?: string;
  error?: string;
}

/**
 * Upload a file (image/video/audio/document) to the chat-media bucket.
 * Returns a URL that can be rendered by the app or a diagnostic error.
 */
export async function uploadChatMedia(
  localUri: string,
  fileName?: string,
  mimeType?: string
): Promise<UploadResult> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { success: false, error: 'Not authenticated' };

    const safeName = (fileName || 'attachment')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(-120) || 'attachment';
    const name = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}`;
    const path = `${user.id}/${name}`;

    // `fetch(file://...)` is not reliable on Android. Supabase's React Native
    // adapter expects an ArrayBuffer, not a Blob constructed from bytes.
    const media = await readLocalMedia(localUri, mimeType);

    const { data, error } = await supabase.storage
      .from(BUCKET)
      .upload(path, media.body, {
        contentType: media.contentType,
        upsert: true,
      });

    if (error) {
      const message = error.message || 'Не удалось загрузить вложение.';
      if (/bucket not found|not found/i.test(message)) {
        return {
          success: false,
          error: 'В Supabase не создано хранилище chat-media. Примените миграцию чата в SQL Editor.',
        };
      }
      if (/row-level security|unauthorized|accessdenied|forbidden/i.test(message)) {
        return {
          success: false,
          error: 'Supabase отклонил загрузку в chat-media. Проверьте Storage policies и авторизацию пользователя.',
        };
      }
      return { success: false, error: message };
    }

    const { data: publicData } = supabase.storage.from(BUCKET).getPublicUrl(data.path);
    if (publicData.publicUrl) {
      return { success: true, url: publicData.publicUrl };
    }

    // Private deployments can still opt into signed URLs without changing the
    // upload flow. The default migration keeps chat-media public for the
    // current message renderer; this is the compatibility fallback.
    const signed = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(data.path, SIGNED_URL_TTL_SECONDS);
    if (!signed.error && signed.data?.signedUrl) {
      return { success: true, url: signed.data.signedUrl };
    }

    return {
      success: false,
      error: signed.error?.message || 'Файл загрузился, но Supabase не вернул ссылку на него.',
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Upload failed' };
  }
}

async function readLocalMedia(
  uri: string,
  mimeType?: string
): Promise<{ body: ArrayBuffer | Blob; contentType: string }> {
  const isLocalNativeUri = Platform.OS !== 'web' && /^(file|content|ph):\/\//i.test(uri);

  if (isLocalNativeUri) {
    const file = new File(uri);
    const base64 = await file.base64();
    return {
      body: decodeBase64(base64),
      contentType: mimeType || 'application/octet-stream',
    };
  }

  const response = await fetchWithTimeout(uri);
  if (!response.ok) {
    throw new Error(`Не удалось прочитать файл (${response.status})`);
  }
  return {
    body: await response.blob(),
    contentType: mimeType || response.headers.get('content-type') || 'application/octet-stream',
  };
}

export function inferMimeType(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
    gif: 'image/gif', webp: 'image/webp',
    mp4: 'video/mp4', mov: 'video/quicktime',
    mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav',
    pdf: 'application/pdf',
  };
  return map[ext] || 'application/octet-stream';
}
