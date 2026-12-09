import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface AIMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

interface AIAssistantState {
  messages: AIMessage[];
  addMessage: (sender: 'user' | 'assistant', text: string) => void;
  clearMessages: () => void;
}

// Cap persisted history so it can't grow without bound (memory + AsyncStorage).
const MAX_MESSAGES = 100;

const WELCOME_MESSAGE: AIMessage = {
  id: 'm-init',
  sender: 'assistant',
  text: 'Привет! Я Tess — твой персональный AI ассистент. Я могу помочь тебе проанализировать проект, управлять задачами, проверять риски безопасности или создавать автоматизации. Выбери быструю команду ниже или задай мне любой вопрос.',
  timestamp: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
};

export const useAIAssistantStore = create<AIAssistantState>()(
  persist(
    (set) => ({
      messages: [WELCOME_MESSAGE],

      addMessage: (sender, text) => set((state) => {
        const next = [
          ...state.messages,
          {
            id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            sender,
            text,
            timestamp: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
          },
        ];
        return { messages: next.length > MAX_MESSAGES ? next.slice(-MAX_MESSAGES) : next };
      }),

      clearMessages: () => set({ messages: [WELCOME_MESSAGE] }),
    }),
    {
      name: 'ai-assistant-storage',
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);
