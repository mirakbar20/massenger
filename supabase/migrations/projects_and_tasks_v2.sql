-- ============================================================
-- PROJECTS & TASKS — Nexus Workspace
-- ============================================================

CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  subtitle TEXT DEFAULT '',
  accent TEXT DEFAULT '#22D3EE',
  owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.project_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT DEFAULT 'member',
  joined_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(project_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  color TEXT DEFAULT '#60A5FA',
  status TEXT DEFAULT 'Kanban',
  assigned_to UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.workflows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  trigger TEXT NOT NULL,
  action TEXT NOT NULL,
  enabled BOOLEAN DEFAULT true,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.feed_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  author_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  title TEXT,
  body TEXT,
  status TEXT,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feed_items ENABLE ROW LEVEL SECURITY;

-- Projects: owner can do everything, members can view
CREATE POLICY "projects_select" ON public.projects 
  FOR SELECT USING (
    auth.uid() = owner_id OR 
    EXISTS (SELECT 1 FROM public.project_members WHERE project_id = projects.id AND user_id = auth.uid())
  );
CREATE POLICY "projects_insert" ON public.projects FOR INSERT WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "projects_update" ON public.projects FOR UPDATE USING (auth.uid() = owner_id);
CREATE POLICY "projects_delete" ON public.projects FOR DELETE USING (auth.uid() = owner_id);

-- Project Members: owner can manage, users can view their own memberships
CREATE POLICY "members_select" ON public.project_members 
  FOR SELECT USING (
    user_id = auth.uid() OR 
    EXISTS (SELECT 1 FROM public.projects WHERE id = project_members.project_id AND owner_id = auth.uid())
  );
CREATE POLICY "members_insert" ON public.project_members 
  FOR INSERT WITH CHECK (
    EXISTS (SELECT 1 FROM public.projects WHERE id = project_members.project_id AND owner_id = auth.uid())
  );
CREATE POLICY "members_delete" ON public.project_members 
  FOR DELETE USING (
    user_id = auth.uid() OR 
    EXISTS (SELECT 1 FROM public.projects WHERE id = project_members.project_id AND owner_id = auth.uid())
  );

-- Tasks: accessible if you own or are member of the project
CREATE POLICY "tasks_select" ON public.tasks 
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.projects WHERE id = tasks.project_id AND owner_id = auth.uid()) OR 
    EXISTS (SELECT 1 FROM public.project_members WHERE project_id = tasks.project_id AND user_id = auth.uid())
  );
CREATE POLICY "tasks_insert" ON public.tasks 
  FOR INSERT WITH CHECK (
    EXISTS (SELECT 1 FROM public.projects WHERE id = tasks.project_id AND owner_id = auth.uid()) OR 
    EXISTS (SELECT 1 FROM public.project_members WHERE project_id = tasks.project_id AND user_id = auth.uid())
  );
CREATE POLICY "tasks_update" ON public.tasks 
  FOR UPDATE USING (
    EXISTS (SELECT 1 FROM public.projects WHERE id = tasks.project_id AND owner_id = auth.uid()) OR 
    EXISTS (SELECT 1 FROM public.project_members WHERE project_id = tasks.project_id AND user_id = auth.uid())
  );
CREATE POLICY "tasks_delete" ON public.tasks 
  FOR DELETE USING (
    EXISTS (SELECT 1 FROM public.projects WHERE id = tasks.project_id AND owner_id = auth.uid())
  );

-- Workflows
CREATE POLICY "workflows_select" ON public.workflows 
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.projects WHERE id = workflows.project_id AND owner_id = auth.uid()) OR 
    EXISTS (SELECT 1 FROM public.project_members WHERE project_id = workflows.project_id AND user_id = auth.uid())
  );
CREATE POLICY "workflows_all" ON public.workflows 
  FOR ALL USING (
    EXISTS (SELECT 1 FROM public.projects WHERE id = workflows.project_id AND owner_id = auth.uid())
  );

-- Feed items
CREATE POLICY "feed_select" ON public.feed_items 
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.projects WHERE id = feed_items.project_id AND owner_id = auth.uid()) OR 
    EXISTS (SELECT 1 FROM public.project_members WHERE project_id = feed_items.project_id AND user_id = auth.uid())
  );
CREATE POLICY "feed_insert" ON public.feed_items 
  FOR INSERT WITH CHECK (
    auth.uid() = author_id AND (
      EXISTS (SELECT 1 FROM public.projects WHERE id = feed_items.project_id AND owner_id = auth.uid()) OR 
      EXISTS (SELECT 1 FROM public.project_members WHERE project_id = feed_items.project_id AND user_id = auth.uid())
    )
  );

ALTER PUBLICATION supabase_realtime ADD TABLE public.projects;
ALTER PUBLICATION supabase_realtime ADD TABLE public.tasks;
ALTER PUBLICATION supabase_realtime ADD TABLE public.feed_items;

CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON public.tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON public.tasks(status);
CREATE INDEX IF NOT EXISTS idx_feed_project_id ON public.feed_items(project_id);
CREATE INDEX IF NOT EXISTS idx_members_user ON public.project_members(user_id);
CREATE INDEX IF NOT EXISTS idx_members_project ON public.project_members(project_id);
