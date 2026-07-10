// Google Translate API

export async function translateText(text: string, targetLanguage: string = 'ru'): Promise<string> {
  const apiKey = process.env.EXPO_PUBLIC_GOOGLE_API_KEY;
  
  if (!apiKey) {
    throw new Error('Google API key not configured');
  }
  
  try {
    const response = await fetch(
      `https://translation.googleapis.com/language/translate/v2?key=${apiKey}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          q: text,
          target: targetLanguage,
        }),
      }
    );
    const data = await response.json();
    
    if (data && data.data && data.data.translations && data.data.translations[0]) {
      return data.data.translations[0].translatedText;
    }
  } catch (error) {
    if (__DEV__) console.error('Google Translate API error:', error);
  }

  throw new Error('Translation failed');
}
