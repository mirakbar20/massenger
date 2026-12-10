// ============================================================
// useSupabaseProjects — синхронизация проектов и задач с Supabase
// Использует существующий useWorkspaceStore как локальный кэш
// ============================================================

import { useEffect, useRef, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { useOrgStore } from '@/store/useOrgStore';
import type { FeedItem, FileItem } from '@/store/useWorkspaceStore';
import { fetchWithTimeout } from '@/lib/fetchWithTimeout';

export function useSupabaseProjects() {
  const { user } = useAuthStore();
  const {
    deleteRoom,
    updateTaskStatus,
    deleteTask,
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

      const activeWorkspaceId = useOrgStore.getState().activeWorkspaceId;
      const scopedProjects = activeWorkspaceId
        ? allProjects.filter((project) => !project.workspace_id || project.workspace_id === activeWorkspaceId)
        : allProjects;

      // Replace the cache with the authoritative account-scoped result.
      // Keeping old rows here could leak stale projects across sign-ins.
      useWorkspaceStore.setState({
        rooms: scopedProjects.map((project) => ({
          id: project.id,
          title: project.title,
          subtitle: project.subtitle || '',
          unread: 0,
          accent: project.accent || '#22D3EE',
          members: [user.id],
        })),
        activeRoomId: scopedProjects[0]?.id || null,
      });

      // Load tasks for all projects
      if (scopedProjects.length > 0) {
        const projectIds = scopedProjects.map((p) => p.id);

        const { data: preferences, error: preferencesError } = await supabase
          .from('project_preferences')
          .select('project_id, widgets')
          .eq('user_id', user.id)
          .in('project_id', projectIds);
        if (preferencesError) {
          // Older deployments may not have run the preferences migration yet.
          // Keep the workspace usable and let the UI surface a save error.
          console.warn('[Supabase] Error loading project preferences:', preferencesError.message);
        } else if (preferences) {
          const widgetsByProject: Record<string, string[]> = {};
          for (const preference of preferences) {
            widgetsByProject[preference.project_id] = Array.isArray(preference.widgets)
              ? preference.widgets
              : [];
          }
          useWorkspaceStore.setState({ roomWidgets: widgetsByProject });
        }

        const { data: memberRows, error: membersError } = await supabase
          .from('project_members')
          .select('project_id, user_id')
          .in('project_id', projectIds);
        if (membersError) console.warn('[Supabase] Error loading project members:', membersError.message);
        if (memberRows) {
          const membersByProject: Record<string, string[]> = {};
          for (const row of memberRows) {
            membersByProject[row.project_id] = [
              ...(membersByProject[row.project_id] || []),
              row.user_id,
            ];
          }
          useWorkspaceStore.setState((state) => ({
            rooms: state.rooms.map((room) => room.id in membersByProject
              ? { ...room, members: membersByProject[room.id] }
              : room),
          }));
        }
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

        const { data: feedsData, error: feedsError } = await supabase
          .from('feed_items')
          .select('*')
          .in('project_id', projectIds)
          .order('created_at', { ascending: true });

        if (feedsError) console.warn('[Supabase] Error loading project feed:', feedsError.message);
        if (feedsData) {
          const feedsByProject: Record<string, FeedItem[]> = {};
          for (const item of feedsData) {
            const metadata = item.metadata || {};
            const projectFeed = feedsByProject[item.project_id] || [];
            projectFeed.push({
              id: item.id,
              author: metadata.author || 'Участник',
              role: metadata.role || 'Member',
              avatar: metadata.avatar || '',
              time: item.created_at
                ? new Date(item.created_at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
                : '',
              kind: item.kind || 'text',
              title: item.title || undefined,
              body: item.body || undefined,
              status: item.status || undefined,
              ticket: metadata.ticket,
              url: metadata.url,
              options: metadata.options,
              code: metadata.code,
              amount: metadata.amount,
            });
            feedsByProject[item.project_id] = projectFeed;
          }
          useWorkspaceStore.setState((state) => ({
            feedItems: { ...state.feedItems, ...feedsByProject },
          }));
        }

        const { data: filesData, error: filesError } = await supabase
          .from('project_files')
          .select('*')
          .in('project_id', projectIds)
          .order('created_at', { ascending: false });

        if (filesError) console.warn('[Supabase] Error loading project files:', filesError.message);
        if (filesData) {
          const filesByProject: Record<string, FileItem[]> = {};
          for (const file of filesData) {
            const { data: signed } = await supabase.storage
              .from('project-files')
              .createSignedUrl(file.path, 3600);
            const projectFiles = filesByProject[file.project_id] || [];
            projectFiles.push({
              id: file.id,
              name: file.name,
              collaborators: 1,
              type: file.mime_type || 'application/octet-stream',
              path: file.path,
              url: signed?.signedUrl,
              mimeType: file.mime_type || undefined,
              sizeBytes: file.size_bytes || undefined,
            });
            filesByProject[file.project_id] = projectFiles;
          }
          useWorkspaceStore.setState((state) => ({
            files: { ...state.files, ...filesByProject },
          }));
        }
      }

      syncedRef.current = true;
    } catch (err) {
      console.warn('[Supabase] loadProjects failed:', err);
    }
  }, [user]);

  // ── Create project in Supabase ────────────────────────────
  const createProject = useCallback(
    async (title: string, subtitle: string, accent: string): Promise<boolean> => {
      if (!user) {
        return false;
      }

      try {
        const { data: projectId, error } = await supabase.rpc('create_project_with_owner', {
          p_title: title,
          p_subtitle: subtitle,
          p_accent: accent,
        });

        if (error) throw error;

        const activeWorkspaceId = useOrgStore.getState().activeWorkspaceId;
        if (activeWorkspaceId && projectId) {
          const { error: linkError } = await supabase
            .from('projects')
            .update({ workspace_id: activeWorkspaceId })
            .eq('id', projectId)
            .eq('owner_id', user.id);
          if (linkError && __DEV__) {
            console.warn('[Supabase] Failed to link project to workspace:', linkError.message);
          }
        }

        const { data, error: projectError } = await supabase
          .from('projects')
          .select('*')
          .eq('id', projectId)
          .single();

        if (projectError) throw projectError;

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
        return true;
      } catch (err: any) {
        console.warn('[Supabase] createProject failed:', err?.message);
        return false;
      }
    },
    [user]
  );

  // ── Delete project from Supabase ─────────────────────────
  const deleteProject = useCallback(
    async (roomId: string): Promise<boolean> => {
      if (!user) {
        return false;
      }

      try {
        const { error } = await supabase
          .from('projects')
          .delete()
          .eq('id', roomId)
          .eq('owner_id', user.id);

        if (error) throw error;
        deleteRoom(roomId);
        return true;
      } catch (err: any) {
        console.warn('[Supabase] deleteProject failed:', err?.message);
        return false;
      }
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
    ): Promise<boolean> => {
      if (!user) {
        return false;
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
        return true;
      } catch (err: any) {
        console.warn('[Supabase] createTask failed:', err?.message);
        return false;
      }
    },
    [user]
  );

  const uploadProjectFile = useCallback(
    async (
      roomId: string,
      file: { uri: string; name: string; mimeType?: string; size?: number }
    ): Promise<boolean> => {
      if (!user || !file.name.trim()) return false;
      const safeName = file.name.trim().replace(/[^a-zA-Z0-9._-]/g, '_');
      const path = `${user.id}/${roomId}/${Date.now()}-${safeName}`;
      try {
        const response = await fetchWithTimeout(file.uri);
        const blob = await response.blob();
        const { error: uploadError } = await supabase.storage
          .from('project-files')
          .upload(path, blob, {
            contentType: file.mimeType || blob.type || 'application/octet-stream',
            upsert: false,
          });
        if (uploadError) throw uploadError;

        const { data, error } = await supabase
          .from('project_files')
          .insert({
            project_id: roomId,
            uploaded_by: user.id,
            name: file.name.trim(),
            path,
            mime_type: file.mimeType || blob.type || 'application/octet-stream',
            size_bytes: file.size || blob.size || null,
          })
          .select()
          .single();
        if (error) {
          await supabase.storage.from('project-files').remove([path]);
          throw error;
        }

        const { data: signed } = await supabase.storage
          .from('project-files')
          .createSignedUrl(path, 3600);
        const created: FileItem = {
          id: data.id,
          name: data.name,
          collaborators: 1,
          type: data.mime_type || 'application/octet-stream',
          path,
          url: signed?.signedUrl,
          mimeType: data.mime_type || undefined,
          sizeBytes: data.size_bytes || undefined,
        };
        useWorkspaceStore.setState((state) => ({
          files: { ...state.files, [roomId]: [created, ...(state.files[roomId] || [])] },
        }));
        return true;
      } catch (err: any) {
        console.warn('[Supabase] uploadProjectFile failed:', err?.message);
        return false;
      }
    },
    [user]
  );

  const getProjectFileUrl = useCallback(async (path: string): Promise<string | null> => {
    const { data, error } = await supabase.storage
      .from('project-files')
      .createSignedUrl(path, 3600);
    if (error) {
      console.warn('[Supabase] getProjectFileUrl failed:', error.message);
      return null;
    }
    return data.signedUrl;
  }, []);

  // ── Update task status in Supabase ───────────────────────
  const moveTask = useCallback(
    async (roomId: string, taskId: string, newStatus: 'Kanban' | 'Review' | 'Project'): Promise<boolean> => {
      const previousStatus = useWorkspaceStore.getState().tasks[roomId]
        ?.find((task) => task.id === taskId)?.status;
      // Optimistic update first
      updateTaskStatus(roomId, taskId, newStatus);

      if (!user) return false;

      try {
        const { error } = await supabase
          .from('tasks')
          .update({ status: newStatus, updated_at: new Date().toISOString() })
          .eq('id', taskId);

        if (error) throw error;
        return true;
      } catch (err: any) {
        console.warn('[Supabase] moveTask failed:', err?.message);
        if (previousStatus) updateTaskStatus(roomId, taskId, previousStatus);
        return false;
      }
    },
    [user, updateTaskStatus]
  );

  // ── Remove task from Supabase ─────────────────────────────
  const removeTask = useCallback(
    async (roomId: string, taskId: string): Promise<boolean> => {
      const previousTask = useWorkspaceStore.getState().tasks[roomId]
        ?.find((task) => task.id === taskId);
      // Optimistic
      deleteTask(roomId, taskId);

      if (!user) return false;

      try {
        const { error } = await supabase.from('tasks').delete().eq('id', taskId);
        if (error) throw error;
        return true;
      } catch (err: any) {
        console.warn('[Supabase] removeTask failed:', err?.message);
        if (previousTask) {
          useWorkspaceStore.setState((state) => ({
            tasks: {
              ...state.tasks,
              [roomId]: [...(state.tasks[roomId] || []), previousTask],
            },
          }));
        }
        return false;
      }
    },
    [user, deleteTask]
  );

  const renameProject = useCallback(
    async (roomId: string, title: string, subtitle: string): Promise<boolean> => {
      if (!user || !title.trim()) return false;
      try {
        const { error } = await supabase
          .from('projects')
          .update({
            title: title.trim(),
            subtitle: subtitle.trim(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', roomId)
          .eq('owner_id', user.id);
        if (error) throw error;
        useWorkspaceStore.setState((state) => ({
          rooms: state.rooms.map((room) => room.id === roomId
            ? { ...room, title: title.trim(), subtitle: subtitle.trim() }
            : room),
        }));
        return true;
      } catch (err: any) {
        console.warn('[Supabase] renameProject failed:', err?.message);
        return false;
      }
    },
    [user]
  );

  const createFeedItem = useCallback(
    async (roomId: string, item: Omit<FeedItem, 'id' | 'time'>): Promise<boolean> => {
      if (!user) return false;
      try {
        const { data, error } = await supabase
          .from('feed_items')
          .insert({
            project_id: roomId,
            author_id: user.id,
            kind: item.kind,
            title: item.title || null,
            body: item.body || null,
            status: item.status || null,
            metadata: {
              author: item.author,
              role: item.role,
              avatar: item.avatar,
              ticket: item.ticket,
              url: item.url,
              options: item.options,
              code: item.code,
              amount: item.amount,
            },
          })
          .select()
          .single();
        if (error) throw error;

        const created: FeedItem = {
          ...item,
          id: data.id,
          time: new Date(data.created_at || Date.now()).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
        };
        useWorkspaceStore.setState((state) => ({
          feedItems: { ...state.feedItems, [roomId]: [...(state.feedItems[roomId] || []), created] },
        }));

        // Message triggers run server-side after the feed row has a durable
        // id. The call is intentionally fire-and-forget so a temporary
        // workflow outage never makes publishing a project update fail.
        const messageText = item.body || item.title || '';
        if (item.kind === 'text' && messageText.trim()) {
          void supabase.functions.invoke('run-workflow', {
            body: {
              projectId: roomId,
              event: { type: 'message', id: data.id, text: messageText.trim() },
            },
          }).then(({ error: workflowError }) => {
            if (workflowError && __DEV__) {
              console.warn('[Supabase] Workflow trigger failed:', workflowError.message);
            }
          }).catch((workflowError) => {
            if (__DEV__) console.warn('[Supabase] Workflow trigger request failed:', workflowError);
          });
        }
        return true;
      } catch (err: any) {
        console.warn('[Supabase] createFeedItem failed:', err?.message);
        return false;
      }
    },
    [user]
  );

  const removeFeedItem = useCallback(
    async (roomId: string, itemId: string): Promise<boolean> => {
      if (!user) return false;
      const previous = useWorkspaceStore.getState().feedItems[roomId] || [];
      useWorkspaceStore.setState((state) => ({
        feedItems: { ...state.feedItems, [roomId]: previous.filter((item) => item.id !== itemId) },
      }));
      try {
        const { error } = await supabase.from('feed_items').delete().eq('id', itemId);
        if (error) throw error;
        return true;
      } catch (err: any) {
        console.warn('[Supabase] removeFeedItem failed:', err?.message);
        useWorkspaceStore.setState((state) => ({
          feedItems: { ...state.feedItems, [roomId]: previous },
        }));
        return false;
      }
    },
    [user]
  );

  // ── Realtime subscriptions ────────────────────────────────
  useEffect(() => {
    // Workspace data is account-scoped. Clear the persisted cache before
    // loading the current account so a sign-out/sign-in cannot expose the
    // previous user's projects, tasks, or feed.
    useWorkspaceStore.setState({
      rooms: [],
      activeRoomId: null,
      tasks: {},
      files: {},
      transactions: {},
      feedItems: {},
      roomWidgets: {},
    });
    syncedRef.current = false;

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
    renameProject,
    createTask,
    uploadProjectFile,
    getProjectFileUrl,
    moveTask,
    removeTask,
    createFeedItem,
    removeFeedItem,
    loadProjects,
  };
}
