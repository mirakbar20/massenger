// ============================================================
// useSupabaseProjects — синхронизация проектов и задач с Supabase
// Использует существующий useWorkspaceStore как локальный кэш
// ============================================================

import { useEffect, useRef, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

export function useSupabaseProjects() {
  const { user } = useAuthStore();
  const {
    rooms,
    tasks,
    createRoom,
    deleteRoom,
    addTask,
    updateTaskStatus,
    deleteTask,
    setActiveRoomId,
  } = useWorkspaceStore();

  const realtimeRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const syncedRef = useRef(false);

  // ── Load projects from Supabase on mount ──────────────────
  const loadProjects = useCallback(async () => {
    if (!user) return;

    try {
      // Fetch projects where user is owner or member
      const { data: owned, error: e1 } = await supabase
        .from('projects')
        .select('*')
        .eq('owner_id', user.id)
        .order('created_at', { ascending: false });

      const { data: membered, error: e2 } = await supabase
        .from('project_members')
        .select('project_id, projects(*)')
        .eq('user_id', user.id);

      if (e1) console.warn('[Supabase] Error loading owned projects:', e1.message);
      if (e2) console.warn('[Supabase] Error loading member projects:', e2.message);

      const ownedProjects = owned || [];
      const memberProjects = (membered || [])
        .map((m: any) => m.projects)
        .filter(Boolean);

      // Merge and deduplicate
      const allProjects = [...ownedProjects];
      for (const mp of memberProjects) {
        if (!allProjects.find((p) => p.id === mp.id)) {
          allProjects.push(mp);
        }
      }

      // Sync to local store — only add if not already present
      const existingIds = new Set(rooms.map((r) => r.id));
      for (const project of allProjects) {
        if (!existingIds.has(project.id)) {
          // Add without triggering Supabase save (already exists there)
          useWorkspaceStore.setState((state) => ({
            rooms: [
              ...state.rooms,
              {
                id: project.id,
                title: project.title,
                subtitle: project.subtitle || '',
                unread: 0,
                accent: project.accent || '#22D3EE',
                members: [user.id],
              },
            ],
          }));
        }
      }

      // Load tasks for all projects
      if (allProjects.length > 0) {
        const projectIds = allProjects.map((p) => p.id);
        const { data: tasksData, error: e3 } = await supabase
          .from('tasks')
          .select('*')
          .in('project_id', projectIds)
          .order('created_at', { ascending: true });

        if (e3) console.warn('[Supabase] Error loading tasks:', e3.message);

        if (tasksData && tasksData.length > 0) {
          const tasksByProject: Record<string, any[]> = {};
          for (const task of tasksData) {
            if (!tasksByProject[task.project_id]) {
              tasksByProject[task.project_id] = [];
            }
            tasksByProject[task.project_id].push({
              id: task.id,
              label: task.label,
              color: task.color || '#60A5FA',
              status: task.status || 'Kanban',
            });
          }

          useWorkspaceStore.setState((state) => ({
            tasks: {
              ...tasksByProject, // DB tasks take priority
              ...Object.fromEntries(
                Object.entries(state.tasks).filter(([id]) => !projectIds.includes(id))
              ),
            },
          }));
        }
      }

      syncedRef.current = true;
      if (allProjects.length > 0) {
        setActiveRoomId(allProjects[0].id);
      }
    } catch (err) {
      console.warn('[Supabase] loadProjects failed:', err);
    }
  }, [user]);

  // ── Create project in Supabase ────────────────────────────
  const createProject = useCallback(
    async (title: string, subtitle: string, accent: string) => {
      if (!user) {
        return;
      }

      try {
        const { data, error } = await supabase
          .from('projects')
          .insert({ title, subtitle, accent, owner_id: user.id })
          .select()
          .single();

        if (error) throw error;

        // Add owner as member
        await supabase.from('project_members').insert({
          project_id: data.id,
          user_id: user.id,
          role: 'owner',
        });

        // Update local store with real UUID from DB
        useWorkspaceStore.setState((state) => ({
          rooms: [
            ...state.rooms,
            {
              id: data.id,
              title: data.title,
              subtitle: data.subtitle || '',
              unread: 0,
              accent: data.accent || '#22D3EE',
              members: [user.id],
            },
          ],
          activeRoomId: data.id,
        }));
      } catch (err: any) {
        console.warn('[Supabase] createProject failed:', err?.message);
        // Fallback to local
        createRoom(title, subtitle, accent);
      }
    },
    [user, createRoom]
  );

  // ── Delete project from Supabase ─────────────────────────
  const deleteProject = useCallback(
    async (roomId: string) => {
      if (!user) {
        return;
      }

      try {
        const { error } = await supabase
          .from('projects')
          .delete()
          .eq('id', roomId)
          .eq('owner_id', user.id);

        if (error) throw error;
      } catch (err: any) {
        console.warn('[Supabase] deleteProject failed:', err?.message);
      }

      // Always update local store
      deleteRoom(roomId);
    },
    [user, deleteRoom]
  );

  // ── Create task in Supabase ───────────────────────────────
  const createTask = useCallback(
    async (
      roomId: string,
      label: string,
      color: string,
      status: 'Kanban' | 'Review' | 'Project' = 'Kanban'
    ) => {
      if (!user) {
        return;
      }

      try {
        const { data, error } = await supabase
          .from('tasks')
          .insert({
            project_id: roomId,
            label,
            color,
            status,
            created_by: user.id,
          })
          .select()
          .single();

        if (error) throw error;

        // Add to local store with real UUID
        useWorkspaceStore.setState((state) => {
          const current = state.tasks[roomId] || [];
          return {
            tasks: {
              ...state.tasks,
              [roomId]: [
                ...current,
                { id: data.id, label: data.label, color: data.color, status: data.status },
              ],
            },
          };
        });
      } catch (err: any) {
        console.warn('[Supabase] createTask failed:', err?.message);
        addTask(roomId, label, color, status);
      }
    },
    [user, addTask]
  );

  // ── Update task status in Supabase ───────────────────────
  const moveTask = useCallback(
    async (roomId: string, taskId: string, newStatus: 'Kanban' | 'Review' | 'Project') => {
      // Optimistic update first
      updateTaskStatus(roomId, taskId, newStatus);

      if (!user) return;

      try {
        const { error } = await supabase
          .from('tasks')
          .update({ status: newStatus, updated_at: new Date().toISOString() })
          .eq('id', taskId);

        if (error) throw error;
      } catch (err: any) {
        console.warn('[Supabase] moveTask failed:', err?.message);
        // Rollback
        updateTaskStatus(roomId, taskId, newStatus);
      }
    },
    [user, updateTaskStatus]
  );

  // ── Remove task from Supabase ─────────────────────────────
  const removeTask = useCallback(
    async (roomId: string, taskId: string) => {
      // Optimistic
      deleteTask(roomId, taskId);

      if (!user) return;

      try {
        const { error } = await supabase.from('tasks').delete().eq('id', taskId);
        if (error) throw error;
      } catch (err: any) {
        console.warn('[Supabase] removeTask failed:', err?.message);
      }
    },
    [user, deleteTask]
  );

  // ── Realtime subscriptions ────────────────────────────────
  useEffect(() => {
    if (!user) return;

    loadProjects();

    // Subscribe to real-time task changes
    const channel = supabase
      .channel('workspace-realtime')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'tasks' },
        (payload) => {
          const task = payload.new as any;
          useWorkspaceStore.setState((state) => {
            const current = state.tasks[task.project_id] || [];
            const exists = current.find((t) => t.id === task.id);
            if (exists) return {};
            return {
              tasks: {
                ...state.tasks,
                [task.project_id]: [
                  ...current,
                  { id: task.id, label: task.label, color: task.color, status: task.status },
                ],
              },
            };
          });
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'tasks' },
        (payload) => {
          const task = payload.new as any;
          useWorkspaceStore.setState((state) => {
            const current = state.tasks[task.project_id] || [];
            return {
              tasks: {
                ...state.tasks,
                [task.project_id]: current.map((t) =>
                  t.id === task.id ? { ...t, status: task.status, label: task.label } : t
                ),
              },
            };
          });
        }
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'tasks' },
        (payload) => {
          const task = payload.old as any;
          useWorkspaceStore.setState((state) => {
            const current = state.tasks[task.project_id] || [];
            return {
              tasks: {
                ...state.tasks,
                [task.project_id]: current.filter((t) => t.id !== task.id),
              },
            };
          });
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'projects' },
        (payload) => {
          const project = payload.new as any;
          useWorkspaceStore.setState((state) => {
            if (state.rooms.find((r) => r.id === project.id)) return {};
            return {
              rooms: [
                ...state.rooms,
                {
                  id: project.id,
                  title: project.title,
                  subtitle: project.subtitle || '',
                  unread: 0,
                  accent: project.accent || '#22D3EE',
                  members: [],
                },
              ],
            };
          });
        }
      )
      .subscribe();

    realtimeRef.current = channel;

    return () => {
      channel.unsubscribe();
    };
  }, [user]);

  return {
    createProject,
    deleteProject,
    createTask,
    moveTask,
    removeTask,
    loadProjects,
  };
}
