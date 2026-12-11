-- ============================================================
-- Server-side message search — 2026-12-11
-- ============================================================
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS search_vector TSVECTOR;

CREATE OR REPLACE FUNCTION public.messages_update_search_vector()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.search_vector := to_tsvector('simple', COALESCE(NEW.content, ''));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS messages_search_vector ON public.messages;
CREATE TRIGGER messages_search_vector
  BEFORE INSERT OR UPDATE OF content ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.messages_update_search_vector();

UPDATE public.messages
SET search_vector = to_tsvector('simple', COALESCE(content, ''))
WHERE search_vector IS NULL;

CREATE INDEX IF NOT EXISTS messages_search_idx
  ON public.messages USING gin (search_vector);

CREATE OR REPLACE FUNCTION public.search_messages(
  p_query TEXT,
  p_chat_id UUID DEFAULT NULL,
  p_limit INTEGER DEFAULT 30
)
RETURNS TABLE (
  id UUID,
  chat_id UUID,
  sender_id UUID,
  content TEXT,
  type TEXT,
  created_at TIMESTAMPTZ,
  rank REAL
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH q AS (
    SELECT websearch_to_tsquery('simple', btrim(p_query)) AS tsq
  )
  SELECT
    m.id,
    m.chat_id,
    m.sender_id,
    m.content,
    m.type,
    m.created_at,
    ts_rank(m.search_vector, q.tsq) AS rank
  FROM public.messages m, q
  WHERE auth.uid() IS NOT NULL
    AND p_query IS NOT NULL
    AND length(btrim(p_query)) >= 2
    AND public.is_chat_member(m.chat_id, auth.uid())
    AND m.deleted_at IS NULL
    AND COALESCE(m.is_encrypted, false) = false
    AND (p_chat_id IS NULL OR m.chat_id = p_chat_id)
    AND (m.search_vector @@ q.tsq OR m.content ILIKE '%' || btrim(p_query) || '%')
  ORDER BY rank DESC, m.created_at DESC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 30), 50));
$$;

REVOKE ALL ON FUNCTION public.search_messages(TEXT, UUID, INTEGER) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.search_messages(TEXT, UUID, INTEGER) TO authenticated;

NOTIFY pgrst, 'reload schema';
