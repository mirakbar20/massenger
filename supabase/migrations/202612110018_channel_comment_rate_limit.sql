-- Channel comment rate limit — 2026-12-11
CREATE OR REPLACE FUNCTION public.enforce_channel_comment_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  per_minute INTEGER;
  per_day INTEGER;
BEGIN
  IF auth.uid() IS NULL OR NEW.author_id <> auth.uid() THEN
    RETURN NEW;
  END IF;

  SELECT count(*) INTO per_minute
  FROM public.channel_comments
  WHERE author_id = NEW.author_id
    AND created_at > now() - interval '1 minute';
  IF per_minute >= 30 THEN
    RAISE EXCEPTION 'Rate limit exceeded: too many comments per minute';
  END IF;

  SELECT count(*) INTO per_day
  FROM public.channel_comments
  WHERE author_id = NEW.author_id
    AND created_at > now() - interval '1 day';
  IF per_day >= 500 THEN
    RAISE EXCEPTION 'Rate limit exceeded: too many comments per day';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_channel_comment_rate_limit ON public.channel_comments;
CREATE TRIGGER enforce_channel_comment_rate_limit
  BEFORE INSERT ON public.channel_comments
  FOR EACH ROW EXECUTE FUNCTION public.enforce_channel_comment_rate_limit();

NOTIFY pgrst, 'reload schema';
