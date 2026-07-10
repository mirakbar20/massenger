import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useWorkflowStore } from './useWorkflowStore';

export interface Room {
  id: string;
  title: string;
  subtitle: string;
  unread: number;
  accent: string;
  members: string[];
  hidden?: boolean;
}

export interface FeedItem {
  id: string;
  author: string;
  role: string;
  avatar: string;
  time: string;
  kind: 'text' | 'task' | 'link' | 'meeting' | 'poll' | 'code' | 'transfer';
  title?: string;
  body?: string;
  status?: string;
  ticket?: string;
  url?: string;
  options?: { label: string; percent: number }[];
  code?: string;
  amount?: string;
}

export interface Transaction {
  id: string;
  to: string;
  amount: number;
  currency: string;
  memo: string;
  status: 'pending' | 'completed';
  time: string;
}

export interface KanbanCard {
  id: string;
  label: string;
  color: string;
  status: 'Kanban' | 'Review' | 'Project';
}

export interface FileItem {
  id: string;
  name: string;
  collaborators: number;
  type: string;
}

interface WorkspaceState {
  rooms: Room[];
  activeRoomId: string | null;
  widgets: string[];
  hiddenWidgets: Record<string, boolean>;
  tasks: Record<string, KanbanCard[]>;
  files: Record<string, FileItem[]>;
  transactions: Record<string, Transaction[]>;
  feedItems: Record<string, FeedItem[]>;
  isTeamHubEnabled: boolean;
  walletBalance: number;
  roomWidgets: Record<string, string[]>;

  // Actions
  setActiveRoomId: (id: string | null) => void;
  createRoom: (title: string, subtitle: string, accent: string) => void;
  renameRoom: (id: string, title: string, subtitle: string) => void;
  deleteRoom: (id: string) => void;
  toggleHideRoom: (id: string) => void;
  setTeamHubEnabled: (enabled: boolean) => void;

  // Widgets
  reorderWidget: (key: string, direction: -1 | 1) => void;
  toggleWidgetVisibility: (key: string) => void;

  // Kanban Tasks
  addTask: (roomId: string, label: string, color: string, status?: 'Kanban' | 'Review' | 'Project') => void;
  updateTaskStatus: (roomId: string, taskId: string, newStatus: 'Kanban' | 'Review' | 'Project') => void;
  deleteTask: (roomId: string, taskId: string) => void;

  // Files
  addFile: (roomId: string, name: string) => void;

  // Feeds
  addFeedItem: (roomId: string, item: Omit<FeedItem, 'id' | 'time'>) => void;
  deleteFeedItem: (roomId: string, id: string) => void;

  // Transactions
  addTransaction: (roomId: string, to: string, amount: number, memo: string) => { success: boolean; error?: string };
  toggleRoomWidget: (roomId: string, widgetKey: string) => void;
  saveIntegrations: (chatId: string, integrations: string[]) => Promise<void>;
}

// No mock data — все данные загружаются из Supabase
const DEFAULT_ROOMS: Room[] = [];
const DEFAULT_TASKS: Record<string, KanbanCard[]> = {};
const DEFAULT_FILES: Record<string, FileItem[]> = {};
const DEFAULT_TRANSACTIONS: Record<string, Transaction[]> = {};
const DEFAULT_FEEDS: Record<string, FeedItem[]> = {};

