-- ============================================================
-- Supabase Migration: Chrono-messages (Капсулы времени)
-- ============================================================

-- Обновление Messages для поддержки отложенных "заблокированных" сообщений
ALTER TABLE public.messages
ADD COLUMN IF NOT EXISTS unlock_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
ADD COLUMN IF NOT EXISTS is_locked BOOLEAN DEFAULT false;
