-- ============================================================
-- Baseline abuse protection — 2026-12-09
-- Generous per-user send/report limits. These are a safety net, not a
-- replacement for edge-function quotas or moderation.
-- ============================================================

CREATE INDEX IF NOT EXISTS messages_sender_created_idx
  ON public.messages (sender_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.enforce_message_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  per_minute INTEGER;
  per_day INTEGER;
BEGIN
  IF auth.uid() IS NULL OR NEW.sender_id <> auth.uid() THEN
    RETURN NEW;
  END IF;

  SELECT count(*) INTO per_minute
  FROM public.messages
  WHERE sender_id = NEW.sender_id
    AND created_at > now() - interval '1 minute';

  IF per_minute >= 60 THEN
    RAISE EXCEPTION 'Rate limit exceeded: too many messages per minute';
  END IF;

  SELECT count(*) INTO per_day
  FROM public.messages
  WHERE sender_id = NEW.sender_id
    AND created_at > now() - interval '1 day';

  IF per_day >= 1000 THEN
    RAISE EXCEPTION 'Rate limit exceeded: too many messages per day';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_message_rate_limit ON public.messages;
CREATE TRIGGER enforce_message_rate_limit
  BEFORE INSERT ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_message_rate_limit();

CREATE OR REPLACE FUNCTION public.enforce_report_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  per_day INTEGER;
BEGIN
  IF auth.uid() IS NULL OR NEW.reporter_id <> auth.uid() THEN
    RETURN NEW;
  END IF;

  SELECT count(*) INTO per_day
  FROM public.user_reports
  WHERE reporter_id = NEW.reporter_id
    AND created_at > now() - interval '1 day';

  IF per_day >= 20 THEN
    RAISE EXCEPTION 'Rate limit exceeded: too many reports per day';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_report_rate_limit ON public.user_reports;
CREATE TRIGGER enforce_report_rate_limit
  BEFORE INSERT ON public.user_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_report_rate_limit();

NOTIFY pgrst, 'reload schema';
