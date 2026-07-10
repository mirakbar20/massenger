export type ChatSentiment = 'chill' | 'energetic' | 'urgent' | 'romantic' | 'neutral';

/**
 * Заглушка функции AI-анализа тональности сообщений.
 * В будущем можно подключить Supabase Edge Functions + OpenAI/Anthropic.
 */
export function analyzeSentiment(text: string): ChatSentiment {
  const lowerText = text.toLowerCase();

  if (lowerText.includes('срок') || lowerText.includes('быстро') || text.includes('!!!') || text === text.toUpperCase() && text.length > 3) {
    return 'urgent';
  }
  
  if (lowerText.includes('люблю') || lowerText.includes('скучаю') || lowerText.includes('сердце') || lowerText.includes('❤️')) {
    return 'romantic';
  }

  if (lowerText.includes('круто') || lowerText.includes('ура') || lowerText.includes('погнали') || lowerText.includes('огонь') || lowerText.includes('🔥')) {
    return 'energetic';
  }

  if (lowerText.includes('расслабься') || lowerText.includes('отдых') || lowerText.includes('спокойно') || lowerText.includes('ок')) {
    return 'chill';
  }

  return 'neutral';
}
