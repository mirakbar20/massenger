import { useState, useCallback } from 'react';
import { useIntegrationStore } from '@/store/useIntegrationStore';
import { fetchWithTimeout } from '@/lib/fetchWithTimeout';

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  webViewLink: string;
  iconLink: string;
  modifiedTime: string;
}

export function useGoogleDriveAPI() {
  const integrations = useIntegrationStore((s) => s.integrations);
  const driveConfig = integrations.find((i) => i.id === 'google-drive')?.config || {};
  const token = driveConfig.token || '';
  const folderId = driveConfig.folderId || '';

  const [files, setFiles] = useState<DriveFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchFiles = useCallback(async () => {
    // If no token, maybe fallback to public API key if folder is public
    const apiKey = process.env.EXPO_PUBLIC_GOOGLE_API_KEY;
    if (!token && !apiKey) {
      setError('Необходим токен доступа (OAuth) или API ключ для Google Drive');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      // Build query
      let query = `trashed=false`;
      if (folderId) {
        query += ` and '${folderId}' in parents`;
      }
      
      const q = encodeURIComponent(query);
      const fields = encodeURIComponent('files(id, name, mimeType, webViewLink, iconLink, modifiedTime)');
      
      let url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=${fields}&orderBy=modifiedTime desc&pageSize=20`;
      
      // If we don't have OAuth token but we have apiKey, we append key
      if (!token && apiKey) {
        url += `&key=${apiKey}`;
      }

      const headers: Record<string, string> = {
        'Accept': 'application/json',
      };
      
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const res = await fetchWithTimeout(url, { headers });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.error?.message || `Drive API Error: ${res.status}`);
      }
      
      const data = await res.json();
      setFiles(data.files || []);
    } catch (err: any) {
      setError(err.message || 'Ошибка загрузки файлов из Google Drive');
    } finally {
      setLoading(false);
    }
  }, [token, folderId]);

  return {
    files,
    loading,
    error,
    fetchFiles,
    isConnected: !!token || !!folderId,
  };
}
