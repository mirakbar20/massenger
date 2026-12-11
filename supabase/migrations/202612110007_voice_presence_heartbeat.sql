-- Voice-room presence heartbeat and stale-row cleanup — 2026-12-11
--
-- join_voice_room/leave_voice_room keep working unchanged. A connected client
-- now refreshes voice_room_participants.last_seen_at every 30 seconds through
-- heartbeat_voice_room(); rows whose heartbeat is older than 90 seconds are
-- removed by cleanup_voice_room_presence(), which also repairs the cached
-- voice_rooms.participants_count after a crash that never called leave.
--
-- Idempotent. Run after 202612110005_voice_room_presence.sql.

ALTER TABLE public.voice_room_participants
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Supports the staleness delete without scanning the whole table per room.
CREATE INDEX IF NOT EXISTS voice_room_participants_last_seen_idx
  ON public.voice_room_participants (room_id, last_seen_at);

CREATE OR REPLACE FUNCTION public.heartbeat_voice_room(p_room_id TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- PK upsert: a repeated heartbeat never creates a second row.
  INSERT INTO public.voice_room_participants (room_id, user_id, last_seen_at)
  VALUES (p_room_id, auth.uid(), now())
  ON CONFLICT (room_id, user_id)
  DO UPDATE SET last_seen_at = now();

  SELECT count(*) INTO v_count
  FROM public.voice_room_participants
  WHERE room_id = p_room_id;

  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.cleanup_voice_room_presence(p_room_id TEXT)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- Crashed clients and killed apps never call leave_voice_room; drop their
  -- rows once the heartbeat has been silent longer than the client interval
  -- (30s) plus a safety margin.
  DELETE FROM public.voice_room_participants
  WHERE room_id = p_room_id
    AND last_seen_at < now() - interval '90 seconds';

  SELECT count(*) INTO v_count
  FROM public.voice_room_participants
  WHERE room_id = p_room_id;

  -- Recompute the cached directory counter from the remaining rows, so a
  -- count that drifted (or a room with only stale rows) is repaired.
  UPDATE public.voice_rooms
  SET participants_count = v_count
  WHERE id = p_room_id;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.heartbeat_voice_room(TEXT) FROM public, anon;
REVOKE ALL ON FUNCTION public.cleanup_voice_room_presence(TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.heartbeat_voice_room(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_voice_room_presence(TEXT) TO authenticated;

COMMENT ON FUNCTION public.heartbeat_voice_room(TEXT) IS
  'Refreshes the caller''s voice-room presence row (PK upsert) and returns the room count.';
COMMENT ON FUNCTION public.cleanup_voice_room_presence(TEXT) IS
  'Deletes presence rows older than 90 seconds in one room, repairs participants_count and returns the count.';

NOTIFY pgrst, 'reload schema';
