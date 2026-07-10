DROP POLICY IF EXISTS "members_select" ON public.project_members;
DROP POLICY IF EXISTS "members_all" ON public.project_members;

CREATE POLICY "members_select" ON public.project_members FOR SELECT USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.projects WHERE id = project_members.project_id AND owner_id = auth.uid()));

CREATE POLICY "members_insert" ON public.project_members FOR INSERT WITH CHECK (EXISTS (SELECT 1 FROM public.projects WHERE id = project_members.project_id AND owner_id = auth.uid()));

CREATE POLICY "members_delete" ON public.project_members FOR DELETE USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.projects WHERE id = project_members.project_id AND owner_id = auth.uid()));
