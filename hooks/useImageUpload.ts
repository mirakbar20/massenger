// ============================================================
// useImageUpload — Upload images to Supabase Storage
// ============================================================

import { useState } from 'react';
import { supabase } from '@/lib/supabase';

interface UploadState {
  isUploading: boolean;
  progress: number;
  error: string | null;
  url: string | null;
}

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
    userId: string
  ): Promise<string | null> => {
    setState({ isUploading: true, progress: 0, error: null, url: null });

    try {
      // Read the file as blob
      const response = await fetch(uri);
      const blob = await response.blob();

      // Create file path
      const fileExt = uri.split('.').pop() || 'jpg';
      const fileName = `${userId}/${Date.now()}.${fileExt}`;
      const contentType = `image/${fileExt === 'jpg' ? 'jpeg' : fileExt}`;

      // Upload to Supabase Storage
      const { data, error: uploadError } = await supabase.storage
        .from(bucket)
        .upload(fileName, blob, {
          contentType,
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
