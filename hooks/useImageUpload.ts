// ============================================================
// useImageUpload — Upload images to Supabase Storage
// ============================================================

import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { inferMimeType, prepareUploadBody } from '@/lib/chatMedia';

interface UploadState {
  isUploading: boolean;
  progress: number;
  error: string | null;
  url: string | null;
}

// avatars/covers buckets have a 10 MB server-side limit.
const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024;

export function useImageUpload() {
  const [state, setState] = useState<UploadState>({
    isUploading: false,
    progress: 0,
    error: null,
    url: null,
  });

  const uploadImage = async (
    uri: string,
    bucket: 'avatars' | 'covers',
    userId: string,
    providedMimeType?: string,
  ): Promise<string | null> => {
    setState({ isUploading: true, progress: 0, error: null, url: null });

    try {
      // `fetch(uri).blob()` is unreliable for Android content:// / file://
      // URIs. Use the shared reader (base64 on native) and size cap.
      const rawExt = uri.split('.').pop()?.split('?')[0]?.toLowerCase() || '';
      const mimeType = providedMimeType
        || (rawExt && rawExt.length <= 5 ? inferMimeType(`file.${rawExt}`) : 'image/jpeg');
      const extension = mimeType === 'image/png'
        ? 'png'
        : mimeType === 'image/webp'
          ? 'webp'
          : mimeType === 'image/gif'
            ? 'gif'
            : mimeType === 'image/heic' || mimeType === 'image/heif'
              ? 'heic'
              : 'jpg';
      const payload = await prepareUploadBody(uri, mimeType);
      if (payload.size > MAX_IMAGE_UPLOAD_BYTES) {
        throw new Error('Изображение больше 10 МБ.');
      }

      const fileName = `${userId}/${Date.now()}.${extension}`;

      // Upload to Supabase Storage
      const { data, error: uploadError } = await supabase.storage
        .from(bucket)
        .upload(fileName, payload.body, {
          contentType: payload.contentType,
          upsert: true,
        });

      if (uploadError) {
        throw uploadError;
      }

      // Get public URL
      const { data: urlData } = supabase.storage
        .from(bucket)
        .getPublicUrl(data.path);

      const publicUrl = urlData.publicUrl;

      setState({
        isUploading: false,
        progress: 100,
        error: null,
        url: publicUrl,
      });

      return publicUrl;
    } catch (error: any) {
      console.error('[ImageUpload] Error:', error);
      setState({
        isUploading: false,
        progress: 0,
        error: error.message || 'Failed to upload image',
        url: null,
      });
      return null;
    }
  };

  const deleteImage = async (path: string, bucket: 'avatars' | 'covers'): Promise<boolean> => {
    try {
      const { error } = await supabase.storage
        .from(bucket)
        .remove([path]);

      if (error) throw error;
      return true;
    } catch (error: any) {
      console.error('[ImageUpload] Delete error:', error);
      return false;
    }
  };

  const reset = () => {
    setState({ isUploading: false, progress: 0, error: null, url: null });
  };

  return {
    ...state,
    uploadImage,
    deleteImage,
    reset,
  };
}
