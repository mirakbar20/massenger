import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  role: 'owner' | 'admin' | 'member' | 'guest';
}

interface OrgState {
  workspaces: Workspace[];
  activeWorkspaceId: string | null;
  isLoading: boolean;
  fetchWorkspaces: () => Promise<Workspace[]>;
  createWorkspace: (name: string) => Promise<Workspace | null>;
  setActiveWorkspace: (id: string) => void;
}

export const useOrgStore = create<OrgState>()(
  persist(
    (set, get) => ({
      workspaces: [],
      activeWorkspaceId: null,
      isLoading: false,

      fetchWorkspaces: async () => {
        const user = useAuthStore.getState().user;
        if (!user) return [];
        set({ isLoading: true });
        try {
          const { data, error } = await supabase
            .from('workspace_members')
            .select('role, workspaces(id, name, slug)')
            .eq('user_id', user.id);
          if (error) throw error;

          const list: Workspace[] = (data || [])
            .map((row: any) => {
              const workspace = row.workspaces;
              if (!workspace?.id) return null;
              return {
                id: workspace.id as string,
                name: workspace.name || 'Workspace',
                slug: workspace.slug || '',
                role: (row.role || 'member') as Workspace['role'],
              };
            })
            .filter((workspace): workspace is Workspace => workspace !== null);

          let nextList = list;
          // First run / legacy account: create a personal workspace so projects
          // always have a home and billing can target a real entity.
          if (nextList.length === 0) {
            const { data: createdId, error: createError } = await supabase.rpc('create_workspace', {
              p_name: 'Мой workspace',
            });
            if (!createError && createdId) {
              const { data: refreshed } = await supabase
                .from('workspace_members')
                .select('role, workspaces(id, name, slug)')
                .eq('user_id', user.id);
              nextList = (refreshed || [])
                .map((row: any) => {
                  const workspace = row.workspaces;
                  if (!workspace?.id) return null;
                  return {
                    id: workspace.id as string,
                    name: workspace.name || 'Workspace',
                    slug: workspace.slug || '',
                    role: (row.role || 'member') as Workspace['role'],
                  };
                })
                .filter((workspace): workspace is Workspace => workspace !== null);
            }
          }

          const stored = get().activeWorkspaceId;
          const active = nextList.find((workspace) => workspace.id === stored)?.id
            || nextList[0]?.id
            || null;
          set({ workspaces: nextList, activeWorkspaceId: active, isLoading: false });
          return nextList;
        } catch (error) {
          if (__DEV__) console.warn('[Org] Failed to load workspaces:', error);
          set({ isLoading: false });
          return get().workspaces;
        }
      },

      createWorkspace: async (name) => {
        const trimmed = name.trim();
        if (!trimmed) return null;
        const { data, error } = await supabase.rpc('create_workspace', { p_name: trimmed });
        if (error || !data) {
          if (__DEV__) console.warn('[Org] Failed to create workspace:', error?.message);
          return null;
        }
        const list = await get().fetchWorkspaces();
        const workspace = list.find((item) => item.id === data) || null;
        if (workspace) set({ activeWorkspaceId: workspace.id });
        return workspace;
      },

      setActiveWorkspace: (id) => set({ activeWorkspaceId: id }),
    }),
    {
      name: 'org-storage',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({ activeWorkspaceId: state.activeWorkspaceId }),
    },
  ),
);
