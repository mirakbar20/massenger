-- ============================================================
-- PROJECTS & TASKS — Nexus Workspace
-- Запусти этот SQL в Supabase → SQL Editor
-- ============================================================

-- 1. Проекты (rooms/workspaces)
CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  subtitle TEXT DEFAULT '',
  accent TEXT DEFAULT '#22D3EE',
  owner_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Участники проекта
CREATE TABLE IF NOT EXISTS public.project_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT DEFAULT 'member', -- 'owner' | 'admin' | 'member'
  joined_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(project_id, user_id)
);

-- 3. Kanban задачи
CREATE TABLE IF NOT EXISTS public.tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  color TEXT DEFAULT '#60A5FA',
  status TEXT DEFAULT 'Kanban', -- 'Kanban' | 'Review' | 'Project'
  assigned_to UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 4. Workflow автоматизации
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

-- 5. Лента событий проекта (feed)
CREATE TABLE IF NOT EXISTS public.feed_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  author_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL, -- 'text' | 'task' | 'link' | 'meeting' | 'poll' | 'code'
  title TEXT,
  body TEXT,
  status TEXT,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ DEFAULT now()
);

-- ============================================================
-- RLS (Row Level Security) — каждый видит только свои проекты
-- ============================================================

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feed_items ENABLE ROW LEVEL SECURITY;

-- Projects: видят только участники
CREATE POLICY "project members can view"
  ON public.projects FOR SELECT
  USING (
    auth.uid() = owner_id OR
    EXISTS (
      SELECT 1 FROM public.project_members
      WHERE project_id = projects.id AND user_id = auth.uid()
    )
  );

CREATE POLICY "authenticated users can create projects"
  ON public.projects FOR INSERT
  WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "owner can update project"
  ON public.projects FOR UPDATE
  USING (auth.uid() = owner_id);

CREATE POLICY "owner can delete project"
  ON public.projects FOR DELETE
  USING (auth.uid() = owner_id);

-- Project members
CREATE POLICY "members can view project_members"
  ON public.project_members FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.project_members pm
      WHERE pm.project_id = project_members.project_id AND pm.user_id = auth.uid()
    )
  );

CREATE POLICY "owner can manage members"
  ON public.project_members FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.projects
      WHERE id = project_members.project_id AND owner_id = auth.uid()
    )
  );

-- Tasks: видят участники проекта
CREATE POLICY "project members can view tasks"
  ON public.tasks FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.project_members
      WHERE project_id = tasks.project_id AND user_id = auth.uid()
    ) OR
    EXISTS (
      SELECT 1 FROM public.projects
      WHERE id = tasks.project_id AND owner_id = auth.uid()
    )
  );

CREATE POLICY "project members can manage tasks"
  ON public.tasks FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.project_members
      WHERE project_id = tasks.project_id AND user_id = auth.uid()
    ) OR
    EXISTS (
      SELECT 1 FROM public.projects
      WHERE id = tasks.project_id AND owner_id = auth.uid()
    )
  );

-- Workflows
CREATE POLICY "project members can view workflows"
  ON public.workflows FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.project_members
      WHERE project_id = workflows.project_id AND user_id = auth.uid()
    ) OR
    EXISTS (
      SELECT 1 FROM public.projects
      WHERE id = workflows.project_id AND owner_id = auth.uid()
    )
  );

CREATE POLICY "project members can manage workflows"
  ON public.workflows FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.project_members
      WHERE project_id = workflows.project_id AND user_id = auth.uid()
    ) OR
    EXISTS (
      SELECT 1 FROM public.projects
      WHERE id = workflows.project_id AND owner_id = auth.uid()
    )
  );

-- Feed items
CREATE POLICY "project members can view feed"
  ON public.feed_items FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.project_members
      WHERE project_id = feed_items.project_id AND user_id = auth.uid()
    ) OR
    EXISTS (
      SELECT 1 FROM public.projects
      WHERE id = feed_items.project_id AND owner_id = auth.uid()
    )
  );

CREATE POLICY "project members can post to feed"
  ON public.feed_items FOR INSERT
  WITH CHECK (
    auth.uid() = author_id AND (
      EXISTS (
        SELECT 1 FROM public.project_members
        WHERE project_id = feed_items.project_id AND user_id = auth.uid()
      ) OR
      EXISTS (
        SELECT 1 FROM public.projects
        WHERE id = feed_items.project_id AND owner_id = auth.uid()
      )
    )
  );

-- ============================================================
-- Realtime — включаем для живых обновлений
-- ============================================================
ALTER PUBLICATION supabase_realtime ADD TABLE public.projects;
ALTER PUBLICATION supabase_realtime ADD TABLE public.tasks;
ALTER PUBLICATION supabase_realtime ADD TABLE public.feed_items;

-- ============================================================
-- Индексы для быстрых запросов
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON public.tasks(project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON public.tasks(status);
CREATE INDEX IF NOT EXISTS idx_feed_project_id ON public.feed_items(project_id);
CREATE INDEX IF NOT EXISTS idx_project_members_user ON public.project_members(user_id);
CREATE INDEX IF NOT EXISTS idx_project_members_project ON public.project_members(project_id);
