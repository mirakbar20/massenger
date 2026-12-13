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
/** Keep a single attachment from exhausting device memory/Storage quota. */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export interface UploadResult {
  success: boolean;
  url?: string;
  size?: number;
  error?: string;
}

export interface UploadPayload {
  body: ArrayBuffer | Blob;
  contentType: string;
  size: number;
}

/**
 * Upload a file (image/video/audio/document) to the chat-media bucket.
 * Returns a URL that can be rendered by the app or a diagnostic error.
 */
export async function uploadChatMedia(
  localUri: string,
  fileName: string | undefined,
  mimeType: string | undefined,
  chatId: string
): Promise<UploadResult> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { success: false, error: 'Not authenticated' };
    if (!chatId) return { success: false, error: 'Не указан чат для вложения.' };

    const safeName = (fileName || 'attachment')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(-120) || 'attachment';
    const name = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}`;
    const path = `${user.id}/${chatId}/${name}`;

    // `fetch(file://...)` is not reliable on Android. Supabase's React Native
    // adapter expects an ArrayBuffer, not a Blob constructed from bytes.
    const media = await readLocalMedia(localUri, mimeType);

    const { data: quota, error: quotaError } = await supabase.rpc('check_chat_storage_quota', {
      p_chat_id: chatId,
      p_bytes: media.size,
    });
    if (quotaError) {
      return { success: false, error: quotaError.message || 'Не удалось проверить лимит хранилища.' };
    }
    const quotaRow = Array.isArray(quota) ? quota[0] : quota;
    if (quotaRow && quotaRow.allowed === false) {
      const usedGb = (Number(quotaRow.used_bytes || 0) / (1024 ** 3)).toFixed(2);
      const limitGb = Number(quotaRow.limit_bytes || 0) / (1024 ** 3);
      return {
        success: false,
        error: quotaRow.workspace_id
          ? `Хранилище workspace заполнено (${usedGb} из ${limitGb.toFixed(2)} ГБ). Обновите тариф или освободите место.`
          : `Достигнут общий лимит вложений (${usedGb} из ${limitGb.toFixed(2)} ГБ). Удалите ненужные файлы или привяжите чат к workspace.`,
      };
    }

    const { data, error } = await supabase.storage
      .from(BUCKET)
      .upload(path, media.body, {
        contentType: media.contentType,
        // Paths contain a timestamp + random suffix. Upsert would require an
        // UPDATE policy check that the private chat-media bucket denies.
        upsert: false,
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
    // The bucket is private: keep the canonical object URL in the message and
    // render through signed URLs. Returning the object URL here keeps existing
    // send/forward paths unchanged.
    if (publicData.publicUrl) {
      return { success: true, url: publicData.publicUrl, size: media.size };
    }

    // Private deployments can still opt into signed URLs without changing the
    // upload flow. The default migration keeps chat-media public for the
    // current message renderer; this is the compatibility fallback.
    const signed = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(data.path, SIGNED_URL_TTL_SECONDS);
    if (!signed.error && signed.data?.signedUrl) {
      return { success: true, url: signed.data.signedUrl, size: media.size };
    }

    return {
      success: false,
      error: signed.error?.message || 'Файл загрузился, но Supabase не вернул ссылку на него.',
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Upload failed' };
  }
}

/**
 * Read a local/remote URI into an upload body, enforcing a size cap before the
 * whole file is materialized in memory. Shared by chat media and avatar/cover
 * uploads so Android `file://` URIs behave the same everywhere.
 */
export async function prepareUploadBody(
  uri: string,
  mimeType?: string
): Promise<UploadPayload> {
  const isLocalNativeUri = Platform.OS !== 'web' && /^(file|content|ph):\/\//i.test(uri);

  if (isLocalNativeUri) {
    const file = new File(uri);
    const size = typeof file.size === 'number' ? file.size : 0;
    if (size > MAX_UPLOAD_BYTES) {
      throw new Error(`Файл больше ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} МБ.`);
    }
    const base64 = await file.base64();
    return {
      body: decodeBase64(base64),
      contentType: mimeType || 'application/octet-stream',
      size: size || Math.ceil((base64.length * 3) / 4),
    };
  }

  const response = await fetchWithTimeout(uri);
  if (!response.ok) {
    throw new Error(`Не удалось прочитать файл (${response.status})`);
  }

  const declaredSize = Number(response.headers.get('content-length') || 0);
  if (declaredSize > MAX_UPLOAD_BYTES) {
    throw new Error(`Файл больше ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} МБ.`);
  }

  const blob = await response.blob();
  if (blob.size > MAX_UPLOAD_BYTES) {
    throw new Error(`Файл больше ${Math.round(MAX_UPLOAD_BYTES / 1024 / 1024)} МБ.`);
  }

  return {
    body: blob,
    contentType: mimeType || response.headers.get('content-type') || 'application/octet-stream',
    size: blob.size,
  };
}

async function readLocalMedia(
  uri: string,
  mimeType?: string
): Promise<{ body: ArrayBuffer | Blob; contentType: string; size: number }> {
  const payload = await prepareUploadBody(uri, mimeType);
  return { body: payload.body, contentType: payload.contentType, size: payload.size };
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
