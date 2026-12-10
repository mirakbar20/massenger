import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  readIntegrationSecrets,
  removeIntegrationSecrets,
  saveIntegrationSecrets,
} from '@/lib/integrationSecrets';

export interface Integration {
  id: string;
  name: string;
  icon: string;
  description: string;
  status: 'Not connected' | 'Connected' | 'Needs attention';
  capabilities: string[];
  config: Record<string, string>;
  health?: 'unknown' | 'healthy' | 'error';
  healthError?: string;
  lastChecked?: string;
}

interface IntegrationState {
  integrations: Integration[];
  roadmapItems: string[];
  connectIntegration: (id: string, config?: Record<string, string>) => void;
  disconnectIntegration: (id: string) => void;
  updateConfig: (id: string, config: Record<string, string>) => void;
  addToRoadmap: (featureName: string) => void;
  setHealth: (id: string, health: 'unknown' | 'healthy' | 'error', error?: string) => void;
  hydrateSecrets: () => Promise<void>;
}

const INITIAL_INTEGRATIONS: Integration[] = [
  {
    id: 'github',
    name: 'GitHub',
    icon: 'logo-github',
    description: 'Sync pull requests, trigger deployments, and view release commits directly inside chat feeds.',
    status: 'Not connected',
    capabilities: ['Auto-link PRs', 'Build status updates', 'Code snippet review'],
    config: { repo: '', token: '' }
  },
  {
    id: 'jira',
    name: 'Jira',
    icon: 'albums-outline',
    description: 'Connect Jira issues, import sprint tasks into rooms, and sync workflow progress on cards.',
    status: 'Not connected',
    capabilities: ['Two-way issue sync', 'Sprint milestones tracking', 'Ticket cards embedding'],
    config: { email: '', token: '', domain: '' }
  },
  {
    id: 'linear',
    name: 'Linear',
    icon: 'shapes-outline',
    description: 'Fast project tracking integration for high-performance software engineering workspaces.',
    status: 'Not connected',
    capabilities: ['Instant cycle updates', 'Issue auto-creation', 'Team assignment notifications'],
    config: { token: '' }
  },
  {
    id: 'figma',
    name: 'Figma',
    icon: 'logo-figma',
    description: 'Link Figma files directly, embed live designs in discussions, and receive comment feeds.',
    status: 'Not connected',
    capabilities: ['Live canvas embed', 'Design comments stream', 'Inspect designs inline'],
    config: { fileUrl: '', token: '' }
  },
  {
    id: 'google-drive',
    name: 'Google Drive',
    icon: 'cloud-outline',
    description: 'Attach files from your Drive, collaborate on documents, and search storage in the group hub.',
    status: 'Not connected',
    capabilities: ['File search', 'Doc permissions grant', 'Shared drive sync'],
    config: { token: '', folderId: '' }
  },
  {
    id: 'notion',
    name: 'Notion',
    icon: 'book-outline',
    description: 'Link Notion pages, sync project wikis, and reference knowledge items.',
    status: 'Not connected',
    capabilities: ['Wiki link previews', 'Page editing from chats', 'Knowledge search shortcut'],
    config: { databaseId: '' }
  },
  {
    id: 'slack',
    name: 'Slack Bridge',
    icon: 'chatbubbles-outline',
    description: 'Bridge Slack channels to Nexus groups to communicate with clients and external partners.',
    status: 'Not connected',
    capabilities: ['Message bridging', 'Threads mirroring', 'Attachment forwarding'],
    config: { webhookUrl: '' }
  },
  {
    id: 'stripe',
    name: 'Stripe Payments',
    icon: 'card-outline',
    description: 'Accept client invoices, authorize milestones payouts, and manage escrow accounts.',
    status: 'Not connected',
    capabilities: ['In-chat invoices', 'Escrow locks', 'Automatic milestone payout'],
    config: { publishableKey: '', accountId: '' }
  },
  {
    id: 'kyc-provider',
    name: 'KYC Identity Check',
    icon: 'shield-checkmark-outline',
    description: 'Provide instant identity verification via secure biometric and document analysis.',
    status: 'Not connected',
    capabilities: ['Biometric audit', 'KYC compliance checks', 'Escrow verification'],
    config: { provider: 'Nexus Biometrics' }
  },
  {
    id: 'webhooks',
    name: 'Custom Webhooks',
    icon: 'git-network-outline',
    description: 'Trigger external systems or receive custom notifications using web request triggers.',
    status: 'Not connected',
    capabilities: ['Inbound message webhook', 'Outbound event dispatching', 'Payload formatting'],
    config: { secret: '', url: '' }
  }
];

