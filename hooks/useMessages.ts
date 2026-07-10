import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';

export interface Message {
  id: string;
  chat_id: string;
  user_id: string;
  text: string;
  media_url: string | null;
  is_read: boolean;
  created_at: string;
}

export function useMessages(chatId: string) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const user = useAuthStore((state) => state.user);

  useEffect(() => {
    if (!chatId || !user) return;

    // 1. Initial Load of Messages
    const fetchMessages = async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from('messages')
        .select('*')
        .eq('chat_id', chatId)
        .order('created_at', { ascending: true }); // old to new

      if (error) {
        if (__DEV__) console.error('Error fetching messages:', error);
      } else {
        setMessages(data as Message[]);
      }
      setLoading(false);
    };

    fetchMessages();

    // 2. Setup Realtime Subscription
    const messageChannel = supabase
      .channel(`chat:${chatId}`)
      .on(
        'postgres_changes',
        {
          event: '*', // Listen to INSERT, UPDATE, DELETE
          schema: 'public',
          table: 'messages',
          filter: `chat_id=eq.${chatId}`,
        },
        (payload) => {
          if (__DEV__) console.log('Realtime Message:', payload);
          
          if (payload.eventType === 'INSERT') {
            const newMessage = payload.new as Message;
            // Prevent duplicate message if optimistic UI already added it
            setMessages((prev) => {
              if (prev.find((m) => m.id === newMessage.id)) return prev;
              return [...prev, newMessage];
            });
          } 
          else if (payload.eventType === 'UPDATE') {
            setMessages((prev) =>
              prev.map((m) => (m.id === payload.new.id ? (payload.new as Message) : m))
            );
          } 
          else if (payload.eventType === 'DELETE') {
            setMessages((prev) => prev.filter((m) => m.id !== payload.old.id));
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(messageChannel);
    };
  }, [chatId, user]);

  // 3. Send Message with Optimistic UI
  const sendMessage = async (text: string, mediaUrl: string | null = null) => {
    if (!user || !chatId) return;

    // Temporary optimistic ID (using Date + random string)
    const tempId = `temp-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    
    const optimisticMessage: Message = {
      id: tempId,
      chat_id: chatId,
      user_id: user.id,
      text: text,
      media_url: mediaUrl,
      is_read: false,
      created_at: new Date().toISOString(),
    };

    // Update UI immediately
    setMessages((prev) => [...prev, optimisticMessage]);

    // Send to Supabase
    const { data, error } = await supabase
      .from('messages')
      .insert({
        chat_id: chatId,
        user_id: user.id,
        text: text,
        media_url: mediaUrl,
        is_read: false
      })
      .select()
      .single();

    if (error) {
      if (__DEV__) console.error('Error sending message:', error);
      // Rollback optimistic message
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
    } else {
      // Replace optimistic tempId with real database ID
      setMessages((prev) =>
        prev.map((m) => (m.id === tempId ? (data as Message) : m))
      );
    }
  };

  return { messages, loading, sendMessage };
}
