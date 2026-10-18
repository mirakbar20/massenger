-- ============================================================
-- 202610180005_fix_project_rls_recursion.sql
-- Чинит бесконечную рекурсию RLS между projects и project_members.
--
-- Симптом: Storage API отвечал 503 DatabaseInvalidObjectDefinition
-- (PostgreSQL 42P17 "infinite recursion detected in policy for
-- relation project_members") на upload/list/delete, потому что
-- политика storage.objects "project members read files" напрямую
-- читала projects и project_members под RLS.
--
-- Идемпотентно.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Безопасные SECURITY DEFINER-хелперы (владелец postgres
--    обходит RLS этих таблиц, поэтому цикла нет).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_project_owner(
  p_project_id uuid,
  p_user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    WHERE p.id = p_project_id
      AND p.owner_id = p_user_id
  );
$$;

REVOKE ALL ON FUNCTION public.is_project_owner(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_project_owner(uuid, uuid) TO authenticated;

-- ------------------------------------------------------------
-- 2. projects SELECT: владелец или участник (через definer-функцию).
-- ------------------------------------------------------------
DROP POLICY IF EXISTS projects_select ON public.projects;
CREATE POLICY projects_select
  ON public.projects
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = owner_id
    OR public.is_project_member(id::text, auth.uid())
  );

-- ------------------------------------------------------------
-- 3. project_members SELECT: сам участник или владелец проекта
--    (через definer-функцию, без чтения projects под RLS).
-- ------------------------------------------------------------
DROP POLICY IF EXISTS project_members_select ON public.project_members;
CREATE POLICY project_members_select
  ON public.project_members
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_project_owner(project_id, auth.uid())
  );

-- ------------------------------------------------------------
-- 4. storage.objects: удаляем дублирующую сломанную политику.
--    Доступ к файлам project-files остаётся через
--    "project files read members" (is_project_member).
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "project members read files" ON storage.objects;

-- ============================================================
-- Проверка:
--   SELECT count(*) FROM storage.objects;  -- под authenticated
-- ============================================================
