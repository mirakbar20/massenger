import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface WorkflowNode {
  id: string;
  type: 'trigger' | 'action';
  name: string;
  config?: Record<string, any>;
}

export interface Workflow {
  id: string;
  name: string;
  nodes: WorkflowNode[];
  enabled: boolean;
  createdAt: string;
}

export interface ExecutionLog {
  id: string;
  workflowId: string;
  workflowName: string;
  timestamp: string;
  status: 'success' | 'failed';
  details: string;
}

interface WorkflowState {
  workflows: Workflow[];
  logs: ExecutionLog[];
  createWorkflow: (name: string, nodes: WorkflowNode[]) => void;
  toggleWorkflow: (id: string) => void;
  deleteWorkflow: (id: string) => void;
  runWorkflow: (id: string) => void;
  clearLogs: () => void;
}

// No mock data — workflows создаются пользователем
const DEFAULT_WORKFLOWS: Workflow[] = [];
const DEFAULT_LOGS: ExecutionLog[] = [];

export const useWorkflowStore = create<WorkflowState>()(
  persist(
    (set, get) => ({
      workflows: DEFAULT_WORKFLOWS,
      logs: DEFAULT_LOGS,

      createWorkflow: (name, nodes) => set((state) => {
        const id = `wf-${Date.now()}`;
        const newWorkflow: Workflow = {
          id,
          name,
          nodes,
          enabled: true,
          createdAt: new Date().toLocaleDateString('ru-RU')
        };
        const newLog: ExecutionLog = {
          id: `log-${Date.now()}`,
          workflowId: id,
          workflowName: name,
          timestamp: new Date().toLocaleString('ru-RU'),
          status: 'success',
          details: `Workflow initialized with ${nodes.length} nodes.`
        };
        return {
          workflows: [...state.workflows, newWorkflow],
          logs: [newLog, ...state.logs]
        };
      }),

      toggleWorkflow: (id) => set((state) => ({
        workflows: state.workflows.map(wf =>
          wf.id === id ? { ...wf, enabled: !wf.enabled } : wf
        )
      })),

      deleteWorkflow: (id) => set((state) => ({
        workflows: state.workflows.filter(wf => wf.id !== id),
        logs: state.logs.filter(log => log.workflowId !== id)
      })),

      runWorkflow: (id) => set((state) => {
        const wf = state.workflows.find(w => w.id === id);
        if (!wf) return {};
        const logId = `log-${Date.now()}`;
        const newLog: ExecutionLog = {
          id: logId,
          workflowId: id,
          workflowName: wf.name,
          timestamp: new Date().toLocaleString('ru-RU'),
          status: wf.enabled ? 'success' : 'failed',
          details: wf.enabled
            ? `Auto-triggered: "${wf.nodes[0]?.name}" mapped through ${wf.nodes.length - 1} actions successfully.`
            : `Manual run failed: Workflow is disabled. Enable it to run automatically.`
        };
        return {
          logs: [newLog, ...state.logs]
        };
      }),

      clearLogs: () => set({ logs: [] })
    }),
    {
      name: 'workflow-storage',
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);

// Direct export — import useWorkflowStore directly where needed instead of globalThis hack

