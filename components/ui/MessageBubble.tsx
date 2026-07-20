// ============================================================
// MessageBubble — Individual message component in a chat
// ============================================================

import React from 'react';
import { View, Text, StyleSheet, Pressable, Platform } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { Image as ExpoImage } from 'expo-image';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import type { Message } from '@/types';
import { formatMessageTime } from '@/utils';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from './Avatar';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useChatStore } from '@/store/useChatStore';
import { useAuthStore } from '@/store/useAuthStore';
import { translateText } from '@/utils/translation';
import { ActivityIndicator } from 'react-native';

interface MessageBubbleProps {
  message: Message;
  isOwn: boolean;
  showTail?: boolean;
  isGroup?: boolean;
  senderName?: string;
  senderAvatar?: string;
  isMasked?: boolean;
  repliedMessage?: Message;
  animateEntry?: boolean;
  onLongPress?: (message: Message) => void;
  onSwipeToReply?: (message: Message) => void;
}

export const MessageBubble = React.memo(function MessageBubble({
  message,
  isOwn,
  showTail = true,
  isGroup,
  senderName,
  senderAvatar,
  isMasked,
  repliedMessage,
  animateEntry = false,
  onLongPress,
  onSwipeToReply,
}: MessageBubbleProps) {
  const { colors, isDark } = useAppTheme();
  const [isRevealed, setIsRevealed] = React.useState(false);
  // Granular selectors: only re-render this bubble when these specific
  // settings change, not on every unrelated settings mutation.
  const nativeLanguage = useSettingsStore((s) => s.nativeLanguage);
  const autoTranslatePremium = useSettingsStore((s) => s.autoTranslatePremium);
  const reduceAnimations = useSettingsStore((s) => s.reduceAnimations || s.lowPowerMode);
  const updateMessage = useChatStore(state => state.updateMessage);
  const toggleReaction = useChatStore(state => state.toggleReaction);
  const myId = useAuthStore(state => state.user?.id);
  const [isTranslating, setIsTranslating] = React.useState(false);
  const [showOriginal, setShowOriginal] = React.useState(false);

  const handleTranslate = async () => {
    if (isTranslating || message.translatedText) return;
    setIsTranslating(true);
    try {
      const translated = await translateText(message.text || '', nativeLanguage);
      if (translated && message.chatId && message.id) {
        updateMessage(message.chatId, message.id, { translatedText: translated });
      }
    } catch (e) {
      // Missing API key / network — never let it become an unhandled rejection.
      if (__DEV__) console.warn('[Translate] failed:', e);
    } finally {
      setIsTranslating(false);
    }
  };

  // Auto-translate for premium if not own. Only attempts when a translation
  // key is configured, and always via the caught handler above.
  React.useEffect(() => {
    const hasKey = !!process.env.EXPO_PUBLIC_GOOGLE_API_KEY;
    if (hasKey && autoTranslatePremium && !isOwn && message.text && !message.translatedText && !isTranslating) {
      handleTranslate();
    }
  }, [autoTranslatePremium, isOwn, message.text, message.translatedText]);

  const renderLeftActions = () => {
    return (
      <View style={{ justifyContent: 'center', paddingLeft: 16 }}>
        <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.1)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="arrow-undo" size={20} color={colors.textSecondary} />
        </View>
      </View>
    );
  };

  return (
    <Animated.View
      entering={animateEntry && !reduceAnimations ? FadeInDown.duration(300).springify() : undefined}
      style={[
        styles.container,
        isOwn ? styles.containerOwn : styles.containerOther,
      ]}
    >
      {isGroup && !isOwn && (
        <View style={styles.groupAvatarContainer}>
          {showTail ? (
            <Avatar uri={senderAvatar} name={senderName || 'User'} size="sm" />
          ) : (
            <View style={{ width: 28 }} />
          )}
        </View>
      )}
      
      <View style={{ flex: 1, alignItems: isOwn ? 'flex-end' : 'flex-start' }}>
        {/* Ширина ограничивается здесь: у этой View родитель имеет
            определённую ширину, поэтому проценты работают и на web */}
        <View style={{ maxWidth: '80%' }}>
        <ReanimatedSwipeable
          renderLeftActions={renderLeftActions}
          onSwipeableOpen={(direction) => {
            if (direction === 'left' && onSwipeToReply) {
              onSwipeToReply(message);
            }
          }}
          friction={2}
          leftThreshold={40}
        >
          <Pressable
            onLongPress={() => onLongPress?.(message)}
        onPressIn={() => setIsRevealed(true)}
        onPressOut={() => setIsRevealed(false)}
        delayLongPress={500}
        style={[
          styles.bubble,
          isOwn
            ? [styles.bubbleOwn, { backgroundColor: colors.primary }]
            : [styles.bubbleOther, { backgroundColor: colors.surfaceSecondary }],
          showTail && (isOwn ? styles.tailOwn : { borderBottomLeftRadius: 0 }),
        ]}
      >
        {/* Render tail for other user as a separate absolute view */}
        {!isOwn && showTail && (
          <View style={[styles.tailOtherView, { borderRightColor: colors.surfaceSecondary }]} />
        )}
        
        {isGroup && !isOwn && showTail && (
          <Text style={[styles.senderName, { color: colors.primary }]}>{senderName}</Text>
        )}
        
        {repliedMessage && (
          <View style={[styles.replyBubble, { borderLeftColor: colors.textSecondary }]}>
            <Text style={[styles.replyName, { color: colors.textSecondary }]}>В ответ на сообщение</Text>
            <Text style={[styles.replyText, { color: colors.textTertiary }]} numberOfLines={1}>
              {repliedMessage.text || 'Вложение'}
            </Text>
          </View>
        )}

        {message.type === 'text' || !message.type ? (
          <>
            <Text
              style={[
                styles.messageText,
                { color: isOwn ? '#FFFFFF' : colors.text },
                isMasked && !isRevealed && { opacity: 0.8 },
              ]}
            >
              {isMasked && !isRevealed 
                ? (message.translatedText && !showOriginal ? message.translatedText : message.text).replace(/./g, '█') 
                : (message.translatedText && !showOriginal ? message.translatedText : message.text)}
            </Text>
            {/* Translate Actions */}
            {!isOwn && message.text && (
              <View style={styles.translateContainer}>
                {isTranslating ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : message.translatedText ? (
                  <Pressable onPress={() => setShowOriginal(!showOriginal)}>
                    <Text style={[styles.translateBtnText, { color: colors.primary }]}>
                      {showOriginal ? 'Показать перевод' : 'Показать оригинал'}
                    </Text>
                  </Pressable>
                ) : !autoTranslatePremium ? (
                  <Pressable onPress={handleTranslate}>
                    <Text style={[styles.translateBtnText, { color: colors.primary }]}>
                      Aa Перевести ({nativeLanguage.toUpperCase()})
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            )}
          </>
          ) : message.type === 'image' || message.type === 'gif' ? (
            <View style={styles.imageContainer}>
              <ExpoImage
                source={{ uri: message.text }}
                style={[styles.messageImage, isMasked && !isRevealed && { opacity: 0.1 }]}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={150}
              />
              {isMasked && !isRevealed && (
                 <View style={styles.maskedOverlay}>
                   <Ionicons name="eye-off" size={24} color="#FFF" />
                 </View>
              )}
            </View>
          ) : message.type === 'voice' ? (
            <View style={styles.voiceContainer}>
              <Ionicons 
                name="play-circle" 
                size={32} 
                color={isOwn ? '#FFFFFF' : colors.primary} 
              />
              <View style={styles.voiceProgress}>
                <View style={[styles.voiceProgressBar, { backgroundColor: isOwn ? 'rgba(255,255,255,0.3)' : colors.border }]}>
                  <View style={[styles.voiceProgressFill, { backgroundColor: isOwn ? '#FFFFFF' : colors.primary, width: '30%' }]} />
                </View>
                <Text style={[styles.voiceTime, { color: isOwn ? 'rgba(255,255,255,0.8)' : colors.textTertiary }]}>0:12</Text>
              </View>
            </View>
          ) : message.type === 'poll' ? (
            <View style={styles.pollContainer}>
              <Text style={[styles.pollQuestion, { color: isOwn ? '#FFFFFF' : colors.text }]}>{message.text}</Text>
              {message.metadata?.options?.map((option: any, index: number) => (
                <View key={index} style={[styles.pollOption, { borderColor: isOwn ? 'rgba(255,255,255,0.3)' : colors.border }]}>
                  <View style={[styles.pollOptionBar, { backgroundColor: isOwn ? 'rgba(255,255,255,0.2)' : colors.surface, width: `${option.percent || 0}%` }]} />
                  <Text style={[styles.pollOptionText, { color: isOwn ? '#FFFFFF' : colors.text }]}>{option.text}</Text>
                  <Text style={[styles.pollOptionPercent, { color: isOwn ? 'rgba(255,255,255,0.8)' : colors.textTertiary }]}>{option.percent || 0}%</Text>
                </View>
              ))}
            </View>
          ) : message.type === 'link' ? (
            <View style={styles.linkContainer}>
              <Text style={[styles.messageText, { color: isOwn ? '#FFFFFF' : colors.text, marginBottom: 8 }]}>{message.text}</Text>
              <View style={[styles.linkPreview, { backgroundColor: isOwn ? 'rgba(0,0,0,0.1)' : colors.background }]}>
                <View style={[styles.linkImagePlaceholder, { backgroundColor: isOwn ? 'rgba(0,0,0,0.2)' : colors.surfaceSecondary }]}>
                  <Ionicons name={message.metadata?.siteName === 'Figma' ? 'logo-figma' : 'link'} size={24} color={isOwn ? '#FFFFFF' : colors.primary} />
                </View>
                <View style={styles.linkContent}>
                  <Text style={[styles.linkTitle, { color: isOwn ? '#FFFFFF' : colors.text }]} numberOfLines={1}>{message.metadata?.title || 'Link Preview'}</Text>
                  <Text style={[styles.linkDesc, { color: isOwn ? 'rgba(255,255,255,0.8)' : colors.textSecondary }]} numberOfLines={2}>{message.metadata?.description || 'No description available.'}</Text>
                </View>
              </View>
            </View>
          ) : message.type === 'task' ? (
            <View style={styles.taskContainer}>
              <View style={styles.taskHeader}>
                <Ionicons name="checkbox" size={20} color="#3B82F6" />
                <Text style={[styles.taskTitle, { color: isOwn ? '#FFFFFF' : colors.text }]}>{message.metadata?.title || 'Task'}</Text>
              </View>
              <View style={styles.taskBadges}>
                <View style={[styles.taskBadge, { backgroundColor: '#2563EB' }]}>
                  <Text style={styles.taskBadgeText}>{message.metadata?.status || 'In Progress'}</Text>
                </View>
                <View style={[styles.taskBadge, { backgroundColor: isOwn ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.05)' }]}>
                  <Ionicons name="link" size={12} color={isOwn ? '#FFFFFF' : colors.textTertiary} />
                  <Text style={[styles.taskBadgeText, { color: isOwn ? '#FFFFFF' : colors.textTertiary, marginLeft: 4 }]}>Linked</Text>
                </View>
              </View>
              <Text style={[styles.taskTicket, { color: isOwn ? 'rgba(255,255,255,0.7)' : colors.textSecondary }]}>
                {message.metadata?.ticket || 'Ticket - #00000'}
              </Text>
            </View>
          ) : message.type === 'meeting' ? (
            <View style={styles.meetingContainer}>
              <Text style={[styles.meetingTitle, { color: isOwn ? '#FFFFFF' : colors.text }]}>{message.metadata?.title || 'Dynamic Meeting Invitation'}</Text>
              <Text style={[styles.meetingDesc, { color: isOwn ? 'rgba(255,255,255,0.8)' : colors.textSecondary }]}>{message.metadata?.description || 'Accept to propose new time'}</Text>
              <View style={styles.meetingActions}>
                <Pressable style={[styles.meetingBtn, { backgroundColor: '#10B981', borderWidth: 0 }]}>
                  <Text style={[styles.meetingBtnText, { color: '#FFF' }]}>Accept</Text>
                </Pressable>
                <Pressable style={[styles.meetingBtn, { borderColor: '#3B82F6' }]}>
                  <Text style={[styles.meetingBtnText, { color: '#3B82F6' }]}>Propose New Time</Text>
                </Pressable>
                <Pressable style={[styles.meetingBtn, { borderColor: '#EF4444' }]}>
                  <Text style={[styles.meetingBtnText, { color: '#EF4444' }]}>Decline</Text>
                </Pressable>
              </View>
            </View>
          ) : message.type === 'code' ? (
            <View style={styles.codeContainer}>
              <View style={styles.codeHeader}>
                <Ionicons name="sparkles" size={14} color="#A855F7" />
                <Text style={styles.codeHeaderText}>Refined by AI</Text>
              </View>
              <View style={styles.codeBlock}>
                <Text style={styles.codeText}>{message.text}</Text>
                <Ionicons name="copy-outline" size={16} color="#888" style={styles.copyIcon} />
              </View>
            </View>
          ) : null}

        {message.reactions && Object.keys(message.reactions).length > 0 && (
          <View style={styles.reactionsRow}>
            {Object.entries(message.reactions).map(([emoji, users]) => {
              const mine = !!myId && users.includes(myId);
              return (
                <Pressable
                  key={emoji}
                  onPress={() => myId && toggleReaction(message.chatId, message.id, emoji)}
                  style={[
                    styles.reactionChip,
                    { backgroundColor: isOwn ? 'rgba(255,255,255,0.18)' : colors.surface },
                    mine && { borderColor: isOwn ? '#FFFFFF' : colors.primary, borderWidth: 1 },
                  ]}
                >
                  <Text style={styles.reactionEmoji}>{emoji}</Text>
                  <Text style={[styles.reactionCount, { color: isOwn ? '#FFFFFF' : colors.textSecondary }]}>
                    {users.length}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}

        <View style={styles.metaContainer}>
          <Text
            style={[
              styles.timeText,
              { color: isOwn ? 'rgba(255,255,255,0.7)' : colors.textTertiary },
            ]}
          >
            {formatMessageTime(message.createdAt)}
          </Text>
          {isOwn && (
            <Ionicons
              name={message.status === 'read' ? 'checkmark-done' : 'checkmark'}
              size={14}
              color={message.status === 'read' ? '#4ADE80' : 'rgba(255,255,255,0.7)'}
              style={styles.statusIcon}
            />
          )}
          {message.expiresIn && (
            <Ionicons 
              name="timer-outline" 
              size={14} 
              color={isOwn ? 'rgba(255,255,255,0.8)' : colors.textTertiary} 
              style={{ marginLeft: 2 }} 
            />
          )}
        </View>
      </Pressable>
      </ReanimatedSwipeable>
      </View>
      </View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  container: {
    width: '100%',
    flexDirection: 'row',
    marginBottom: 4,
    paddingHorizontal: Layout.spacing.lg,
  },
  containerOwn: {
    justifyContent: 'flex-end',
  },
  containerOther: {
    justifyContent: 'flex-start',
  },
  bubble: {
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.sm,
    borderRadius: 20,
  },
  bubbleOwn: {
    borderBottomRightRadius: 4,
    alignSelf: 'flex-end',
  },
  bubbleOther: {
    borderBottomLeftRadius: 4,
    alignSelf: 'flex-start',
  },
  tailOwn: {
    borderBottomRightRadius: 0,
  },
  replyBubble: {
    borderLeftWidth: 3,
    paddingLeft: 8,
    paddingVertical: 2,
    marginBottom: 6,
    backgroundColor: 'rgba(0,0,0,0.05)',
    borderRadius: 4,
  },
  replyName: {
    fontSize: 12,
    fontWeight: 'bold',
  },
  replyText: {
    fontSize: 12,
  },
  tailOtherView: {
    position: 'absolute',
    bottom: 0,
    left: -12,
    width: 0,
    height: 0,
    borderBottomWidth: 16,
    borderBottomColor: 'transparent',
    borderRightWidth: 16,
  },
  imageContainer: {
    borderRadius: 16,
    overflow: 'hidden',
    marginTop: 4,
    marginBottom: 4,
    position: 'relative',
    width: 200,
    height: 200,
  },
  messageImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  maskedOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  voiceContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 150,
  },
  voiceProgress: {
    flex: 1,
    gap: 4,
  },
  voiceProgressBar: {
    height: 4,
    borderRadius: 2,
    width: '100%',
    overflow: 'hidden',
  },
  voiceProgressFill: {
    height: '100%',
    borderRadius: 2,
  },
  voiceTime: {
    fontSize: 10,
  },
  messageText: {
    fontSize: Layout.fontSize.md,
    lineHeight: 22,
  },
  translateContainer: {
    marginTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(0,0,0,0.1)',
    paddingTop: 4,
    alignItems: 'flex-start',
  },
  translateBtnText: {
    fontSize: 12,
    fontWeight: '500',
  },
  metaContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: 2,
  },
  reactionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 6,
  },
  reactionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    gap: 3,
  },
  reactionEmoji: {
    fontSize: 13,
  },
  reactionCount: {
    fontSize: 12,
    fontWeight: '600',
  },
  groupAvatarContainer: {
    marginRight: 8,
    alignSelf: 'flex-end',
  },
  senderName: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
  },
  timeText: {
    fontSize: 11,
  },
  statusIcon: {
    marginLeft: 4,
  },
  pollContainer: {
    minWidth: 200,
    marginTop: 4,
  },
  pollQuestion: {
    fontSize: Layout.fontSize.md,
    fontWeight: '600',
    marginBottom: Layout.spacing.md,
  },
  pollOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.sm,
    paddingVertical: Layout.spacing.sm,
    borderWidth: 1,
    borderRadius: 8,
    marginBottom: 8,
    overflow: 'hidden',
  },
  pollOptionBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 8,
  },
  pollOptionText: {
    flex: 1,
    fontSize: Layout.fontSize.sm,
    fontWeight: '500',
    zIndex: 1,
  },
  pollOptionPercent: {
    fontSize: Layout.fontSize.xs,
    zIndex: 1,
  },
  linkContainer: {
    minWidth: 220,
    maxWidth: 260,
  },
  linkPreview: {
    borderRadius: 12,
    overflow: 'hidden',
  },
  linkImagePlaceholder: {
    height: 100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkContent: {
    padding: Layout.spacing.sm,
  },
  linkTitle: {
    fontSize: Layout.fontSize.sm,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  linkDesc: {
    fontSize: Layout.fontSize.xs,
  },
  taskContainer: {
    minWidth: 240,
    marginTop: 4,
  },
  taskHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  taskTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  taskBadges: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  taskBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  taskBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#FFF',
  },
  taskTicket: {
    fontSize: 12,
  },
  meetingContainer: {
    minWidth: 260,
    marginTop: 4,
  },
  meetingTitle: {
    fontSize: 15,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  meetingDesc: {
    fontSize: 13,
    marginBottom: 12,
  },
  meetingActions: {
    flexDirection: 'row',
    gap: 8,
  },
  meetingBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    backgroundColor: 'transparent',
  },
  meetingBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  codeContainer: {
    minWidth: 280,
    marginTop: 4,
    backgroundColor: '#1E1E1E',
    borderRadius: 8,
    overflow: 'hidden',
  },
  codeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: 'rgba(0,0,0,0.2)',
  },
  codeHeaderText: {
    color: '#A855F7',
    fontSize: 12,
    fontWeight: '600',
  },
  codeBlock: {
    padding: 12,
    position: 'relative',
  },
  codeText: {
    color: '#D4D4D8',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 13,
  },
  copyIcon: {
    position: 'absolute',
    top: 12,
    right: 12,
  },
});
