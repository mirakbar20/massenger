// ============================================================
// ChatListItem — A single row in the chat list
// ============================================================

import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { Avatar } from './Avatar';
import { Badge } from './Badge';
import { formatMessageTime } from '@/utils';
import type { Chat, Message } from '@/types';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import type { SharedValue } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { useChatStore } from '@/store/useChatStore';
import { useAuthStore } from '@/store/useAuthStore';
import { platformAlert } from '@/lib/platformAlert';
import { useHaptics } from '@/hooks/useHaptics';

// Человекочитаемые подписи для вложений вместо сырых значений типа "[photo]".
const ATTACHMENT_META: Partial<Record<Message['type'], { icon: any; label: string }>> = {
  image: { icon: 'image-outline', label: 'Фото' },
  video: { icon: 'videocam-outline', label: 'Видео' },
  gif: { icon: 'film-outline', label: 'GIF' },
  sticker: { icon: 'happy-outline', label: 'Стикер' },
  voice: { icon: 'mic-outline', label: 'Голосовое сообщение' },
  file: { icon: 'document-outline', label: 'Файл' },
  poll: { icon: 'stats-chart-outline', label: 'Опрос' },
  task: { icon: 'checkbox-outline', label: 'Задача' },
  meeting: { icon: 'calendar-outline', label: 'Встреча' },
  code: { icon: 'code-slash-outline', label: 'Код' },
  link: { icon: 'link-outline', label: 'Ссылка' },
};

interface ChatListItemProps {
  chat: Chat;
  onPress: (chatId: string) => void;
  onLongPress?: (chat: Chat) => void;
  onDelete?: (chatId: string) => void;
  onPin?: (chatId: string, currentlyPinned: boolean) => void;
}

