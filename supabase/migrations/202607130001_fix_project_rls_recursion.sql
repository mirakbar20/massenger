DROP POLICY IF EXISTS "members_select" ON public.project_members;
CREATE POLICY "members_select" ON public.project_members FOR SELECT USING (auth.role() = 'authenticated');
