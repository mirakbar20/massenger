import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import * as Localization from 'expo-localization';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import en from '../locales/en.json';
import ru from '../locales/ru.json';
import es from '../locales/es.json';
import fr from '../locales/fr.json';
import de from '../locales/de.json';
import zh from '../locales/zh.json';
import ar from '../locales/ar.json';
import hi from '../locales/hi.json';

const resources = {
  en: { translation: en },
  ru: { translation: ru },
  es: { translation: es },
  fr: { translation: fr },
  de: { translation: de },
  zh: { translation: zh },
  ar: { translation: ar },
  hi: { translation: hi },
};

const initI18n = async () => {
  let savedLanguage = 'en';
  
  try {
    if (Platform.OS !== 'web' || typeof window !== 'undefined') {
      const stored = await AsyncStorage.getItem('user-language');
      if (stored) {
        savedLanguage = stored;
      } else {
        const deviceLocales = Localization.getLocales();
        savedLanguage = deviceLocales[0]?.languageCode === 'ru' ? 'ru' : 'en';
      }
    }
  } catch (e) {
    console.log('AsyncStorage not available during SSR');
  }

  i18n
    .use(initReactI18next)
    .init({
      resources,
      lng: savedLanguage,
      fallbackLng: 'en',
      interpolation: {
        escapeValue: false, // react already safes from xss
      },
    });
};

initI18n();

export default i18n;
