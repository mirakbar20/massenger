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

export interface CheckoutResult {
  url: string | null;
  error: string | null;
  notConfigured: boolean;
}

export interface PortalResult {
  url: string | null;
  error: string | null;
  notConfigured: boolean;
}

interface BillingState {
  billing: WorkspaceBilling | null;
  isLoading: boolean;
  error: string | null;
  fetchBilling: (workspaceId: string) => Promise<WorkspaceBilling | null>;
  startCheckout: (workspaceId: string, planId: string) => Promise<CheckoutResult>;
  openBillingPortal: (workspaceId: string) => Promise<PortalResult>;
  reset: () => void;
}

const billingErrorMessage = async (error: any, fallback: string): Promise<{ status: number; message: string }> => {
  const response = error?.context;
  if (response && typeof response.clone === 'function') {
    try {
      const payload = await response.clone().json();
      const message = typeof payload?.error === 'string' ? payload.error.trim() : '';
      return {
        status: typeof response.status === 'number' ? response.status : 0,
        message: message || fallback,
      };
    } catch {
      // Non-JSON responses fall back to the generic error below.
    }
  }

  return {
    status: typeof response?.status === 'number' ? response.status : 0,
    message:
      typeof error?.message === 'string' && error.message ? error.message : fallback,
  };
};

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

  startCheckout: async (workspaceId, planId) => {
    if (!workspaceId || !planId) {
      return { url: null, error: 'Workspace and plan are required.', notConfigured: false };
    }

    try {
      const { data, error } = await supabase.functions.invoke('billing-checkout', {
        body: { workspaceId, planId },
      });

      if (error) {
        const failure = await billingErrorMessage(error, 'Checkout is not available right now.');
        return { url: null, error: failure.message, notConfigured: failure.status === 503 };
      }

      const url = typeof data?.url === 'string' && data.url ? data.url : null;
      if (!url) {
        return { url: null, error: 'Checkout is not available right now.', notConfigured: false };
      }

      return { url, error: null, notConfigured: false };
    } catch (error: any) {
      return {
        url: null,
        error: error?.message || 'Checkout is not available right now.',
        notConfigured: false,
      };
    }
  },

  openBillingPortal: async (workspaceId) => {
    if (!workspaceId) {
      return { url: null, error: 'Workspace is required.', notConfigured: false };
    }

    try {
      const { data, error } = await supabase.functions.invoke('billing-portal', {
        body: { workspaceId },
      });

      if (error) {
        const failure = await billingErrorMessage(error, 'Billing portal is not available right now.');
        return { url: null, error: failure.message, notConfigured: failure.status === 503 };
      }

      const url = typeof data?.url === 'string' && data.url ? data.url : null;
      if (!url) {
        return { url: null, error: 'Billing portal is not available right now.', notConfigured: false };
      }

      return { url, error: null, notConfigured: false };
    } catch (error: any) {
      return {
        url: null,
        error: error?.message || 'Billing portal is not available right now.',
        notConfigured: false,
      };
    }
  },

  reset: () => set({ billing: null, isLoading: false, error: null }),
}));
