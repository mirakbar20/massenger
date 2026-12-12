-- ============================================================
-- 202612120004_scheduled_channel_posts.sql — Scheduled channel posts
-- Idempotent migration. Apply manually (Supabase SQL Editor / CLI).
--
-- Adds:
--   1. public.scheduled_channel_posts (admin-authored text posts)
--   2. RLS: channel admins only, channels only
--   3. publish_due_scheduled_posts(): SECURITY DEFINER publisher that
--      inserts due posts into public.messages as their original author
--   4. pg_cron job (when pg_cron is available) running every minute
-- ============================================================

-- ------------------------------------------------------------
-- 1. Table
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.scheduled_channel_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id UUID NOT NULL REFERENCES public.chats(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  publish_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  sent_message_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT scheduled_channel_posts_content_length_check
    CHECK (char_length(content) BETWEEN 1 AND 4000),
  CONSTRAINT scheduled_channel_posts_status_check
    CHECK (status IN ('pending', 'sent', 'canceled'))
);

CREATE INDEX IF NOT EXISTS scheduled_channel_posts_due_idx
  ON public.scheduled_channel_posts (status, publish_at);

CREATE INDEX IF NOT EXISTS scheduled_channel_posts_chat_publish_idx
  ON public.scheduled_channel_posts (chat_id, publish_at);

-- ------------------------------------------------------------
-- 2. Client-side update guard
--    Keep identity fields immutable and prevent a client from
--    reopening a sent/canceled post (which would publish it twice).
--    The pg_cron publisher runs without a JWT (auth.uid() IS NULL) and
--    is allowed to perform the pending -> sent transition.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.scheduled_channel_posts_before_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.chat_id IS DISTINCT FROM OLD.chat_id
       OR NEW.author_id IS DISTINCT FROM OLD.author_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.sent_message_id IS DISTINCT FROM OLD.sent_message_id THEN
      RAISE EXCEPTION 'Scheduled post identity fields are immutable'
        USING ERRCODE = '42501';
    END IF;

    IF OLD.status IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'Only pending scheduled posts can be changed'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.status NOT IN ('pending', 'canceled') THEN
      RAISE EXCEPTION 'Clients may only cancel a pending scheduled post'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  NEW.updated_at := timezone('utc'::text, now());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS scheduled_channel_posts_before_update ON public.scheduled_channel_posts;
CREATE TRIGGER scheduled_channel_posts_before_update
  BEFORE UPDATE ON public.scheduled_channel_posts
  FOR EACH ROW EXECUTE FUNCTION public.scheduled_channel_posts_before_update();

-- ------------------------------------------------------------
-- 3. RLS: only admins of an actual channel can touch its schedule
-- ------------------------------------------------------------
ALTER TABLE public.scheduled_channel_posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Channel admins can view scheduled posts" ON public.scheduled_channel_posts;
CREATE POLICY "Channel admins can view scheduled posts" ON public.scheduled_channel_posts
  FOR SELECT TO authenticated
  USING (
    public.is_chat_admin(chat_id, auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.chats c
      WHERE c.id = scheduled_channel_posts.chat_id
        AND c.type::text = 'channel'
    )
  );

DROP POLICY IF EXISTS "Channel admins can schedule posts" ON public.scheduled_channel_posts;
CREATE POLICY "Channel admins can schedule posts" ON public.scheduled_channel_posts
  FOR INSERT TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND status = 'pending'
    AND sent_message_id IS NULL
    AND public.is_chat_admin(chat_id, auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.chats c
      WHERE c.id = scheduled_channel_posts.chat_id
        AND c.type::text = 'channel'
    )
  );

DROP POLICY IF EXISTS "Channel admins can update scheduled posts" ON public.scheduled_channel_posts;
CREATE POLICY "Channel admins can update scheduled posts" ON public.scheduled_channel_posts
  FOR UPDATE TO authenticated
  USING (
    public.is_chat_admin(chat_id, auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.chats c
      WHERE c.id = scheduled_channel_posts.chat_id
        AND c.type::text = 'channel'
    )
  )
  WITH CHECK (
    status IN ('pending', 'canceled')
    AND public.is_chat_admin(chat_id, auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.chats c
      WHERE c.id = scheduled_channel_posts.chat_id
        AND c.type::text = 'channel'
    )
  );

