import { create } from 'zustand';
import { supabase } from '@/lib/supabase';

export interface WorkspaceBilling {
  planId: string;
  planName: string;
  priceMonthly: number;
  limits: Record<string, number>;
  features: string[];
  status: string;
  currentPeriodEnd: string | null;
  usage: Record<string, number>;
}

interface BillingState {
  billing: WorkspaceBilling | null;
  isLoading: boolean;
  error: string | null;
  fetchBilling: (workspaceId: string) => Promise<WorkspaceBilling | null>;
  reset: () => void;
}

export const useBillingStore = create<BillingState>()((set) => ({
  billing: null,
  isLoading: false,
  error: null,

  fetchBilling: async (workspaceId) => {
    if (!workspaceId) return null;
    set({ isLoading: true, error: null });
    try {
      const { data, error } = await supabase.rpc('get_workspace_billing', {
        p_workspace_id: workspaceId,
      });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) throw new Error('Billing is not available for this workspace.');

      const billing: WorkspaceBilling = {
        planId: row.plan_id,
        planName: row.plan_name,
        priceMonthly: Number(row.price_monthly) || 0,
        limits: (row.limits || {}) as Record<string, number>,
        features: Array.isArray(row.features) ? row.features : [],
        status: row.status,
        currentPeriodEnd: row.current_period_end,
        usage: (row.usage || {}) as Record<string, number>,
      };
      set({ billing, isLoading: false });
      return billing;
    } catch (error: any) {
      set({ error: error?.message || 'Failed to load billing', isLoading: false });
      return null;
    }
  },

  reset: () => set({ billing: null, isLoading: false, error: null }),
}));
