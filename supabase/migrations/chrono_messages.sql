-- ============================================================
-- Supabase Migration: Chrono-messages (Капсулы времени)
-- ============================================================

-- Обновление Messages для поддержки отложенных "заблокированных" сообщений
ALTER TABLE public.messages
ADD COLUMN unlock_at TIMESTAMP WITH TIME ZONE DEFAULT NULL,
ADD COLUMN is_locked BOOLEAN DEFAULT false;
