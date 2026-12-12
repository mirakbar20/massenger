import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import * as ExpoLinking from 'expo-linking';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Avatar } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { platformAlert } from '@/lib/platformAlert';
import { useAuthStore } from '@/store/useAuthStore';
import { useOrgStore } from '@/store/useOrgStore';

interface MemberRow {
  user_id: string;
  role: 'owner' | 'admin' | 'member' | 'guest';
  username?: string;
  name?: string;
  avatar?: string;
}

interface InviteRow {
  id: string;
  token: string;
  role: string;
  uses: number;
  max_uses: number;
  expires_at: string;
  created_at: string;
  revoked: boolean;
}

const ROLE_LABELS: Record<string, string> = {
  owner: 'Владелец',
  admin: 'Админ',
  member: 'Участник',
  guest: 'Гость',
};

interface AuditRow {
  id: string;
  action: string;
  metadata: Record<string, any>;
  createdAt: string;
  actorName?: string;
  targetName?: string;
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  member_added: 'Добавлен участник',
  member_role_changed: 'Изменена роль',
  member_removed: 'Удалён участник',
  workspace_renamed: 'Переименован workspace',
};

function auditIcon(action: string): React.ComponentProps<typeof Ionicons>['name'] {
  switch (action) {
    case 'member_added':
      return 'person-add-outline';
    case 'member_role_changed':
      return 'shield-outline';
    case 'member_removed':
      return 'person-remove-outline';
    case 'workspace_renamed':
      return 'create-outline';
    default:
      return 'time-outline';
  }
}

function auditDetails(row: AuditRow): string | null {
  const data = row.metadata || {};
  const target = row.targetName || 'Пользователь';
  switch (row.action) {
    case 'member_added':
    case 'member_removed': {
      const role = data.role ? ROLE_LABELS[data.role] || data.role : '';
      return role ? `${target} · ${role}` : target;
    }
    case 'member_role_changed': {
      const oldRole = data.old_role ? ROLE_LABELS[data.old_role] || data.old_role : '—';
      const newRole = data.new_role ? ROLE_LABELS[data.new_role] || data.new_role : '—';
      return `${target}: ${oldRole} → ${newRole}`;
    }
    case 'workspace_renamed':
      return data.old_name && data.new_name ? `${data.old_name} → ${data.new_name}` : null;
    default:
      return null;
  }
}

function formatAuditTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return 'только что';
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} дн назад`;
  return date.toLocaleDateString('ru-RU');
}

function formatInviteDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('ru-RU');
}

function getInviteStatus(invite: InviteRow): { label: string; inactive: boolean } {
  const expiresAt = new Date(invite.expires_at).getTime();
  const expired = !Number.isNaN(expiresAt) && expiresAt <= Date.now();
  const exhausted = invite.uses >= invite.max_uses;
  if (expired && exhausted) return { label: 'истекло и исчерпано', inactive: true };
  if (expired) return { label: 'истекло', inactive: true };
  if (exhausted) return { label: 'исчерпано', inactive: true };
  return { label: '', inactive: false };
}

export default function WorkspaceSettingsScreen() {
  const { colors } = useAppTheme();
  const params = useLocalSearchParams<{ id?: string }>();
  const workspaceId = typeof params.id === 'string' ? params.id : '';
  const user = useAuthStore((state) => state.user);
  const { workspaces, fetchWorkspaces, setActiveWorkspace } = useOrgStore();
  const workspace = workspaces.find((item) => item.id === workspaceId);

  const [name, setName] = useState(workspace?.name || '');
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [invitesLoading, setInvitesLoading] = useState(true);
  const [invitesError, setInvitesError] = useState<string | null>(null);
  const [revokingInviteId, setRevokingInviteId] = useState<string | null>(null);
  const [isCreatingInvite, setIsCreatingInvite] = useState(false);
  const [auditRows, setAuditRows] = useState<AuditRow[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const myRole = members.find((member) => member.user_id === user?.id)?.role || workspace?.role || 'member';
  const isAdmin = myRole === 'owner' || myRole === 'admin';
  const isOwner = myRole === 'owner';

  const load = useCallback(async () => {
    if (!workspaceId) return;
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('workspace_members')
        .select('user_id, role, profiles(id, username, full_name, avatar_url)')
        .eq('workspace_id', workspaceId);
      if (error) throw error;
      setMembers(
        (data || []).map((row: any) => ({
          user_id: row.user_id,
          role: row.role,
          username: row.profiles?.username,
          name: row.profiles?.full_name || row.profiles?.username,
          avatar: row.profiles?.avatar_url,
        })),
      );

      if (isAdmin) {
        setInvitesLoading(true);
        setInvitesError(null);
        try {
          const { data: inviteRows, error: inviteError } = await supabase
            .from('workspace_invites')
            .select('id, token, role, uses, max_uses, expires_at, created_at, revoked')
            .eq('workspace_id', workspaceId)
            .eq('revoked', false)
            .order('created_at', { ascending: false });
          if (inviteError) throw inviteError;
          setInvites((inviteRows || []) as InviteRow[]);
        } catch (error: any) {
          if (__DEV__) console.warn('[Workspace] Failed to load invites:', error);
          setInvites([]);
          setInvitesError(error?.message || 'Не удалось загрузить приглашения.');
        } finally {
          setInvitesLoading(false);
        }
      } else {
        setInvites([]);
        setInvitesError(null);
        setInvitesLoading(false);
      }

      if (isAdmin) {
        setAuditLoading(true);
        setAuditError(null);
        try {
          const { data: logRows, error: logError } = await supabase
            .from('workspace_audit_log')
            .select('id, action, metadata, created_at, actor_id, target_user_id')
            .eq('workspace_id', workspaceId)
            .order('created_at', { ascending: false })
            .limit(20);
          if (logError) throw logError;

          const profileIds = Array.from(
            new Set(
              (logRows || [])
                .flatMap((row: any) => [row.actor_id, row.target_user_id])
                .filter((id: any): id is string => typeof id === 'string' && id.length > 0),
            ),
          );
          const profileNames = new Map<string, string>();
          if (profileIds.length > 0) {
            const { data: profileRows } = await supabase
              .from('profiles')
              .select('id, username, full_name')
              .in('id', profileIds);
            (profileRows || []).forEach((profile: any) => {
              profileNames.set(profile.id, profile.full_name || profile.username || 'Пользователь');
            });
          }

          setAuditRows(
            (logRows || []).map((row: any) => ({
              id: row.id,
              action: row.action,
              metadata: row.metadata || {},
              createdAt: row.created_at,
              actorName: row.actor_id ? profileNames.get(row.actor_id) || 'Пользователь' : undefined,
              targetName: row.target_user_id ? profileNames.get(row.target_user_id) || 'Пользователь' : undefined,
            })),
          );
        } catch (error: any) {
          if (__DEV__) console.warn('[Workspace] Failed to load audit log:', error);
          setAuditRows([]);
          setAuditError(error?.message || 'Не удалось загрузить журнал действий.');
        } finally {
          setAuditLoading(false);
        }
      } else {
        setAuditRows([]);
        setAuditError(null);
        setAuditLoading(false);
      }
    } catch (error) {
      if (__DEV__) console.warn('[Workspace] Failed to load:', error);
    } finally {
      setIsLoading(false);
    }
  }, [workspaceId, isAdmin]);

  useEffect(() => {
    setName(workspace?.name || '');
  }, [workspace?.name]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveName = async () => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === workspace?.name) return;
    setIsSaving(true);
    try {
      const { error } = await supabase
        .from('workspaces')
        .update({ name: trimmed, updated_at: new Date().toISOString() })
        .eq('id', workspaceId);
      if (error) throw error;
      await fetchWorkspaces();
      void load();
      platformAlert('Сохранено', 'Название рабочего пространства обновлено.');
    } catch (error: any) {
      platformAlert('Ошибка', error?.message || 'Не удалось сохранить название.');
    } finally {
      setIsSaving(false);
    }
  };

  const createInvite = async () => {
    if (isCreatingInvite) return;
    setIsCreatingInvite(true);
    try {
      const { data, error } = await supabase.rpc('create_workspace_invite', {
        p_workspace_id: workspaceId,
        p_role: 'member',
      });
      if (error || !data) {
        platformAlert('Ошибка', error?.message || 'Не удалось создать приглашение.');
        return;
      }
      const link = ExpoLinking.createURL(`/workspace/join/${data}`);
      await Clipboard.setStringAsync(link);
      platformAlert('Приглашение скопировано', link);
      await load();
    } finally {
      setIsCreatingInvite(false);
    }
  };

  const copyInviteLink = async (invite: InviteRow) => {
    const link = ExpoLinking.createURL(`/workspace/join/${invite.token}`);
    try {
      await Clipboard.setStringAsync(link);
      platformAlert('Ссылка скопирована', link);
    } catch (error: any) {
      platformAlert('Ошибка', error?.message || 'Не удалось скопировать ссылку.');
    }
  };

  const revokeInvite = (invite: InviteRow) => {
    if (revokingInviteId) return;
    platformAlert(
      'Отозвать приглашение',
      'Ссылка перестанет работать, приглашение исчезнет из списка активных.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Отозвать',
          style: 'destructive',
          onPress: async () => {
            setRevokingInviteId(invite.id);
            try {
              const { error } = await supabase
                .from('workspace_invites')
                .update({ revoked: true })
                .eq('workspace_id', workspaceId)
                .eq('id', invite.id);
              if (error) throw error;
              await load();
            } catch (error: any) {
              platformAlert('Ошибка', error?.message || 'Не удалось отозвать приглашение.');
            } finally {
              setRevokingInviteId(null);
            }
          },
        },
      ],
    );
  };

  const changeRole = async (member: MemberRow, role: 'admin' | 'member') => {
    if (member.role === 'owner') return;
    const { error } = await supabase
      .from('workspace_members')
      .update({ role })
      .eq('workspace_id', workspaceId)
      .eq('user_id', member.user_id);
    if (error) {
      platformAlert('Ошибка', error.message);
      return;
    }
    void load();
  };

  const removeMember = async (member: MemberRow) => {
    if (member.role === 'owner') return;
    platformAlert('Удалить участника', `${member.name || 'Участник'} потеряет доступ к workspace.`, [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Удалить',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase
            .from('workspace_members')
            .delete()
            .eq('workspace_id', workspaceId)
            .eq('user_id', member.user_id);
          if (error) platformAlert('Ошибка', error.message);
          else void load();
        },
      },
    ]);
  };

  const leaveWorkspace = async () => {
    if (!user || isOwner) return;
    const { error } = await supabase
      .from('workspace_members')
      .delete()
      .eq('workspace_id', workspaceId)
      .eq('user_id', user.id);
    if (error) {
      platformAlert('Ошибка', error.message);
      return;
    }
    await fetchWorkspaces();
    setActiveWorkspace(useOrgStore.getState().workspaces[0]?.id || '');
    router.replace('/projects' as any);
  };

  const deleteWorkspace = async () => {
    if (!isOwner) return;
    platformAlert('Удалить workspace', 'Проекты и задачи потеряют привязку к workspace. Это действие необратимо.', [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Удалить',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.from('workspaces').delete().eq('id', workspaceId);
          if (error) {
            platformAlert('Ошибка', error.message);
            return;
          }
          await fetchWorkspaces();
          router.replace('/projects' as any);
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <Pressable onPress={() => router.back()} hitSlop={12} style={styles.back}>
          <Ionicons name="chevron-back" size={26} color={colors.primary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Рабочее пространство</Text>
        <View style={styles.back} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.label, { color: colors.textSecondary }]}>Название</Text>
        <View style={styles.nameRow}>
          <TextInput
            value={name}
            onChangeText={setName}
            editable={isAdmin}
            style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surface }]}
          />
          {isAdmin && (
            <Pressable
              onPress={saveName}
              disabled={isSaving}
              style={[styles.saveBtn, { backgroundColor: colors.primary, opacity: isSaving ? 0.6 : 1 }]}
            >
              <Ionicons name="checkmark" size={20} color="#fff" />
            </Pressable>
          )}
        </View>
        <Text style={[styles.roleHint, { color: colors.textTertiary }]}>
          Ваша роль: {ROLE_LABELS[myRole] || myRole}
        </Text>

        <Pressable
          style={[styles.inviteBtn, { borderColor: colors.border, marginTop: Layout.spacing.md }]}
          onPress={() => router.push(`/workspace/billing?id=${workspaceId}` as any)}
        >
          <Ionicons name="card-outline" size={18} color={colors.primary} />
          <Text style={[styles.inviteBtnText, { color: colors.primary }]}>Тариф и лимиты</Text>
        </Pressable>

        {isAdmin && (
          <Pressable
            style={[styles.inviteBtn, { borderColor: colors.border, marginTop: Layout.spacing.sm }]}
            onPress={() => router.push(`/workspace/analytics?id=${workspaceId}` as any)}
          >
            <Ionicons name="stats-chart-outline" size={18} color={colors.primary} />
            <Text style={[styles.inviteBtnText, { color: colors.primary }]}>Аналитика</Text>
          </Pressable>
        )}

        {isAdmin && (
          <Pressable
            style={[styles.inviteBtn, { borderColor: colors.border, marginTop: Layout.spacing.sm }]}
            onPress={() => router.push(`/workspace/reports?id=${workspaceId}` as any)}
          >
            <Ionicons name="flag-outline" size={18} color={colors.primary} />
            <Text style={[styles.inviteBtnText, { color: colors.primary }]}>Жалобы</Text>
          </Pressable>
        )}

        {isAdmin && (
          <View style={styles.inviteBox}>
            <Pressable
              style={[styles.inviteBtn, { borderColor: colors.border, opacity: isCreatingInvite ? 0.6 : 1 }]}
              onPress={createInvite}
              disabled={isCreatingInvite}
            >
              {isCreatingInvite ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Ionicons name="link-outline" size={18} color={colors.primary} />
              )}
              <Text style={[styles.inviteBtnText, { color: colors.primary }]}>Создать и скопировать приглашение</Text>
            </Pressable>

            <View style={styles.inviteSectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Активные приглашения</Text>
              {!invitesLoading && !invitesError ? (
                <Text style={[styles.sectionCount, { color: colors.textSecondary }]}>{invites.length}</Text>
              ) : null}
            </View>

            {invitesLoading ? (
              <ActivityIndicator color={colors.primary} style={styles.inviteLoader} />
            ) : invitesError ? (
              <Text style={[styles.inviteStateText, { color: '#EF4444' }]}>{invitesError}</Text>
            ) : invites.length === 0 ? (
              <Text style={[styles.inviteStateText, { color: colors.textSecondary }]}>Нет активных приглашений.</Text>
            ) : (
              invites.map((invite) => {
                const status = getInviteStatus(invite);
                const isRevoking = revokingInviteId === invite.id;
                return (
                  <View key={invite.id} style={[styles.inviteRow, { borderColor: colors.border }]}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        style={[styles.inviteRole, { color: status.inactive ? colors.textTertiary : colors.text }]}
                      >
                        {ROLE_LABELS[invite.role] || invite.role}
                      </Text>
                      <Text
                        style={[
                          styles.inviteRowMeta,
                          { color: status.inactive ? '#EF4444' : colors.textSecondary },
                        ]}
                        numberOfLines={1}
                      >
                        {invite.uses}/{invite.max_uses} исп. · до {formatInviteDate(invite.expires_at)}
                        {status.label ? ` · ${status.label}` : ''}
                      </Text>
                    </View>
                    <View style={styles.inviteActions}>
                      <Pressable hitSlop={8} onPress={() => copyInviteLink(invite)}>
                        <Ionicons name="copy-outline" size={18} color={colors.primary} />
                      </Pressable>
                      <Pressable hitSlop={8} disabled={isRevoking} onPress={() => revokeInvite(invite)}>
                        {isRevoking ? (
                          <ActivityIndicator size="small" color="#EF4444" />
                        ) : (
                          <Ionicons name="close-circle-outline" size={19} color="#EF4444" />
                        )}
                      </Pressable>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        )}

        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Участники</Text>
          <Text style={[styles.sectionCount, { color: colors.textSecondary }]}>{members.length}</Text>
        </View>

        {isLoading ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 16 }} />
        ) : (
          members.map((member) => (
            <View key={member.user_id} style={[styles.memberRow, { borderColor: colors.border }]}>
              <Avatar uri={member.avatar} name={member.name || member.username || '?'} size="sm" />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.memberName, { color: colors.text }]} numberOfLines={1}>
                  {member.name || member.username || 'Пользователь'}
                  {member.user_id === user?.id ? ' (вы)' : ''}
                </Text>
                <Text style={[styles.memberRole, { color: colors.textSecondary }]}>
                  {ROLE_LABELS[member.role] || member.role}
                </Text>
              </View>
              {isAdmin && member.role !== 'owner' && member.user_id !== user?.id && (
                <View style={styles.memberActions}>
                  <Pressable
                    hitSlop={6}
                    onPress={() => changeRole(member, member.role === 'admin' ? 'member' : 'admin')}
                  >
                    <Ionicons
                      name={member.role === 'admin' ? 'shield-outline' : 'shield-checkmark-outline'}
                      size={19}
                      color={colors.primary}
                    />
                  </Pressable>
                  <Pressable hitSlop={6} onPress={() => removeMember(member)}>
                    <Ionicons name="person-remove-outline" size={19} color="#EF4444" />
                  </Pressable>
                </View>
              )}
            </View>
          ))
        )}

        {isAdmin && (
          <>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.text }]}>Журнал действий</Text>
              <Text style={[styles.sectionCount, { color: colors.textSecondary }]}>последние 20</Text>
            </View>
            {isLoading || auditLoading ? (
              <ActivityIndicator color={colors.primary} style={{ marginTop: 12 }} />
            ) : auditError ? (
              <Text style={[styles.auditError, { color: '#EF4444' }]}>{auditError}</Text>
            ) : auditRows.length === 0 ? (
              <Text style={[styles.auditEmpty, { color: colors.textSecondary }]}>Пока нет записей.</Text>
            ) : (
              auditRows.map((row) => (
                <View key={row.id} style={[styles.auditRow, { borderColor: colors.border }]}>
                  <View style={[styles.auditIcon, { backgroundColor: colors.surfaceSecondary }]}>
                    <Ionicons name={auditIcon(row.action)} size={16} color={colors.textSecondary} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.auditAction, { color: colors.text }]}>
                      {AUDIT_ACTION_LABELS[row.action] || row.action}
                    </Text>
                    <Text style={[styles.auditMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                      {row.actorName || 'Система'} · {formatAuditTime(row.createdAt)}
                    </Text>
                    {auditDetails(row) ? (
                      <Text style={[styles.auditDetails, { color: colors.textTertiary }]} numberOfLines={2}>
                        {auditDetails(row)}
                      </Text>
                    ) : null}
                  </View>
                </View>
              ))
            )}
          </>
        )}

        <View style={[styles.dangerZone, { borderColor: colors.border }]}>
          {!isOwner && user && (
            <Pressable style={styles.dangerBtn} onPress={leaveWorkspace}>
              <Ionicons name="exit-outline" size={18} color="#F59E0B" />
              <Text style={[styles.dangerText, { color: '#F59E0B' }]}>Покинуть workspace</Text>
            </Pressable>
          )}
          {isOwner && (
            <Pressable style={styles.dangerBtn} onPress={deleteWorkspace}>
              <Ionicons name="trash-outline" size={18} color="#EF4444" />
              <Text style={[styles.dangerText, { color: '#EF4444' }]}>Удалить workspace</Text>
            </Pressable>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  back: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: Layout.fontWeight.semibold },
  content: { padding: Layout.spacing.lg, paddingBottom: Layout.spacing.xl * 2 },
  label: { fontSize: 12, marginBottom: 6, fontWeight: Layout.fontWeight.semibold },
  nameRow: { flexDirection: 'row', gap: 8 },
  input: { flex: 1, borderWidth: 1, borderRadius: Layout.radius.md, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  saveBtn: { width: 42, borderRadius: Layout.radius.md, alignItems: 'center', justifyContent: 'center' },
  roleHint: { fontSize: 12, marginTop: 6 },
  inviteBox: { marginTop: Layout.spacing.lg, gap: 6 },
  inviteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: Layout.radius.md,
    paddingVertical: 10,
  },
  inviteBtnText: { fontSize: 13, fontWeight: Layout.fontWeight.semibold },
  inviteSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Layout.spacing.sm,
  },
  inviteLoader: { marginVertical: 10 },
  inviteStateText: { fontSize: 12, paddingVertical: 6 },
  inviteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 9,
  },
  inviteRole: { fontSize: 13, fontWeight: Layout.fontWeight.semibold },
  inviteRowMeta: { fontSize: 11, marginTop: 2 },
  inviteActions: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: Layout.spacing.xl,
    marginBottom: Layout.spacing.sm,
  },
  sectionTitle: { fontSize: 15, fontWeight: Layout.fontWeight.bold },
  sectionCount: { fontSize: 12 },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 10,
  },
  memberName: { fontSize: 14, fontWeight: Layout.fontWeight.semibold },
  memberRole: { fontSize: 11, marginTop: 2 },
  memberActions: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  auditRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: 9,
  },
  auditIcon: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  auditAction: { fontSize: 13, fontWeight: Layout.fontWeight.semibold },
  auditMeta: { fontSize: 11, marginTop: 2 },
  auditDetails: { fontSize: 11, marginTop: 2 },
  auditEmpty: { fontSize: 12, paddingVertical: 6 },
  auditError: { fontSize: 12, paddingVertical: 6 },
  dangerZone: { marginTop: Layout.spacing.xl, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Layout.spacing.md },
  dangerBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  dangerText: { fontSize: 14, fontWeight: Layout.fontWeight.semibold },
});
