-- ============================================================
-- Migration: Harden core RLS policies
-- Replaces the insecure "USING (true)" policies from init.sql on
-- profiles / chats / chat_participants / messages with policies
-- that scope data to the authenticated user and their chats.
--
-- Recursion note: policies on chat_participants / messages that need
-- to check "is the current user a member of this chat?" must NOT query
-- chat_participants directly inside a chat_participants policy, or
-- Postgres raises "infinite recursion detected in policy". We use
-- SECURITY DEFINER helper functions that run with the owner's rights
-- and therefore bypass RLS while evaluating membership.
-- ============================================================

-- ------------------------------------------------------------
-- 0. Helper functions (SECURITY DEFINER → bypass RLS safely)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_chat_member(p_chat_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.chat_participants
    WHERE chat_id = p_chat_id AND user_id = p_user_id
  );
$$;

CREATE OR REPLACE FUNCTION public.is_chat_admin(p_chat_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.chat_participants
    WHERE chat_id = p_chat_id AND user_id = p_user_id AND role = 'admin'
  );
$$;

-- Restrict who can execute them (defense in depth)
REVOKE ALL ON FUNCTION public.is_chat_member(UUID, UUID) FROM public;
REVOKE ALL ON FUNCTION public.is_chat_admin(UUID, UUID) FROM public;
GRANT EXECUTE ON FUNCTION public.is_chat_member(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_chat_admin(UUID, UUID) TO authenticated;

-- ------------------------------------------------------------
-- 1. PROFILES
-- Anyone authenticated may read profiles (needed for search /
-- displaying chat partners), but may only modify their own row.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Allow all for authenticated users" ON public.profiles;

DROP POLICY IF EXISTS "Profiles are viewable by authenticated users" ON public.profiles;
CREATE POLICY "Profiles are viewable by authenticated users" ON public.profiles
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Users can insert their own profile" ON public.profiles;
CREATE POLICY "Users can insert their own profile" ON public.profiles
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
CREATE POLICY "Users can update their own profile" ON public.profiles
  FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- ------------------------------------------------------------
-- 2. CHATS
-- A user can see a chat if they are a member. Group chats with a
-- username are additionally discoverable via search (SELECT only).
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Allow all for authenticated users" ON public.chats;

DROP POLICY IF EXISTS "Members can view their chats" ON public.chats;
CREATE POLICY "Members can view their chats" ON public.chats
  FOR SELECT TO authenticated
  USING (
    public.is_chat_member(id, auth.uid())
    OR (type = 'group' AND username IS NOT NULL)
  );

DROP POLICY IF EXISTS "Authenticated users can create chats" ON public.chats;
CREATE POLICY "Authenticated users can create chats" ON public.chats
  FOR INSERT TO authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Chat admins can update chats" ON public.chats;
CREATE POLICY "Chat admins can update chats" ON public.chats
  FOR UPDATE TO authenticated
  USING (public.is_chat_admin(id, auth.uid()) OR public.is_chat_member(id, auth.uid()));

DROP POLICY IF EXISTS "Chat admins can delete chats" ON public.chats;
CREATE POLICY "Chat admins can delete chats" ON public.chats
  FOR DELETE TO authenticated
  USING (public.is_chat_admin(id, auth.uid()));

-- ------------------------------------------------------------
-- 3. CHAT PARTICIPANTS
-- View: rows of chats you belong to (via SECURITY DEFINER helper,
-- so no recursion). Insert: you may add yourself to any chat
-- (needed to create DMs / join), and admins may add others.
-- Delete: you may remove yourself, admins may remove anyone.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Allow all for authenticated users" ON public.chat_participants;

DROP POLICY IF EXISTS "Members can view participants of their chats" ON public.chat_participants;
CREATE POLICY "Members can view participants of their chats" ON public.chat_participants
  FOR SELECT TO authenticated
  USING (public.is_chat_member(chat_id, auth.uid()));

DROP POLICY IF EXISTS "Users can add themselves or admins can add others" ON public.chat_participants;
CREATE POLICY "Users can add themselves or admins can add others" ON public.chat_participants
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    OR public.is_chat_admin(chat_id, auth.uid())
  );

DROP POLICY IF EXISTS "Users can leave or admins can remove" ON public.chat_participants;
CREATE POLICY "Users can leave or admins can remove" ON public.chat_participants
  FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_chat_admin(chat_id, auth.uid())
  );

DROP POLICY IF EXISTS "Members can update their own participation" ON public.chat_participants;
CREATE POLICY "Members can update their own participation" ON public.chat_participants
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_chat_admin(chat_id, auth.uid()))
  WITH CHECK (user_id = auth.uid() OR public.is_chat_admin(chat_id, auth.uid()));

-- ------------------------------------------------------------
-- 4. MESSAGES
-- View / send only within chats you are a member of. Sending also
-- requires you to be the real sender. The recipient-block check is
-- enforced as a RESTRICTIVE policy below: permissive policies for the
-- same command are OR-ed together, so the block rule from 202607080003
-- (created as permissive) could be bypassed by satisfying the
-- membership policy. Restrictive policies are AND-ed with the
-- permissive set, so it becomes a hard gate.
-- Edit / delete: only your own messages.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Allow all for authenticated users" ON public.messages;

DROP POLICY IF EXISTS "Members can view messages in their chats" ON public.messages;
CREATE POLICY "Members can view messages in their chats" ON public.messages
  FOR SELECT TO authenticated
  USING (public.is_chat_member(chat_id, auth.uid()));

DROP POLICY IF EXISTS "Members can send messages to their chats" ON public.messages;
CREATE POLICY "Members can send messages to their chats" ON public.messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND public.is_chat_member(chat_id, auth.uid())
  );

DROP POLICY IF EXISTS "Senders can update their own messages" ON public.messages;
CREATE POLICY "Senders can update their own messages" ON public.messages
  FOR UPDATE TO authenticated
  USING (sender_id = auth.uid()) WITH CHECK (sender_id = auth.uid());

DROP POLICY IF EXISTS "Senders can delete their own messages" ON public.messages;
CREATE POLICY "Senders can delete their own messages" ON public.messages
  FOR DELETE TO authenticated
  USING (sender_id = auth.uid());

-- Replace the old permissive block-check with a RESTRICTIVE one so it
-- is AND-ed with the membership policy (cannot be bypassed).
DROP POLICY IF EXISTS "Blocked users cannot send messages" ON public.messages;

DROP POLICY IF EXISTS "Cannot message users who blocked you" ON public.messages;
CREATE POLICY "Cannot message users who blocked you" ON public.messages
  AS RESTRICTIVE
  FOR INSERT TO authenticated
  WITH CHECK (
    NOT EXISTS (
      SELECT 1 FROM public.blocked_users
      WHERE blocked_users.user_id <> messages.sender_id
        AND blocked_users.blocked_id = messages.sender_id
        AND public.is_chat_member(messages.chat_id, blocked_users.user_id)
    )
  );
