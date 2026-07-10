import { create } from 'zustand';
import * as Crypto from 'expo-crypto';
import { supabase } from '@/lib/supabase';
import type { Bot, BotCommand } from '@/types';

interface BotState {
  bots: Bot[];
  isLoading: boolean;
  fetchBots: () => Promise<void>;
  createBot: (input: { name: string; username: string; description?: string }) => Promise<Bot | null>;
  addCommand: (botId: string, command: string, description: string, response: string) => Promise<void>;
}

const normalizeUsername = (value: string) => {
  const clean = value.trim().replace(/^@/, '').toLowerCase();
  return clean.endsWith('bot') ? clean : `${clean}bot`;
};

const mapBot = (row: any): Bot => ({
  id: row.id,
  name: row.name,
  username: row.username,
  description: row.description || '',
  token: row.token,
  avatarUrl: row.avatar_url,
  creatorId: row.creator_id,
  createdAt: row.created_at,
  commands: (row.bot_commands || []).map((command: any): BotCommand => ({
    id: command.id,
    botId: command.bot_id,
    command: command.command,
    description: command.description || '',
    response: command.response || '',
    createdAt: command.created_at,
  })),
});

export const useBotStore = create<BotState>((set, get) => ({
  bots: [],
  isLoading: false,

  fetchBots: async () => {
    set({ isLoading: true });
    try {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) {
        set({ bots: [], isLoading: false });
        return;
      }

      const { data, error } = await supabase
        .from('bots')
        .select('*, bot_commands(*)')
        .eq('creator_id', userData.user.id)
        .order('created_at', { ascending: false });

      if (error) throw error;
      set({ bots: (data || []).map(mapBot), isLoading: false });
    } catch (error) {
      console.warn('[Bots] Failed to fetch bots:', error);
      set({ isLoading: false });
    }
  },

  createBot: async ({ name, username, description }) => {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return null;

    const botUsername = normalizeUsername(username);
    const randomBytes = await Crypto.getRandomBytesAsync(24);
    const randomPart = Array.from(randomBytes).map((byte) => byte.toString(16).padStart(2, '0')).join('');
    const token = `bot_${randomPart}_${Date.now().toString(36)}`;

    const optimisticBot: Bot = {
      id: `local-${Date.now()}`,
      name: name.trim(),
      username: botUsername,
      description: description?.trim() || '',
      token,
      creatorId: userData.user.id,
      createdAt: new Date().toISOString(),
      commands: [],
    };

    set((state) => ({ bots: [optimisticBot, ...state.bots] }));

    try {
      const { data, error } = await supabase
        .from('bots')
        .insert({
          name: optimisticBot.name,
          username: botUsername,
          description: optimisticBot.description,
          token,
          creator_id: userData.user.id,
        })
        .select('*, bot_commands(*)')
        .single();

      if (error) throw error;

      const created = mapBot(data);
      set((state) => ({
        bots: state.bots.map((bot) => bot.id === optimisticBot.id ? created : bot),
      }));
      return created;
    } catch (error) {
      console.error('[Bots] Failed to create bot:', error);
      set((state) => ({ bots: state.bots.filter((bot) => bot.id !== optimisticBot.id) }));
      return null;
    }
  },

  addCommand: async (botId, command, description, response) => {
    const cleanCommand = command.trim().replace(/^\//, '').toLowerCase();
    if (!cleanCommand || !response.trim()) return;

    const localCommand: BotCommand = {
      id: `local-command-${Date.now()}`,
      botId,
      command: cleanCommand,
      description: description.trim(),
      response: response.trim(),
      createdAt: new Date().toISOString(),
    };

    set((state) => ({
      bots: state.bots.map((bot) => bot.id === botId ? { ...bot, commands: [...(bot.commands || []), localCommand] } : bot),
    }));

    if (botId.startsWith('local-')) return;

    try {
      const { data, error } = await supabase
        .from('bot_commands')
        .insert({
          bot_id: botId,
          command: cleanCommand,
          description: description.trim(),
          response: response.trim(),
        })
        .select()
        .single();

      if (error) throw error;

      set((state) => ({
        bots: state.bots.map((bot) => bot.id === botId ? {
          ...bot,
          commands: (bot.commands || []).map((item) => item.id === localCommand.id ? {
            id: data.id,
            botId: data.bot_id,
            command: data.command,
            description: data.description || '',
            response: data.response || '',
            createdAt: data.created_at,
          } : item),
        } : bot),
      }));
    } catch (error) {
      console.error('[Bots] Failed to add command:', error);
    }
  },
}));
