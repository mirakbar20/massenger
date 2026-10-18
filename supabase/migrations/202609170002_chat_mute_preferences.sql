-- Personal notification preference for each chat participant.
-- It is intentionally stored on the membership row so muting one chat
-- never changes the notification state for other members.

ALTER TABLE public.chat_participants
  ADD COLUMN IF NOT EXISTS is_muted BOOLEAN NOT NULL DEFAULT false;