export const ChatListItem = React.memo(function ChatListItem({ chat, onPress, onLongPress, onDelete, onPin }: ChatListItemProps) {
  const { colors, isDark } = useAppTheme();
  const { trigger } = useHaptics();
  const [hovered, setHovered] = React.useState(false);
  const deleteMessage = useChatStore(state => state.deleteMessage);
  const draft = useChatStore(state => state.drafts[chat.id]);
  const currentUserId = useAuthStore(state => state.user?.id);
  // Свайп-панель 80px на 320-экране — это 25% ширины: жест «до раскрытия»
  // длиннее хода списка. Ужимаем до 22% ширины, сохраняя цель касания.
  const { width: windowWidth } = useWindowDimensions();
  const swipePaneWidth = Math.min(80, Math.round(windowWidth * 0.22));

  const renderLeftActions = (prog: SharedValue<number>, drag: SharedValue<number>) => {
    return (
      <Pressable
        style={[styles.rightActionContainer, { width: swipePaneWidth, backgroundColor: '#FF3B30' }]}
        onPress={() => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          onDelete?.(chat.id);
        }}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel="Удалить чат"
        accessibilityHint="Удаляет чат из вашего списка"
      >
        <Ionicons name="trash-outline" size={24} color="#FFF" />
      </Pressable>
    );
  };

  const renderRightActions = (prog: SharedValue<number>, drag: SharedValue<number>) => {
    return (
      <Pressable
        style={[styles.leftActionContainer, { width: swipePaneWidth, backgroundColor: colors.primary }]}
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          onPin?.(chat.id, chat.isPinned || false);
        }}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel={chat.isPinned ? 'Открепить чат' : 'Закрепить чат'}
      >
        <Ionicons name={chat.isPinned ? 'pin-outline' : 'pin'} size={24} color="#FFF" />
      </Pressable>
    );
  };

  // Use displayName if available, otherwise derive from participants
  const otherUser = chat.participants[0];
  const name = chat.displayName || (chat.isGroup ? chat.groupName || 'Группа' : otherUser?.name || 'Unknown');
  const avatar = chat.isGroup ? chat.groupAvatar : otherUser?.avatar;
  const isOnline = chat.isGroup ? false : otherUser?.isOnline || false;

  const lastMessage = chat.lastMessage;
  const isOwnLastMessage = Boolean(lastMessage && currentUserId && lastMessage.senderId === currentUserId);
  // В группах всегда показываем, кто говорил (в компактном стиле): «Вы: …» / «Имя: …»
  const senderPrefix = chat.isGroup && lastMessage
    ? isOwnLastMessage
      ? 'Вы: '
      : `${chat.participants.find(p => p.id === lastMessage.senderId)?.name || 'Участник'}: `
    : '';

  let previewText = 'Нет сообщений';
  let previewIcon: string | null = null;
  let previewDraft = false;

  if (draft) {
    previewDraft = true;
    previewIcon = 'create-outline';
    previewText = draft.replace(/\s+/g, ' ').trim();
  } else if (lastMessage) {
    const meta = ATTACHMENT_META[lastMessage.type];
    if (lastMessage.type === 'text') {
      previewText = senderPrefix + lastMessage.text;
    } else if (meta) {
      previewIcon = meta.icon;
      const body = lastMessage.text.trim();
      previewText = senderPrefix + (body || meta.label);
    } else {
      previewText = senderPrefix + lastMessage.text;
    }
  }

  // Время последнего сообщения: «14:30» сегодня, «Вчера», день недели, дата —
  // как привыкли читать список в other messenger apps.
  const timeText = lastMessage ? formatMessageTime(lastMessage.createdAt) : '';

  // Для замьюченных чатов счётчик серый — красный значок означает «важно».
  const mutedBadgeColor = isDark ? '#5B6673' : '#6B7280';
  const draftColor = isDark ? '#FF9E8A' : '#C2410C';
  const hasUnread = chat.unreadCount > 0;

  const chatAccessibilityLabel = [
    name,
    chat.isChannel ? 'канал' : chat.isGroup ? 'группа' : isOnline ? 'в сети' : null,
    chat.isSecret ? 'секретный чат' : null,
    chat.isPinned ? 'закреплён' : null,
    chat.isMuted ? 'без звука' : null,
    previewDraft ? `черновик: ${previewText}` : previewText,
    timeText,
    hasUnread ? `непрочитанных: ${chat.unreadCount}` : null,
  ].filter(Boolean).join('. ');

  return (
    <Swipeable
      renderLeftActions={renderLeftActions}
      renderRightActions={renderRightActions}
      overshootFriction={8}
    >
      <Pressable
        style={({ pressed }) => [
          styles.container,
          {
            backgroundColor: hasUnread && !chat.isMuted ? colors.primary + '16' : colors.surface + '55',
            borderColor: hovered && Platform.OS === 'web'
              ? colors.primary + '55'
              : hasUnread && !chat.isMuted
                ? colors.primary + '42'
                : colors.border + '88',
          },
          hovered && Platform.OS === 'web' && styles.containerHovered,
          pressed && styles.containerPressed,
        ]}
        onPress={() => {
          trigger('selection');
          onPress(chat.id);
        }}
        onLongPress={onLongPress ? () => {
          trigger('medium');
          onLongPress(chat);
        } : undefined}
        delayLongPress={350}
        onHoverIn={Platform.OS === 'web' ? () => setHovered(true) : undefined}
        onHoverOut={Platform.OS === 'web' ? () => setHovered(false) : undefined}
        accessibilityRole="button"
        accessibilityLabel={chatAccessibilityLabel}
        accessibilityHint={onLongPress ? 'Открывает чат. Доступны действия с чатом.' : 'Открывает чат.'}
        accessibilityActions={onLongPress ? [{ name: 'chatActions', label: 'Действия с чатом' }] : undefined}
        onAccessibilityAction={onLongPress ? (event) => {
          if (event.nativeEvent.actionName !== 'chatActions') return;
          trigger('medium');
          onLongPress(chat);
        } : undefined}
      >
        <View style={styles.avatarContainer}>
          <Avatar uri={avatar} name={name} size="md" showOnline isOnline={isOnline} />
        </View>

        <View style={styles.contentContainer}>
          <View style={styles.headerRow}>
            <Text style={[styles.nameText, { color: colors.text }]} numberOfLines={1}>
              {name}
            </Text>
            {chat.isChannel && lastMessage && (
              <Ionicons
                name="megaphone"
                size={13}
                color={colors.primary}
                style={styles.channelBadge}
                accessibilityLabel="Канал"
              />
            )}
            {chat.isMuted && (
              <Ionicons
                name="notifications-off-outline"
                size={13}
                color={colors.textTertiary}
                style={{ marginRight: 4 }}
              />
            )}
            <Text style={[styles.timeText, { color: hasUnread && !chat.isMuted ? colors.primary : colors.textTertiary }]}>
              {timeText}
            </Text>
          </View>

          <View style={styles.messageRow}>
            <View style={styles.previewContainer}>
              {previewIcon && (
                <Ionicons
                  name={previewIcon as any}
                  size={14}
                  color={previewDraft ? draftColor : colors.textTertiary}
                  style={styles.previewIcon}
                />
              )}
              <Text
                style={[
                  styles.messageText,
                  {
                    color: previewDraft
                      ? draftColor
                      : hasUnread
                        ? colors.text
                        : colors.textSecondary,
                  },
                  hasUnread && !previewDraft && styles.messageTextUnread,
                ]}
                numberOfLines={2}
              >
                {previewText}
              </Text>
            </View>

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
              {hasUnread && (
                <Badge
                  count={chat.unreadCount}
                  size="sm"
                  color={chat.isMuted ? mutedBadgeColor : undefined}
                />
              )}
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
    marginHorizontal: Layout.spacing.md,
    marginVertical: 4,
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: 10,
    alignItems: 'center',
    // 22 → 14: строка чата в компактном стиле — почти прямая, «капля» с радиусом 22 выглядела толще.
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  containerHovered: {
    transform: [{ translateX: 2 }],
  },
  containerPressed: {
    opacity: 0.72,
    transform: [{ scale: 0.992 }],
  },
  avatarContainer: {
    marginRight: Layout.spacing.md,
  },
  contentContainer: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    // reference: строка имени и превью стоят с зазором 2px (margin-межстрочный).
    marginBottom: 2,
  },
  nameText: {
    fontSize: 16,
    fontWeight: Layout.fontWeight.semibold,
    flex: 1,
    flexShrink: 1,
    marginRight: Layout.spacing.sm,
  },
  timeText: {
    fontSize: 12,
    fontWeight: Layout.fontWeight.regular,
    flexShrink: 0,
  },
  messageRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  previewContainer: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginRight: Layout.spacing.sm,
  },
  previewIcon: {
    // Центр иконки (14px) = центр строки 22px → top = (22-14)/2 = 4.
    marginTop: 4,
    marginRight: 4,
  },
  messageText: {
    // Тело списка compact UI: 16px / строка 22px.
    fontSize: 16,
    fontWeight: Layout.fontWeight.regular,
    flex: 1,
    flexShrink: 1,
    lineHeight: 22,
  },
  messageTextUnread: {
    fontWeight: Layout.fontWeight.medium,
  },
  metaContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    gap: Layout.spacing.xs,
  },
  secretIcon: {
    marginRight: 2,
  },
  channelBadge: {
    marginRight: 4,
  },
  pinIcon: {
    transform: [{ rotate: '45deg' }],
  },
  muteIcon: {
    marginLeft: 2,
  },
});