export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set, get) => ({
      rooms: DEFAULT_ROOMS,
      activeRoomId: null,
      widgets: ['calendar', 'feeds', 'workflow'],
      hiddenWidgets: { calendar: false, feeds: false, workflow: false },
      tasks: DEFAULT_TASKS,
      files: DEFAULT_FILES,
      transactions: DEFAULT_TRANSACTIONS,
      feedItems: DEFAULT_FEEDS,
      isTeamHubEnabled: true,
      walletBalance: 12480,
      roomWidgets: {},

      setActiveRoomId: (activeRoomId) => set({ activeRoomId }),

      createRoom: (title, subtitle, accent) => set((state) => {
        const id = `room-${Date.now()}`;
        const newRoom: Room = {
          id,
          title,
          subtitle,
          unread: 0,
          accent,
          members: ['m1'],
        };
        return {
          rooms: [...state.rooms, newRoom],
          activeRoomId: id,
        };
      }),

      renameRoom: (id, title, subtitle) => set((state) => ({
        rooms: state.rooms.map(r => r.id === id ? { ...r, title, subtitle } : r)
      })),

      deleteRoom: (id) => set((state) => {
        const remaining = state.rooms.filter(r => r.id !== id);
        const nextActive = remaining.length > 0 ? remaining[0].id : null;
        return {
          rooms: remaining,
          activeRoomId: nextActive,
        };
      }),

      toggleHideRoom: (id) => set((state) => ({
        rooms: state.rooms.map(r => r.id === id ? { ...r, hidden: !r.hidden } : r)
      })),

      setTeamHubEnabled: (isTeamHubEnabled) => set({ isTeamHubEnabled }),

      reorderWidget: (key, direction) => set((state) => {
        const index = state.widgets.indexOf(key);
        const nextIndex = index + direction;
        if (index < 0 || nextIndex < 0 || nextIndex >= state.widgets.length) return {};
        const nextWidgets = [...state.widgets];
        [nextWidgets[index], nextWidgets[nextIndex]] = [nextWidgets[nextIndex], nextWidgets[index]];
        return { widgets: nextWidgets };
      }),

      toggleWidgetVisibility: (key) => set((state) => ({
        hiddenWidgets: {
          ...state.hiddenWidgets,
          [key]: !state.hiddenWidgets[key]
        }
      })),

      addTask: (roomId, label, color, status = 'Kanban') => set((state) => {
        const currentTasks = state.tasks[roomId] || [];
        const newTask: KanbanCard = {
          id: `task-${Date.now()}`,
          label,
          color,
          status,
        };
        return {
          tasks: {
            ...state.tasks,
            [roomId]: [...currentTasks, newTask]
          }
        };
      }),

      updateTaskStatus: (roomId, taskId, newStatus) => set((state) => {
        const currentTasks = state.tasks[roomId] || [];
        return {
          tasks: {
            ...state.tasks,
            [roomId]: currentTasks.map(t => t.id === taskId ? { ...t, status: newStatus } : t)
          }
        };
      }),

      deleteTask: (roomId, taskId) => set((state) => {
        const currentTasks = state.tasks[roomId] || [];
        return {
          tasks: {
            ...state.tasks,
            [roomId]: currentTasks.filter(t => t.id !== taskId)
          }
        };
      }),

      addFile: (roomId, name) => set((state) => {
        const currentFiles = state.files[roomId] || [];
        const newFile: FileItem = {
          id: `file-${Date.now()}`,
          name,
          type: name.split('.').pop() || 'unknown',
          collaborators: 1,
        };
        return {
          files: {
            ...state.files,
            [roomId]: [...currentFiles, newFile]
          }
        };
      }),

      addFeedItem: (roomId, item) => set((state) => {
        const currentFeeds = state.feedItems[roomId] || [];
        const newFeed: FeedItem = {
          ...item,
          id: `feed-${Date.now()}`,
          time: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
        };

        // --- Workflow Engine: check active workflows for keyword triggers ---
        const result: Partial<typeof state> = {
          feedItems: {
            ...state.feedItems,
            [roomId]: [...currentFeeds, newFeed]
          }
        };

        try {
          // FIX #7: Direct import instead of fragile globalThis.__workflowStoreRef
          const wfState = useWorkflowStore.getState();
          const activeWorkflows = (wfState.workflows || []).filter((wf) => wf.enabled);
          const messageText = (item.body || item.title || '').toLowerCase();

          for (const wf of activeWorkflows) {
            const triggerLower = wf.nodes[0]?.name.toLowerCase() || '';
            // Check if the message matches a keyword trigger
            if (
              triggerLower.includes('keyword') ||
              triggerLower.includes('message') ||
              triggerLower.includes('новое сообщение')
            ) {
              // Auto-create task action
              const hasTaskAction = wf.nodes.some(n => n.type === 'action' && (n.name.toLowerCase().includes('task') || n.name.toLowerCase().includes('задач')));
              if (hasTaskAction) {
                const currentTasks = state.tasks[roomId] || [];
                const newTask: KanbanCard = {
                  id: `task-wf-${Date.now()}`,
                  label: `[Auto] ${item.body?.slice(0, 50) || 'Новая задача'}`,
                  color: '#F59E0B',
                  status: 'Kanban',
                };
                result.tasks = {
                  ...state.tasks,
                  [roomId]: [...currentTasks, newTask],
                };
              }
              // Log execution
              useWorkflowStore.getState().runWorkflow(wf.id);
            }
          }
        } catch (e) {
          console.warn('Workflow engine error:', e);
        }

        return result;
      }),

      deleteFeedItem: (roomId, id) => set((state) => {
        const currentFeeds = state.feedItems[roomId] || [];
        return {
          feedItems: {
            ...state.feedItems,
            [roomId]: currentFeeds.filter(f => f.id !== id)
          }
        };
      }),

      addTransaction: (roomId, to, amount, memo) => {
        // FIX #4: Guard against overdraft — reject transaction if balance insufficient
        if (amount <= 0) {
          console.warn('Transaction rejected: amount must be positive');
          return { success: false, error: 'Сумма перевода должна быть больше нуля.' };
        }
        const currentBalance = get().walletBalance;
        if (amount > currentBalance) {
          console.warn(`Transaction rejected: insufficient balance (${currentBalance} < ${amount})`);
          return { success: false, error: `Недостаточно средств. Баланс: ${currentBalance} USDC, требуется: ${amount} USDC.` };
        }
        set((state) => {
          const currentTx = state.transactions[roomId] || [];
          const newTx: Transaction = {
            id: `tx-${Date.now()}`,
            to,
            amount,
            currency: 'USDC',
            memo,
            status: 'completed',
            time: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
          };
          return {
            walletBalance: state.walletBalance - amount,
            transactions: {
              ...state.transactions,
              [roomId]: [newTx, ...currentTx]
            }
          };
        });
        return { success: true };
      },

      toggleRoomWidget: (roomId, widgetKey) => set((state) => {
        const currentWidgets = state.roomWidgets[roomId] || [];
        const nextWidgets = currentWidgets.includes(widgetKey)
          ? currentWidgets.filter(w => w !== widgetKey)
          : [...currentWidgets, widgetKey];
        return {
          roomWidgets: {
            ...state.roomWidgets,
            [roomId]: nextWidgets
          }
        };
      }),

      saveIntegrations: async (chatId, integrations) => {
        set((state) => ({
          roomWidgets: {
            ...state.roomWidgets,
            [chatId]: integrations
          }
        }));
        
        // Supabase async save
        // Uncomment when Supabase table 'chats' exists
        // try {
        //   const { error } = await supabase
        //     .from('chats')
        //     .update({ active_integrations: integrations })
        //     .eq('id', chatId);
        //   if (error) throw error;
        // } catch (err) {
        //   console.error('Ошибка при сохранении интеграций в Supabase:', err);
        // }
      },
    }),
    {
      name: 'workspace-storage',
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);