DROP POLICY IF EXISTS "Channel admins can delete scheduled posts" ON public.scheduled_channel_posts;
CREATE POLICY "Channel admins can delete scheduled posts" ON public.scheduled_channel_posts
  FOR DELETE TO authenticated
  USING (
    public.is_chat_admin(chat_id, auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.chats c
      WHERE c.id = scheduled_channel_posts.chat_id
        AND c.type::text = 'channel'
    )
  );

REVOKE ALL ON TABLE public.scheduled_channel_posts FROM PUBLIC;
REVOKE ALL ON TABLE public.scheduled_channel_posts FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.scheduled_channel_posts TO authenticated;

-- ------------------------------------------------------------
-- 4. Publisher
--    Runs as the function owner (postgres under pg_cron), so RLS and
--    the auth.uid()-driven channel send trigger are bypassed; messages
--    are still attributed to the original author_id. Invalid rows are
--    filtered out before LIMIT so they cannot block the queue.
--    A per-row exception block rolls back only the failed post and
--    leaves it pending for a later retry.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.publish_due_scheduled_posts()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_post RECORD;
  v_message_id UUID;
  v_published INTEGER := 0;
BEGIN
  FOR v_post IN
    SELECT s.id, s.chat_id, s.author_id, s.content, s.publish_at
    FROM public.scheduled_channel_posts s
    JOIN public.chats c
      ON c.id = s.chat_id
     AND c.type::text = 'channel'
    JOIN public.chat_participants cp
      ON cp.chat_id = s.chat_id
     AND cp.user_id = s.author_id
    WHERE s.status = 'pending'
      AND s.publish_at <= now()
      AND (
        lower(COALESCE(c.settings->>'onlyAdminsCanSend', 'false')) <> 'true'
        OR cp.role::text IN ('admin', 'owner')
      )
    ORDER BY s.publish_at ASC, s.id ASC
    LIMIT 50
    FOR UPDATE OF s SKIP LOCKED
  LOOP
    BEGIN
      INSERT INTO public.messages (
        chat_id,
        sender_id,
        content,
        type,
        status,
        created_at
      )
      VALUES (
        v_post.chat_id,
        v_post.author_id,
        v_post.content,
        'text',
        'sent',
        timezone('utc'::text, now())
      )
      RETURNING id INTO v_message_id;

      UPDATE public.scheduled_channel_posts
      SET status = 'sent',
          sent_message_id = v_message_id,
          updated_at = timezone('utc'::text, now())
      WHERE id = v_post.id
        AND status = 'pending';

      v_published := v_published + 1;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE WARNING 'publish_due_scheduled_posts: post % failed: %',
          v_post.id, SQLERRM;
    END;
  END LOOP;

  RETURN v_published;
END;
$$;

REVOKE ALL ON FUNCTION public.publish_due_scheduled_posts() FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- 5. pg_cron schedule (optional)
-- ------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
     AND to_regprocedure('cron.schedule(text,text,text)') IS NOT NULL THEN
    BEGIN
      EXECUTE $sql$
        SELECT cron.unschedule(jobid)
        FROM cron.job
        WHERE jobname = 'publish-scheduled-channel-posts'
      $sql$;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE NOTICE 'Could not unschedule previous scheduled-post job: %', SQLERRM;
    END;

    BEGIN
      EXECUTE $sql$
        SELECT cron.schedule(
          'publish-scheduled-channel-posts',
          '* * * * *',
          'select public.publish_due_scheduled_posts()'
        )
      $sql$;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE NOTICE 'Could not schedule publish-scheduled-channel-posts: %', SQLERRM;
    END;
  ELSE
    RAISE NOTICE 'pg_cron is not installed; scheduled channel posts will not publish until it is enabled and the job is created';
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- Verification (run manually after applying):
--   SELECT * FROM public.scheduled_channel_posts ORDER BY publish_at LIMIT 20;
--   SELECT jobid, jobname, schedule, command, active
--   FROM cron.job WHERE jobname = 'publish-scheduled-channel-posts';
--   SELECT public.publish_due_scheduled_posts();
-- ============================================================
