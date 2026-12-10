import { supabase } from '@/lib/supabase';
import { useOrgStore } from '@/store/useOrgStore';

export async function translateText(text: string, targetLanguage: string = 'ru'): Promise<string> {
  try {
    const { data, error } = await supabase.functions.invoke('ai-chat', {
      body: {
        workspaceId: useOrgStore.getState().activeWorkspaceId,
        prompt: `Переведи следующий текст на язык с кодом ${targetLanguage}. Верни только перевод без пояснений:\n\n${text}`,
      },
    });
    if (error) throw error;
    if (data?.text) return data.text;
  } catch (error) {
    if (__DEV__) console.error('Google Translate API error:', error);
  }

  throw new Error('Перевод недоступен. Проверьте Edge Function ai-chat и server-side AI key.');
}
