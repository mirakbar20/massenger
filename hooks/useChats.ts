import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';

export interface Chat {
  id: string;
  type: 'private' | 'group';
  name: string | null;
  avatar_url: string | null;
  created_at: string;
  lastMessage?: { text: string; created_at: string; is_read: boolean };
}

export function useChats() {
  const [chats, setChats] = useState<Chat[]>([]);
  const [loading, setLoading] = useState(true);
  const user = useAuthStore((state) => state.user);

  useEffect(() => {
    if (!user) return;

    // 1. Initial Load of Chats
    const fetchChats = async () => {
      setLoading(true);
      
      // Fetch chats where the current user is a participant
      const { data, error } = await supabase
        .from('chat_participants')
        .select(`
          chat_id,
          chats (
            id,
            type,
            name,
            avatar_url,
            created_at
          )
        `)
        .eq('user_id', user.id);

      if (error) {
        if (__DEV__) console.error('Error fetching chats:', error);
        setLoading(false);
        return;
      }

      // Map to chat objects
      const chatList = data.map((row: any) => row.chats as Chat);
      setChats(chatList);
      setLoading(false);
      
      // TODO: Load last messages for each chat in a separate query or an RPC function
    };

    fetchChats();

    // 2. Setup Realtime Subscription
    // We subscribe to changes on the chats table AND chat_participants table
    const chatChannel = supabase
      .channel('public:chats')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'chats' },
        (payload) => {
          if (__DEV__) console.log('Chat changed:', payload);
          // Handle inserts/updates (e.g. group name changed)
          fetchChats(); // A simple reload strategy, can be optimized
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_participants', filter: `user_id=eq.${user.id}` },
        (payload) => {
          if (__DEV__) console.log('Added to new chat:', payload);
          fetchChats();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(chatChannel);
    };
  }, [user]);

  return { chats, loading };
}
