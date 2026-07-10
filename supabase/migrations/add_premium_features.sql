-- Добавляем флаг подписки Premium
ALTER TABLE public.profiles 
ADD COLUMN is_premium BOOLEAN DEFAULT false;

-- Добавляем колонку для хранения настроек внешнего вида (кастомизации)
ALTER TABLE public.profiles 
ADD COLUMN ui_preferences JSONB DEFAULT '{}'::jsonb;

-- Пример того, как будут выглядеть ui_preferences:
-- {
--   "theme": "system",
--   "tintColor": "#22d3ee",
--   "bubbleStyle": "rounded",
--   "navTabs": ["/chats", "/calls", "/projects"]
-- }
