import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';

const PENDING_INVITE_KEY = 'pending-workspace-invite';

export async function savePendingWorkspaceInvite(token: string): Promise<void> {
  try {
    await AsyncStorage.setItem(PENDING_INVITE_KEY, token);
  } catch {
    // Best-effort deep-link continuation.
  }
}

/** Called after login: joins the workspace that was opened before auth. */
export async function consumePendingWorkspaceInvite(): Promise<void> {
  try {
    const token = await AsyncStorage.getItem(PENDING_INVITE_KEY);
    if (!token) return;
    const { error } = await supabase.rpc('join_workspace_by_invite', { p_token: token });
    if (error) {
      if (__DEV__) {
        console.warn('[Workspace] Pending invite could not be applied:', error.message);
      }
      return;
    }
    await AsyncStorage.removeItem(PENDING_INVITE_KEY);
  } catch (error) {
    if (__DEV__) console.warn('[Workspace] Pending invite failed:', error);
  }
}
