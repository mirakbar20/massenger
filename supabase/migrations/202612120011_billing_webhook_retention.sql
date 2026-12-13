-- ============================================================
-- 202612120011_billing_webhook_retention.sql
-- Stripe event IDs are only needed while Stripe may retry a delivery.
-- Keep 90 days and include the cleanup in the existing daily retention job.
-- ============================================================

CREATE OR REPLACE FUNCTION public.cleanup_old_billing_webhook_events()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted INTEGER := 0;
BEGIN
  DELETE FROM public.billing_webhook_events
  WHERE received_at < now() - INTERVAL '90 days';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_old_billing_webhook_events()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_old_billing_webhook_events()
  TO service_role;

SELECT cron.unschedule('retention-cleanup');
SELECT cron.schedule(
  'retention-cleanup',
  '30 3 * * *',
  $cron$
    SELECT public.cleanup_expired_stories(),
           public.cleanup_old_reports(),
           public.cleanup_old_audit_log(),
           public.cleanup_old_scheduled_posts(),
           public.cleanup_old_billing_webhook_events();
  $cron$
);

NOTIFY pgrst, 'reload schema';
