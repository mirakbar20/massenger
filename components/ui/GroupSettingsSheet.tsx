// ============================================================
// GroupSettingsSheet — Bottom sheet for group chat settings
// ============================================================

import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, Switch, TextInput, ScrollView, Share } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BottomSheetModal, BottomSheetView, BottomSheetBackdrop } from '@gorhom/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Avatar } from './Avatar';
import type { User, UserRole } from '@/types';
import * as Clipboard from 'expo-clipboard';
import { platformAlert } from '@/lib/platformAlert';

interface GroupSettingsSheetProps {
  visible: boolean;
  onClose: () => void;
  groupName: string;
  groupAvatar?: string;
  description?: string;
  participants: (User & { role?: UserRole })[];
  currentUserId: string;
  isCurrentUserAdmin: boolean;
  onUpdateSettings: (settings: {
    name?: string;
    description?: string;
    onlyAdminsCanSend: boolean;
  }) => void;
  onKickMember: (userId: string) => void;
  onPromoteMember: (userId: string) => void;
  onDemoteMember: (userId: string) => void;
  onLeaveGroup: () => void;
  onInviteMember: () => void;
  onOpenMedia?: () => void;
  inviteLink?: string;
  initialOnlyAdminsCanSend?: boolean;
}

export function GroupSettingsSheet({
  visible,
  onClose,
  groupName,
  groupAvatar,
  description,
  participants,
  currentUserId,
  isCurrentUserAdmin,
  onUpdateSettings,
  onKickMember,
  onPromoteMember,
  onDemoteMember,
  onLeaveGroup,
  onInviteMember,
  onOpenMedia,
  inviteLink,
  initialOnlyAdminsCanSend = false,
}: GroupSettingsSheetProps) {
  const { colors } = useAppTheme();
  // 85% шит + home-индикатор: нижняя планка не перекрывает кнопку выхода.
  const insets = useSafeAreaInsets();
  const bottomSheetModalRef = React.useRef<BottomSheetModal>(null);

  const [editName, setEditName] = useState(groupName);
  const [editDescription, setEditDescription] = useState(description || '');
  const [onlyAdminsCanSend, setOnlyAdminsCanSend] = useState(false);
  const resolvedInviteLink = inviteLink || null;

  React.useEffect(() => {
    if (visible) {
      setEditName(groupName);
      setEditDescription(description || '');
      setOnlyAdminsCanSend(initialOnlyAdminsCanSend);
      bottomSheetModalRef.current?.present();
    } else {
      bottomSheetModalRef.current?.dismiss();
    }
  }, [visible, groupName, description, initialOnlyAdminsCanSend]);

  const handleSave = () => {
    if (isCurrentUserAdmin) {
      onUpdateSettings({
        name: editName !== groupName ? editName : undefined,
        description: editDescription !== description ? editDescription : undefined,
        onlyAdminsCanSend,
      });
    }
    onClose();
  };

  const getRoleBadge = (role?: UserRole) => {
    switch (role) {
      case 'owner':
        return { text: 'Владелец', color: '#FFD700', icon: 'crown' as const };
      case 'admin':
        return { text: 'Админ', color: '#A855F7', icon: 'shield-checkmark' as const };
      default:
        return null;
    }
  };

  const renderBackdrop = (props: any) => (
    <BottomSheetBackdrop {...props} appearsOnIndex={0} disappearsOnIndex={-1} />
  );

  return (
    <BottomSheetModal
      ref={bottomSheetModalRef}
      index={0}
      snapPoints={['85%']}
      bottomInset={insets.bottom}
      backdropComponent={renderBackdrop}
      backgroundStyle={{ backgroundColor: colors.surface }}
      handleIndicatorStyle={{ backgroundColor: colors.border }}
      onDismiss={onClose}
    >
      <BottomSheetView style={styles.container}>
        {/* Header */}
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.text }]}>Настройки группы</Text>
          <Pressable onPress={handleSave} hitSlop={8}>
            <Text style={[styles.saveButton, { color: colors.primary }]}>Сохранить</Text>
          </Pressable>
        </View>

        <ScrollView showsVerticalScrollIndicator={false}>
          {/* Group Info */}
          <View style={styles.section}>
            <View style={styles.groupInfo}>
              <Avatar name={groupName} uri={groupAvatar} size="xl" />
              <View style={styles.groupDetails}>
                <TextInput
                  style={[styles.nameInput, { color: colors.text, borderBottomColor: colors.border }]}
                  value={editName}
                  onChangeText={setEditName}
                  placeholder="Название группы"
                  placeholderTextColor={colors.textTertiary}
                  editable={isCurrentUserAdmin}
                />
                <TextInput
                  style={[styles.descriptionInput, { color: colors.textSecondary, borderBottomColor: colors.border }]}
                  value={editDescription}
                  onChangeText={setEditDescription}
                  placeholder="Описание группы (необязательно)"
                  placeholderTextColor={colors.textTertiary}
                  multiline
                  editable={isCurrentUserAdmin}
                />
              </View>
            </View>
          </View>

          {/* Permissions */}
          {isCurrentUserAdmin && (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>ПРАВА</Text>
              <View style={[styles.settingRow, { borderBottomColor: colors.border }]}>
                <View style={styles.settingInfo}>
                  <Ionicons name="chatbubbles-outline" size={20} color={colors.icon} />
                  <Text style={[styles.settingLabel, { color: colors.text }]}>Только админы могут писать</Text>
                </View>
                <Switch
                  value={onlyAdminsCanSend}
                  onValueChange={setOnlyAdminsCanSend}
                  trackColor={{ false: colors.border, true: colors.primary + '80' }}
                  thumbColor={onlyAdminsCanSend ? colors.primary : colors.icon}
                />
              </View>
            </View>
          )}

          {/* Invite Link Section */}
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>ССЫЛКА ДЛЯ ПРИГЛАШЕНИЯ</Text>
            <View style={[styles.settingRow, { borderBottomColor: colors.border, paddingVertical: 12 }]}>
              <View style={{ flex: 1, marginRight: 12 }}>
                <Text style={[styles.settingLabel, { color: resolvedInviteLink ? colors.text : colors.textSecondary, fontSize: 14 }]} numberOfLines={1}>
                  {resolvedInviteLink || 'Ссылка появится после загрузки чата'}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Pressable
                  style={{ padding: 6, backgroundColor: colors.surfaceSecondary, borderRadius: 8, opacity: resolvedInviteLink ? 1 : 0.4 }}
                  disabled={!resolvedInviteLink}
                  onPress={async () => {
                    if (!resolvedInviteLink) return;
                    await Clipboard.setStringAsync(resolvedInviteLink);
                    platformAlert('Скопировано', 'Ссылка приглашения скопирована в буфер обмена');
                  }}
                >
                  <Ionicons name="copy-outline" size={18} color={colors.primary} />
                </Pressable>
                <Pressable
                  style={{ padding: 6, backgroundColor: colors.surfaceSecondary, borderRadius: 8, opacity: resolvedInviteLink ? 1 : 0.4 }}
                  disabled={!resolvedInviteLink}
                  onPress={async () => {
                    if (!resolvedInviteLink) return;
                    await Share.share({ message: `Присоединяйтесь к нашей группе в Messenger: ${resolvedInviteLink}` });
                  }}
                >
                  <Ionicons name="share-social-outline" size={18} color={colors.primary} />
                </Pressable>
              </View>
            </View>
          </View>

          {/* Shared media */}
          {onOpenMedia ? (
            <View style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>МЕДИА</Text>
              <Pressable
                style={({ pressed }) => [
                  styles.settingRow,
                  { borderBottomColor: colors.border, opacity: pressed ? 0.7 : 1 },
                ]}
                onPress={onOpenMedia}
                accessibilityRole="button"
                accessibilityLabel="Открыть общие медиа группы"
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                  <Ionicons name="images-outline" size={20} color={colors.primary} style={{ marginRight: 12 }} />
                  <Text style={[styles.settingLabel, { color: colors.text }]}>Общие медиа</Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
              </Pressable>
            </View>
          ) : null}

          {/* Members */}
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
                УЧАСТНИКИ ({participants.length})
              </Text>
              {isCurrentUserAdmin && (
                <Pressable onPress={onInviteMember} hitSlop={8}>
                  <Ionicons name="person-add-outline" size={20} color={colors.primary} />
                </Pressable>
              )}
            </View>

            {participants.map((participant) => {
              const roleBadge = getRoleBadge(participant.role);
              const isCurrentUser = participant.id === currentUserId;

              return (
                <View
                  key={participant.id}
                  style={[styles.memberRow, { borderBottomColor: colors.border }]}
                >
                  <Avatar
                    name={participant.name}
                    uri={participant.avatar}
                    size="md"
                    showOnline
                    isOnline={participant.isOnline}
                  />
                  <View style={styles.memberInfo}>
                    <Text style={[styles.memberName, { color: colors.text }]}>
                      {participant.name}
                      {isCurrentUser && ' (Вы)'}
                    </Text>
                    {roleBadge && (
                      <View style={[styles.roleBadge, { backgroundColor: roleBadge.color + '20' }]}>
                        <Ionicons name={roleBadge.icon as any} size={12} color={roleBadge.color} />
                        <Text style={[styles.roleText, { color: roleBadge.color }]}>{roleBadge.text}</Text>
                      </View>
                    )}
                  </View>

                  {isCurrentUserAdmin && !isCurrentUser && participant.role !== 'owner' && (
                    <View style={styles.memberActions}>
                      {participant.role === 'member' ? (
                        <Pressable
                          style={styles.actionButton}
                          onPress={() => onPromoteMember(participant.id)}
                        >
                          <Ionicons name="arrow-up" size={16} color={colors.primary} />
                        </Pressable>
                      ) : (
                        <Pressable
                          style={styles.actionButton}
                          onPress={() => onDemoteMember(participant.id)}
                        >
                          <Ionicons name="arrow-down" size={16} color={colors.textSecondary} />
                        </Pressable>
                      )}
                      <Pressable
                        style={styles.actionButton}
                        onPress={() => onKickMember(participant.id)}
                      >
                        <Ionicons name="person-remove-outline" size={16} color="#EF4444" />
                      </Pressable>
                    </View>
                  )}
                </View>
              );
            })}
          </View>

          {/* Leave Group */}
          <View style={styles.section}>
            <Pressable
              style={[styles.leaveButton, { borderColor: '#EF4444' }]}
              onPress={onLeaveGroup}
            >
              <Ionicons name="exit-outline" size={20} color="#EF4444" />
              <Text style={[styles.leaveButtonText, { color: '#EF4444' }]}>Покинуть группу</Text>
            </Pressable>
          </View>
        </ScrollView>
      </BottomSheetView>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: Layout.spacing.lg,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Layout.spacing.lg,
  },
  title: {
    fontSize: Layout.fontSize.xl,
    fontWeight: 'bold',
  },
  saveButton: {
    fontSize: Layout.fontSize.md,
    fontWeight: '600',
  },
  section: {
    marginBottom: Layout.spacing.xl,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: Layout.spacing.sm,
  },
  groupInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.md,
  },
  groupDetails: {
    flex: 1,
  },
  nameInput: {
    fontSize: Layout.fontSize.lg,
    fontWeight: '600',
    paddingVertical: Layout.spacing.xs,
    borderBottomWidth: 1,
  },
  descriptionInput: {
    fontSize: Layout.fontSize.sm,
    paddingVertical: Layout.spacing.xs,
    borderBottomWidth: 1,
    marginTop: Layout.spacing.xs,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Layout.spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  settingInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
  },
  settingLabel: {
    fontSize: Layout.fontSize.md,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Layout.spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  memberInfo: {
    flex: 1,
    marginLeft: Layout.spacing.sm,
  },
  memberName: {
    fontSize: Layout.fontSize.md,
  },
  roleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Layout.radius.chip,
    marginTop: 4,
    gap: 4,
  },
  roleText: {
    fontSize: 11,
    fontWeight: '600',
  },
  memberActions: {
    flexDirection: 'row',
    gap: Layout.spacing.sm,
  },
  actionButton: {
    padding: Layout.spacing.xs,
  },
  leaveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Layout.spacing.md,
    borderRadius: Layout.radius.chip,
    borderWidth: StyleSheet.hairlineWidth,
    gap: Layout.spacing.sm,
  },
  leaveButtonText: {
    fontSize: Layout.fontSize.md,
    fontWeight: '600',
  },
});
