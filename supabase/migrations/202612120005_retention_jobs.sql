-- ============================================================
-- 202612120005_retention_jobs.sql — Automated data-retention cleanup
-- Idempotent migration. Apply manually (Supabase SQL Editor / CLI).
--
-- Adds:
--   1. cleanup_expired_stories()        — stories 7 days past expiry
--   2. cleanup_old_reports()            — resolved/dismissed reports > 1 year
--   3. cleanup_old_audit_log()          — workspace audit rows > 1 year
--   4. cleanup_old_scheduled_posts()    — sent/canceled posts > 90 days
--   5. pg_cron job 'retention-cleanup' daily at 03:30 UTC
--
-- Retention windows below are POLICY DEFAULTS, not legal requirements.
-- They must be reviewed by qualified counsel for every launch market and
-- aligned with the Privacy Policy / Data Retention Schedule before launch.
-- Legal holds and regulator/law-enforcement preservation requests override
-- these defaults: pause or exclude affected rows before relying on cleanup.
--
-- story_views rows are removed by the story_id ON DELETE CASCADE foreign
-- key, so no separate cleanup function is needed.
--
-- All functions are SECURITY DEFINER and executable only by service_role
-- (and the pg_cron job owner). Clients cannot invoke them.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Stories: delete rows more than 7 days past their 24-hour expiry.
--    The 7-day grace window keeps recently expired stories available for
--    owner-side cleanup/abuse review; story_views cascade with the story.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cleanup_expired_stories()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted INTEGER := 0;
BEGIN
  DELETE FROM public.stories
  WHERE expires_at < now() - INTERVAL '7 days';

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

COMMENT ON FUNCTION public.cleanup_expired_stories() IS
  'Deletes stories more than 7 days past expiry (story_views cascade). 7-day grace window is a policy default and must be reviewed by counsel.';

-- ------------------------------------------------------------
-- 2. Reports: delete closed reports (resolved/dismissed) older than 1 year.
--    Open and reviewing reports are never touched so the moderation queue
--    and any evidence needed for appeals/law-enforcement stay intact.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cleanup_old_reports()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted INTEGER := 0;
BEGIN
  DELETE FROM public.user_reports
  WHERE status IN ('resolved', 'dismissed')
    AND created_at < now() - INTERVAL '365 days';

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

COMMENT ON FUNCTION public.cleanup_old_reports() IS
  'Deletes resolved/dismissed user_reports older than 365 days; open/reviewing reports are preserved. Window is a policy default and must be reviewed by counsel.';

-- ------------------------------------------------------------
-- 3. Workspace audit log: keep 1 year of membership/role/rename history.
--    Workspace deletion already cascades; this only trims age.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cleanup_old_audit_log()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted INTEGER := 0;
BEGIN
  DELETE FROM public.workspace_audit_log
  WHERE created_at < now() - INTERVAL '365 days';

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

COMMENT ON FUNCTION public.cleanup_old_audit_log() IS
  'Deletes workspace_audit_log rows older than 365 days. Window is a policy default and must be reviewed by counsel.';

-- ------------------------------------------------------------
-- 4. Scheduled channel posts: delete finished rows (sent/canceled) after
--    90 days. Pending posts are never deleted, even if overdue, so an
--    outage cannot silently drop the author's queue.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cleanup_old_scheduled_posts()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted INTEGER := 0;
BEGIN
  DELETE FROM public.scheduled_channel_posts
  WHERE status IN ('sent', 'canceled')
    AND created_at < now() - INTERVAL '90 days';

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

COMMENT ON FUNCTION public.cleanup_old_scheduled_posts() IS
  'Deletes sent/canceled scheduled_channel_posts older than 90 days; pending posts are preserved. Window is a policy default and must be reviewed by counsel.';

-- ------------------------------------------------------------
-- 5. Permissions: cron/service only. The SECURITY DEFINER owner bypasses
--    RLS; no client role may execute these bulk deletes.
-- ------------------------------------------------------------
REVOKE ALL ON FUNCTION public.cleanup_expired_stories() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cleanup_old_reports() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cleanup_old_audit_log() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cleanup_old_scheduled_posts() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.cleanup_expired_stories() TO service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_old_reports() TO service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_old_audit_log() TO service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_old_scheduled_posts() TO service_role;

-- ------------------------------------------------------------
-- 6. pg_cron schedule (optional): daily 03:30 UTC.
--    Unschedule any prior 'retention-cleanup' job first so reapplying this
--    migration never creates duplicates. The single statement calls all
--    four cleanups; if one fails, the whole run rolls back and the next
--    daily run retries. Supabase pg_cron runs in UTC.
-- ------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
     AND to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN
    BEGIN
      EXECUTE $sql$
        SELECT cron.unschedule(jobid)
        FROM cron.job
        WHERE jobname = 'retention-cleanup'
      $sql$;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE NOTICE 'Could not unschedule previous retention job: %', SQLERRM;
    END;

    BEGIN
      EXECUTE $sql$
        SELECT cron.schedule(
          'retention-cleanup',
          '30 3 * * *',
          'SELECT public.cleanup_expired_stories(), public.cleanup_old_reports(), public.cleanup_old_audit_log(), public.cleanup_old_scheduled_posts()'
        )
      $sql$;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE NOTICE 'Could not schedule retention-cleanup: %', SQLERRM;
    END;
  ELSE
    RAISE NOTICE 'pg_cron is not installed; retention cleanup is not scheduled. Enable pg_cron and re-run this migration';
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- Verification (run manually after applying):
--   SELECT jobid, jobname, schedule, command, active
--   FROM cron.job WHERE jobname = 'retention-cleanup';
--   SELECT public.cleanup_expired_stories();       -- returns deleted count
--   SELECT public.cleanup_old_reports();
--   SELECT public.cleanup_old_audit_log();
--   SELECT public.cleanup_old_scheduled_posts();
--   -- confirm no client role can execute:
--   SELECT has_function_privilege('authenticated',
--     'public.cleanup_expired_stories()', 'EXECUTE');  -- false
--   -- job history:
--   SELECT * FROM cron.job_run_details
--   WHERE jobid = (SELECT jobid FROM cron.job WHERE jobname = 'retention-cleanup')
--   ORDER BY start_time DESC LIMIT 10;
-- ============================================================
