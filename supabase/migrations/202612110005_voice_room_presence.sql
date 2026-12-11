-- Voice room presence counts — 2026-12-11
CREATE TABLE IF NOT EXISTS public.voice_room_participants (
  room_id TEXT NOT NULL REFERENCES public.voice_rooms(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id, user_id)
);
ALTER TABLE public.voice_room_participants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.voice_room_participants FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.sync_voice_room_participants_count()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_room TEXT;
BEGIN
  v_room := COALESCE(NEW.room_id, OLD.room_id);
  UPDATE public.voice_rooms
  SET participants_count = (
    SELECT count(*) FROM public.voice_room_participants WHERE room_id = v_room
  )
  WHERE id = v_room;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS sync_voice_room_participants_count ON public.voice_room_participants;
CREATE TRIGGER sync_voice_room_participants_count
  AFTER INSERT OR DELETE ON public.voice_room_participants
  FOR EACH ROW EXECUTE FUNCTION public.sync_voice_room_participants_count();

CREATE OR REPLACE FUNCTION public.join_voice_room(p_room_id TEXT)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_count INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  INSERT INTO public.voice_room_participants (room_id, user_id)
  VALUES (p_room_id, auth.uid())
  ON CONFLICT (room_id, user_id) DO NOTHING;
  SELECT count(*) INTO v_count FROM public.voice_room_participants WHERE room_id = p_room_id;
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.leave_voice_room(p_room_id TEXT)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_count INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  DELETE FROM public.voice_room_participants
  WHERE room_id = p_room_id AND user_id = auth.uid();
  SELECT count(*) INTO v_count FROM public.voice_room_participants WHERE room_id = p_room_id;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.join_voice_room(TEXT) FROM public, anon;
REVOKE ALL ON FUNCTION public.leave_voice_room(TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.join_voice_room(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_voice_room(TEXT) TO authenticated;
NOTIFY pgrst, 'reload schema';