const isSensitiveConfigKey = (key: string) =>
  /token|secret|password|api[-_]?key|private/i.test(key);

// Integration credentials must never be serialized into the default
// AsyncStorage persistence layer. Non-sensitive config is persisted; secrets
// live in SecureStore and are hydrated on startup.
const redactPersistedIntegrations = (state: IntegrationState) => ({
  integrations: state.integrations.map((item) => {
    const config = Object.fromEntries(
      Object.entries(item.config).map(([key, value]) => [
        key,
        isSensitiveConfigKey(key) ? '' : value,
      ])
    );
    return { ...item, config };
  }),
  roadmapItems: state.roadmapItems,
});

const integrationStorage = createJSONStorage(() => ({
  getItem: async (name: string) => {
    const raw = await AsyncStorage.getItem(name);
    if (!raw) return null;
    try {
      const persisted = JSON.parse(raw);
      if (persisted?.state?.integrations) {
        const safeState = redactPersistedIntegrations(persisted.state as IntegrationState);
        const safePayload = JSON.stringify({ ...persisted, state: safeState });
        // Also scrub credentials written by versions before this fix.
        if (safePayload !== raw) await AsyncStorage.setItem(name, safePayload);
        return safePayload;
      }
    } catch {
      // Let Zustand handle malformed persisted state as an empty store.
    }
    return raw;
  },
  setItem: (name: string, value: string) => AsyncStorage.setItem(name, value),
  removeItem: (name: string) => AsyncStorage.removeItem(name),
}));

export const useIntegrationStore = create<IntegrationState>()(
  persist(
    (set) => ({
      integrations: INITIAL_INTEGRATIONS,
      roadmapItems: [],

      connectIntegration: (id, config = {}) => {
        set((state) => ({
          integrations: state.integrations.map(item =>
            item.id === id ? { ...item, status: 'Connected', config: { ...item.config, ...config } } : item
          )
        }));
        void saveIntegrationSecrets(id, config);
      },

      disconnectIntegration: (id) => {
        set((state) => ({
          integrations: state.integrations.map(item =>
            item.id === id
              ? {
                  ...item,
                  status: 'Not connected',
                  health: 'unknown',
                  healthError: undefined,
                  config: Object.keys(item.config).reduce((acc, key) => ({ ...acc, [key]: '' }), {}),
                }
              : item
          )
        }));
        void removeIntegrationSecrets(id);
      },

      updateConfig: (id, config) => {
        set((state) => ({
          integrations: state.integrations.map(item =>
            item.id === id ? { ...item, config: { ...item.config, ...config } } : item
          )
        }));
        void saveIntegrationSecrets(id, config);
      },

      addToRoadmap: (featureName) => set((state) => {
        if (state.roadmapItems.includes(featureName)) return {};
        return { roadmapItems: [...state.roadmapItems, featureName] };
      }),
      setHealth: (id, health, error) => set((state) => ({
        integrations: state.integrations.map((item) => item.id === id
          ? {
              ...item,
              health,
              healthError: health === 'error' ? (error || 'Проверка не удалась') : undefined,
              lastChecked: new Date().toISOString(),
            }
          : item),
      })),
      hydrateSecrets: async () => {
        const secrets = await readIntegrationSecrets();
        if (Object.keys(secrets).length === 0) return;
        set((state) => ({
          integrations: state.integrations.map((item) => {
            const extra = secrets[item.id];
            if (!extra) return item;
            return {
              ...item,
              status: 'Connected',
              config: { ...item.config, ...extra },
            };
          }),
        }));
      },
    }),
    {
      name: 'integration-storage',
      storage: integrationStorage,
      partialize: redactPersistedIntegrations,
    }
  )
);
