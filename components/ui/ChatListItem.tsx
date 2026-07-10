// ============================================================
// ChatListItem — A single row in the chat list
// ============================================================

import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Avatar } from './Avatar';
import { Badge } from './Badge';
import { formatLastSeen } from '@/utils';
import type { Chat } from '@/types';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import type { SharedValue } from 'react-native-reanimated';

interface ChatListItemProps {
  chat: Chat;
  onPress: (chatId: string) => void;
}

export const ChatListItem = React.memo(function ChatListItem({ chat, onPress }: ChatListItemProps) {
  const { colors } = useAppTheme();

  const renderLeftActions = (prog: SharedValue<number>, drag: SharedValue<number>) => {
    return (
      <View style={[styles.rightActionContainer, { backgroundColor: '#FF3B30' }]}>
        <Ionicons name="trash-outline" size={24} color="#FFF" />
      </View>
    );
  };

  const renderRightActions = (prog: SharedValue<number>, drag: SharedValue<number>) => {
    return (
      <View style={[styles.leftActionContainer, { backgroundColor: colors.primary }]}>
        <Ionicons name="pin-outline" size={24} color="#FFF" />
      </View>
    );
  };

  // Use displayName if available, otherwise derive from participants
  const otherUser = chat.participants[0];
  const name = chat.displayName || (chat.isGroup ? chat.groupName || 'Группа' : otherUser?.name || 'Unknown');
  const avatar = chat.isGroup ? chat.groupAvatar : otherUser?.avatar;
  const isOnline = chat.isGroup ? false : otherUser?.isOnline || false;

  const lastMessageText = chat.lastMessage
    ? chat.lastMessage.type === 'text'
      ? chat.lastMessage.text
      : `[${chat.lastMessage.type}]`
    : 'Нет сообщений';

  const timeText = chat.lastMessage ? formatLastSeen(chat.lastMessage.createdAt) : '';

  return (
    <Swipeable
      renderLeftActions={renderLeftActions}
      renderRightActions={renderRightActions}
      overshootFriction={8}
    >
      <Pressable
        style={styles.container}
        onPress={() => onPress(chat.id)}
      >
        <View style={styles.avatarContainer}>
          <Avatar uri={avatar} name={name} size="md" showOnline isOnline={isOnline} />
        </View>

        <View style={styles.contentContainer}>
          <View style={styles.headerRow}>
            <Text style={[styles.nameText, { color: colors.text }]} numberOfLines={1}>
              {name}
            </Text>
            <Text style={[styles.timeText, { color: colors.textTertiary }]}>
              {timeText}
            </Text>
          </View>

          <View style={styles.messageRow}>
            <Text
              style={[
                styles.messageText,
                { color: chat.unreadCount > 0 ? colors.text : colors.textSecondary },
                chat.unreadCount > 0 && styles.messageTextUnread,
              ]}
              numberOfLines={2}
            >
              {lastMessageText}
            </Text>
            
            <View style={styles.metaContainer}>
              {chat.isSecret && (
                <Ionicons
                  name="lock-closed"
                  size={14}
                  color="#FF3B30"
                  style={styles.secretIcon}
                />
              )}
              {chat.isPinned && (
                <Ionicons
                  name="pin"
                  size={16}
                  color={colors.icon}
                  style={styles.pinIcon}
                />
              )}
              {chat.isMuted && (
                <Ionicons
                  name="volume-mute"
                  size={16}
                  color={colors.icon}
                  style={styles.muteIcon}
                />
              )}
              {chat.unreadCount > 0 && <Badge count={chat.unreadCount} size="sm" />}
            </View>
          </View>
        </View>
      </Pressable>
    </Swipeable>
  );
});

const styles = StyleSheet.create({
  rightActionContainer: {
    width: 80,
    justifyContent: 'center',
    alignItems: 'center',
  },
  leftActionContainer: {
    width: 80,
    justifyContent: 'center',
    alignItems: 'center',
  },
  container: {
    flexDirection: 'row',
    paddingHorizontal: Layout.spacing.lg,
    paddingVertical: Layout.spacing.md,
    alignItems: 'center',
  },
  avatarContainer: {
    marginRight: Layout.spacing.md,
  },
  contentContainer: {
    flex: 1,
    justifyContent: 'center',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  nameText: {
    fontSize: Layout.fontSize.lg,
    fontWeight: '600',
    flex: 1,
    marginRight: Layout.spacing.sm,
  },
  timeText: {
    fontSize: Layout.fontSize.xs,
  },
  messageRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  messageText: {
    fontSize: Layout.fontSize.md,
    flex: 1,
    marginRight: Layout.spacing.sm,
    lineHeight: 20,
  },
  messageTextUnread: {
    fontWeight: '500',
  },
  metaContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.xs,
  },
  secretIcon: {
    marginRight: 2,
  },
  pinIcon: {
    transform: [{ rotate: '45deg' }],
  },
  muteIcon: {
    marginLeft: 2,
  },
});
