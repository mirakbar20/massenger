// ============================================================
// MessageBubble — Individual message component in a chat
// ============================================================

import React from 'react';
import { View, Text, StyleSheet, Pressable, Platform, ScrollView, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import Animated, { Easing, FadeIn, FadeInUp } from 'react-native-reanimated';
import { useAnimationsDisabled } from '@/hooks/useReduceMotion';

const AnimatedImage = Animated.createAnimatedComponent(Image);
import { Swipeable } from 'react-native-gesture-handler';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import type { Message } from '@/types';
import { formatMessageTime, formatFileSize } from '@/utils';
import { openExternal } from '@/lib/openExternal';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from './Avatar';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useChatStore } from '@/store/useChatStore';
import { useSignedMediaUrl } from '@/hooks/useSignedMediaUrl';
import { translateText } from '@/utils/translation';
import { ActivityIndicator } from 'react-native';
import { NetworkStateType, useNetworkState } from 'expo-network';
import { VoiceMessageBubble } from './VoiceMessageBubble';
import { VideoNoteBubble } from './VideoNoteBubble';

interface MessageBubbleProps {
  message: Message;
  isOwn: boolean;
  showTail?: boolean;
  isGroup?: boolean;
  senderName?: string;
  senderAvatar?: string;
  isMasked?: boolean;
  repliedMessage?: Message;
  isSelected?: boolean;
  onPress?: (message: Message) => void;
  onLongPress?: (message: Message) => void;
  onSwipeToReply?: (message: Message) => void;
  onRetry?: (message: Message) => void;
}

// Палитра имён отправителей, в компактном стиле: цвет определяется ником.
const SENDER_COLORS_DARK = ['#E17076', '#7BC862', '#65AADD', '#A695E7', '#EE7AAE', '#FAA774'];
const SENDER_COLORS_LIGHT = ['#D14D4D', '#3E9B47', '#3A82D6', '#7E5BC7', '#C0559D', '#C9713A'];
function senderColorFor(name?: string, isDark = true) {
  if (!name) return (isDark ? SENDER_COLORS_DARK : SENDER_COLORS_LIGHT)[0];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  const palette = isDark ? SENDER_COLORS_DARK : SENDER_COLORS_LIGHT;
  return palette[Math.abs(hash) % palette.length];
}

function FileMessage({ message, isOwn, colors }: { message: Message; isOwn: boolean; colors: any }) {
  const { uri: fileUri } = useSignedMediaUrl(message.text);
  const fileName = message.metadata?.name || 'Файл';
  // Единый файловый форматтер (дубликат в MessageBubble и галерее расходился).
  const readableSize = formatFileSize(Number(message.metadata?.size || 0));

  return (
    <Pressable
      style={styles.fileContainer}
      onPress={() => fileUri && void openExternal(fileUri, { silent: true })}
    >
      <View style={[styles.fileIcon, { backgroundColor: isOwn ? 'rgba(255,255,255,0.18)' : colors.primary + '22' }]}>
        <Ionicons name="document-text" size={25} color={isOwn ? '#FFFFFF' : colors.primary} />
      </View>
      <View style={styles.fileInfo}>
        <Text style={[styles.fileName, { color: isOwn ? '#FFFFFF' : colors.text }]} numberOfLines={2}>{fileName}</Text>
        {!!readableSize && <Text style={[styles.fileSize, { color: isOwn ? 'rgba(255,255,255,0.75)' : colors.textSecondary }]}>{readableSize}</Text>}
      </View>
      <Ionicons name="download-outline" size={21} color={isOwn ? '#FFFFFF' : colors.primary} />
    </Pressable>
  );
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
  onPress,
  isSelected,
  onLongPress,
  onSwipeToReply,
  onRetry,
}: MessageBubbleProps) {
  const { colors, isDark } = useAppTheme();
  const { width: screenWidth } = useWindowDimensions();
  // Signed URL for chat-media attachments (private bucket); external URLs pass through.
  const { uri: signedMediaUri } = useSignedMediaUrl(message.text);
  const animationsDisabled = useAnimationsDisabled();
  // На широком экране не растягиваем пузырь на пол-монитора: compact UI
  // держит комфортную ширину чтения, а не 78% от 4K.
  const bubbleMaxWidth: number | `${number}%` = screenWidth >= 1024 ? 560 : '78%';
  const [isRevealed, setIsRevealed] = React.useState(false);
  const [isMediaRevealed, setIsMediaRevealed] = React.useState(false);
  const {
    nativeLanguage,
    autoTranslatePremium,
    dataSaver,
    autoDownloadWiFi,
    autoDownloadCellular,
  } = useSettingsStore();
  const networkState = useNetworkState();
  const networkType = networkState.type;
  // Never hide the user's own outgoing media: they just picked/sent it. For
  // incoming media, wait until the network type is known instead of racing the
  // first render and downloading over cellular.
  const networkKnown =
    networkType !== undefined &&
    networkType !== NetworkStateType.UNKNOWN &&
    networkType !== NetworkStateType.NONE;
  // Browsers do not expose a reliable connection type. Keep web usable when
  // the type is unknown; native waits for the type so the first frame cannot
  // race a cellular download.
  const unknownNetworkAllowed = Platform.OS === 'web' && networkState.isConnected !== false;
  const autoDownloadAllowed = isOwn
    ? true
    : dataSaver
      ? false
      : !networkKnown
        ? unknownNetworkAllowed
        : networkType === NetworkStateType.WIFI
          ? autoDownloadWiFi
          : networkType === NetworkStateType.CELLULAR
            ? autoDownloadCellular
            : true;
  const isMediaHidden = !autoDownloadAllowed && !isMediaRevealed;
  const updateMessage = useChatStore(state => state.updateMessage);
  const [isTranslating, setIsTranslating] = React.useState(false);
  const [showOriginal, setShowOriginal] = React.useState(false);

  const handleTranslate = async () => {
    if (isTranslating || message.translatedText) return;
    setIsTranslating(true);
    try {
      const translated = await translateText(message.text || '', nativeLanguage);
      if (message.chatId && message.id) {
        updateMessage(message.chatId, message.id, { translatedText: translated });
      }
    } finally {
      setIsTranslating(false);
    }
  };

  // Auto-translate for premium if not own
  React.useEffect(() => {
    if (autoTranslatePremium && !isOwn && message.text && !message.translatedText && !isTranslating) {
      handleTranslate();
    }
  }, [autoTranslatePremium, isOwn, message.text, message.translatedText]);

  const renderLeftActions = () => {
    return (
      <View style={styles.swipeReplyAction}>
        <View style={[styles.swipeReplyIcon, { backgroundColor: colors.surfaceSecondary }]}>
          <Ionicons name="arrow-undo" size={18} color={colors.primary} />
        </View>
      </View>
    );
  };

  const displayText = message.translatedText && !showOriginal ? message.translatedText : (message.text || '');
  const maskedText = displayText.replace(/./g, '█');

  // Стикер — это «наклейка» поверх фона, а не медиа-карточка: пузырь
  // прозрачный, без отступов и тени, картинка вписывается целиком.
  const isSticker = message.type === 'sticker';
  const stickerSize = Math.min(200, Math.max(132, screenWidth * 0.44));
  const metaTextColor = isSticker
    ? colors.textTertiary
    : isOwn
      ? 'rgba(255,255,255,0.75)'
      : colors.textTertiary;
  const metaIconColor = isSticker
    ? colors.textTertiary
    : isOwn
      ? 'rgba(255,255,255,0.75)'
      : colors.textTertiary;
  const stickerReactionBackground = isSticker
    ? colors.surface
    : isOwn
      ? 'rgba(0,0,0,0.25)'
      : colors.surface;

  return (
    <Animated.View
      entering={animationsDisabled ? undefined : FadeInUp.duration(180).easing(Easing.out(Easing.cubic))}
      style={[
        styles.container,
        isOwn ? styles.containerOwn : styles.containerOther,
      ]}
    >
      {isGroup && !isOwn && (
        <View style={styles.groupAvatarContainer}>
          {showTail ? (
            <Avatar uri={senderAvatar} name={senderName || 'User'} size="md" />
          ) : (
            <View style={{ width: 44 }} />
          )}
        </View>
      )}
      
      <View style={[styles.bubbleWrapper, { maxWidth: bubbleMaxWidth }, isOwn ? styles.bubbleWrapperOwn : styles.bubbleWrapperOther]}>
        <Swipeable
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
            onPress={() => onPress?.(message)}
            onLongPress={() => onLongPress?.(message)}
            onPressIn={() => setIsRevealed(true)}
            onPressOut={() => setIsRevealed(false)}
            delayLongPress={400}
            style={[
              styles.bubble,
              isSticker && styles.bubbleSticker,
              !isSticker &&
                (isOwn
                  ? [styles.bubbleOwn, { backgroundColor: colors.primary }]
                  : [styles.bubbleOther, { backgroundColor: colors.surfaceSecondary }]),
              showTail && !isSticker && (isOwn ? styles.tailOwn : styles.tailOther),
              isSelected && { borderWidth: 1.5, borderColor: colors.primary },
            ]}
          >
            {isGroup && !isOwn && showTail && (
              <Text style={[styles.senderName, { color: senderColorFor(senderName, isDark) }]}>{senderName}</Text>
            )}

            {message.metadata?.forwardedFrom && (
              <View style={styles.forwardedRow}>
                <Ionicons
                  name="arrow-redo"
                  size={13}
                  color={isOwn ? 'rgba(255,255,255,0.85)' : colors.primary}
                />
                <Text
                  style={[
                    styles.forwardedText,
                    { color: isOwn ? 'rgba(255,255,255,0.85)' : colors.primary },
                  ]}
                >
                  Пересланное сообщение
                </Text>
              </View>
            )}

            {repliedMessage && (
              <View style={[styles.replyBubble, { borderLeftColor: isOwn ? 'rgba(255,255,255,0.7)' : colors.primary }]}>
                <Text style={[styles.replyName, { color: isOwn ? 'rgba(255,255,255,0.9)' : colors.primary }]}>В ответ на сообщение</Text>
                <Text style={[styles.replyText, { color: isOwn ? 'rgba(255,255,255,0.8)' : colors.textSecondary }]} numberOfLines={1}>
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
                  {isMasked && !isRevealed ? maskedText : displayText}
                </Text>

                {/* Translate Actions */}
                {!isOwn && message.text && (
                  <View style={[styles.translateContainer, { borderTopColor: colors.border }]}>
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
            ) : message.type === 'video' ? (
              isMediaHidden ? (
                <Pressable
                  style={[styles.videoNoteContainer, styles.mediaPlaceholder]}
                  onPress={() => setIsMediaRevealed(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Загрузить видео"
                >
                  <Ionicons name="videocam-outline" size={30} color="#FFFFFF" />
                  <Text style={styles.mediaPlaceholderTitleLight}>Видео не загружено</Text>
                  <Text style={styles.mediaPlaceholderHintLight}>Нажмите, чтобы загрузить</Text>
                </Pressable>
              ) : (
                <VideoNoteBubble message={message} isOwn={isOwn} colors={colors} />
              )
            ) : message.type === 'sticker' ? (
              <View style={[styles.stickerContainer, { width: stickerSize, height: stickerSize }]}>
                {isMediaHidden ? (
                  <Pressable
                    style={[
                      styles.stickerImage,
                      styles.mediaPlaceholder,
                      { backgroundColor: colors.surfaceSecondary },
                    ]}
                    onPress={() => setIsMediaRevealed(true)}
                    accessibilityRole="button"
                    accessibilityLabel="Загрузить стикер"
                  >
                    <Ionicons name="happy-outline" size={30} color={colors.primary} />
                    <Text style={[styles.mediaPlaceholderTitle, { color: colors.text }]}>
                      Стикер не загружен
                    </Text>
                    <Text style={[styles.mediaPlaceholderHint, { color: colors.textSecondary }]}>
                      Нажмите, чтобы загрузить
                    </Text>
                  </Pressable>
                ) : (
                  <AnimatedImage
                    source={{ uri: signedMediaUri || message.text }}
                    style={[styles.stickerImage, isMasked && !isRevealed && { opacity: 0.1 }]}
                    contentFit="contain"
                    cachePolicy="memory-disk"
                    recyclingKey={message.id}
                    transition={0}
                  />
                )}
                {isMasked && !isRevealed && (
                  <View style={styles.maskedOverlay}>
                    <Ionicons name="eye-off" size={24} color="#FFF" />
                  </View>
                )}
              </View>
            ) : message.type === 'image' || message.type === 'gif' ? (
              <View style={styles.imageContainer}>
                {isMediaHidden ? (
                  <Pressable
                    style={[
                      styles.messageImage,
                      styles.mediaPlaceholder,
                      { backgroundColor: isOwn ? 'rgba(255,255,255,0.12)' : colors.surfaceSecondary },
                    ]}
                    onPress={() => setIsMediaRevealed(true)}
                    accessibilityRole="button"
                    accessibilityLabel="Загрузить изображение"
                  >
                    <Ionicons
                      name="image-outline"
                      size={30}
                      color={isOwn ? '#FFFFFF' : colors.primary}
                    />
                    <Text
                      style={[
                        styles.mediaPlaceholderTitle,
                        { color: isOwn ? '#FFFFFF' : colors.text },
                      ]}
                    >
                      Медиа не загружено
                    </Text>
                    <Text
                      style={[
                        styles.mediaPlaceholderHint,
                        { color: isOwn ? 'rgba(255,255,255,0.8)' : colors.textSecondary },
                      ]}
                    >
                      Нажмите, чтобы загрузить
                    </Text>
                  </Pressable>
                ) : (
                  <AnimatedImage
                    source={{ uri: signedMediaUri || message.text }}
                    style={[styles.messageImage, isMasked && !isRevealed && { opacity: 0.1 }]}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    recyclingKey={message.id}
                    transition={0}
                    sharedTransitionTag={message.type === 'image' ? `image-${message.id}` : undefined}
                  />
                )}
                {isMasked && !isRevealed && (
                  <View style={styles.maskedOverlay}>
                    <Ionicons name="eye-off" size={24} color="#FFF" />
                  </View>
                )}
              </View>
            ) : message.type === 'voice' ? (
              <VoiceMessageBubble message={message} isOwn={isOwn} colors={colors} />
            ) : message.type === 'file' ? (
              <FileMessage message={message} isOwn={isOwn} colors={colors} />
            ) : message.type === 'poll' ? (
              <View style={styles.pollContainer}>
                <Text style={[styles.pollQuestion, { color: isOwn ? '#FFFFFF' : colors.text }]}>{message.text}</Text>
                {message.metadata?.options?.map((option: any, index: number) => (
                  <View key={index} style={[styles.pollOption, { backgroundColor: isOwn ? 'rgba(255,255,255,0.16)' : colors.surface }]}>
                    <View style={[styles.pollOptionBar, { backgroundColor: isOwn ? 'rgba(255,255,255,0.2)' : colors.primary + '55', width: `${option.percent || 0}%` }]} />
                    <Text
                      style={[styles.pollOptionText, { color: isOwn ? '#FFFFFF' : colors.text }]}
                      numberOfLines={1}
                    >
                      {option.text}
                    </Text>
                    <Text style={[styles.pollOptionPercent, { color: isOwn ? 'rgba(255,255,255,0.8)' : colors.textTertiary }]}>{option.percent || 0}%</Text>
                  </View>
                ))}
              </View>
            ) : message.type === 'link' ? (
              <View style={styles.linkContainer}>
                <Text style={[styles.messageText, { color: isOwn ? '#FFFFFF' : colors.text, marginBottom: 8 }]}>{message.text}</Text>
                <View style={styles.linkPreview}>
                  <View style={[styles.linkImagePlaceholder, { backgroundColor: isOwn ? 'rgba(0,0,0,0.2)' : 'rgba(255,255,255,0.06)' }]}>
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
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.codeScrollView}>
                  <View style={styles.codeBlock}>
                    <Text style={styles.codeText}>{message.text}</Text>
                  </View>
                </ScrollView>
              </View>
            ) : null}

            {/* Reactions — внутри пузыря, в компактном стиле */}
            {message.reactions && Object.keys(message.reactions).length > 0 && (
              <View style={[styles.reactionsRow, isOwn && styles.reactionsRowOwn]}>
                {Object.entries(message.reactions).map(([emoji, users]) => (
                  <View key={emoji} style={[styles.reactionChip, { backgroundColor: stickerReactionBackground }]}>
                    <Text style={styles.reactionEmoji}>{emoji}</Text>
                    <Text style={[styles.reactionCount, { color: isSticker ? colors.textSecondary : isOwn ? '#FFFFFF' : colors.textSecondary }]}>{users.length}</Text>
                  </View>
                ))}
              </View>
            )}

            {/* Meta Row (Timestamp & Receipts) */}
            <View style={styles.metaContainer}>
              <Text
                style={[
                  styles.timeText,
                  { color: metaTextColor },
                ]}
              >
                {formatMessageTime(message.createdAt)}
              </Text>
              {isOwn && message.status === 'pending' && (
                <>
                  <Ionicons
                    name="time-outline"
                    size={13}
                    color={isSticker ? colors.textTertiary : isOwn ? 'rgba(255,255,255,0.6)' : colors.textTertiary}
                    style={styles.statusIcon}
                  />
                  <Text style={[styles.pendingText, { color: isSticker ? colors.textTertiary : isOwn ? 'rgba(255,255,255,0.6)' : colors.textTertiary }]}>
                    Отправка...
                  </Text>
                </>
              )}
              {isOwn && message.status === 'failed' && (
                <>
                  <Ionicons
                    name="alert-circle"
                    size={14}
                    color="#FF3B30"
                    style={styles.statusIcon}
                  />
                  <View style={styles.failedStatus}>
                    <Text style={[styles.pendingText, { color: '#FF3B30' }]} numberOfLines={2}>
                      {message.metadata?.sendError || 'Не отправлено'}
                    </Text>
                    {!!onRetry && !!message.metadata?.__retryInput && (
                      <Pressable style={styles.retryButton} onPress={() => onRetry(message)} hitSlop={6}>
                        <Ionicons name="refresh" size={13} color="#FFB4AC" />
                        <Text style={styles.retryButtonText}>Повторить</Text>
                      </Pressable>
                    )}
                  </View>
                </>
              )}
              {isOwn && message.status !== 'pending' && message.status !== 'failed' && (
                <Animated.View
                  key={message.status || 'sent'}
                  entering={animationsDisabled ? undefined : FadeIn.duration(140)}
                >
                  <Ionicons
                    name={message.status === 'read' ? 'checkmark-done' : 'checkmark'}
                    size={14}
                    color={
                      message.status === 'read'
                        ? '#4ADE80'
                        : isSticker
                          ? colors.textTertiary
                          : 'rgba(255,255,255,0.75)'
                    }
                    style={styles.statusIcon}
                  />
                </Animated.View>
              )}
              {message.expiresIn && (
                <Ionicons
                  name="timer-outline"
                  size={13}
                  color={metaIconColor}
                  style={{ marginLeft: 2 }}
                />
              )}
            </View>
          </Pressable>
        </Swipeable>
      </View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  container: {
    width: '100%',
    flexDirection: 'row',
    // 2px внутри одной группы отправителя; разрыв между группами даёт
    // обёртка в app/chat/[id].tsx (styles.messageGroupEnd, +4) — так
    // длинные диалоги читаются блоками, в компактном стиле.
    marginBottom: 2,
    paddingHorizontal: Layout.spacing.md,
  },
  containerOwn: {
    justifyContent: 'flex-end',
  },
  containerOther: {
    justifyContent: 'flex-start',
  },
  bubbleWrapper: {
    maxWidth: '78%',
    flexShrink: 1,
  },
  reactionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Layout.spacing.xs,
    marginTop: 6,
    marginBottom: 2,
  },
  reactionsRowOwn: {
    justifyContent: 'flex-end',
  },
  reactionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  reactionEmoji: {
    fontSize: 13,
  },
  reactionCount: {
    fontSize: 11,
    fontWeight: Layout.fontWeight.semibold,
  },
  bubbleWrapperOwn: {
    alignItems: 'flex-end',
  },
  bubbleWrapperOther: {
    alignItems: 'flex-start',
  },
  swipeReplyAction: {
    justifyContent: 'center',
    paddingHorizontal: Layout.spacing.md,
  },
  swipeReplyIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubble: {
    // Компактный пузырь в компактном стиле: 10/6 и радиус 12 вместо 12/8 и 16.
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    minWidth: 48,
    ...Layout.shadow[1],
  },
  bubbleOwn: {
    borderBottomRightRadius: 4,
  },
  bubbleOther: {
    // Без рамки, в компактном стиле: плоский пузырь, видимый только за счёт заливки.
    borderBottomLeftRadius: 4,
  },
  bubbleSticker: {
    // Стикер не должен выглядеть как сообщение: убираем заливку, отступы,
    // минимальную ширину и тень, оставляя только саму картинку.
    backgroundColor: 'transparent',
    paddingHorizontal: 0,
    paddingVertical: 0,
    minWidth: 0,
    shadowColor: 'transparent',
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
    elevation: 0,
  },
  stickerContainer: {
    position: 'relative',
  },
  stickerImage: {
    width: '100%',
    height: '100%',
  },
  tailOwn: {
    borderBottomRightRadius: Layout.radius.xs,
  },
  tailOther: {
    borderBottomLeftRadius: Layout.radius.xs,
  },
  replyBubble: {
    borderLeftWidth: 3,
    paddingLeft: Layout.spacing.sm,
    paddingVertical: Layout.spacing.xs,
    marginBottom: Layout.spacing.sm,
    backgroundColor: 'rgba(0,0,0,0.06)',
    borderRadius: Layout.radius.xs,
  },
  replyName: {
    fontSize: 12,
    fontWeight: Layout.fontWeight.bold,
  },
  replyText: {
    fontSize: 12,
    fontWeight: Layout.fontWeight.regular,
  },
  forwardedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  forwardedText: {
    fontSize: 11,
    fontWeight: Layout.fontWeight.semibold,
  },
  imageContainer: {
    borderRadius: Layout.radius.card,
    overflow: 'hidden',
    marginTop: Layout.spacing.xs,
    marginBottom: Layout.spacing.xs,
    position: 'relative',
    width: 220,
    height: 220,
  },
  mediaPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    padding: 12,
  },
  mediaPlaceholderTitle: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  mediaPlaceholderHint: {
    fontSize: 11,
    textAlign: 'center',
  },
  mediaPlaceholderTitleLight: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
    color: '#FFFFFF',
  },
  mediaPlaceholderHintLight: {
    fontSize: 11,
    textAlign: 'center',
    color: 'rgba(255,255,255,0.8)',
  },
  videoNoteContainer: {
    width: 214,
    height: 214,
    borderRadius: 107,
    overflow: 'hidden',
    backgroundColor: '#161622',
  },
  messageImage: {
    width: '100%',
    height: '100%',
  },
  maskedOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  fileContainer: {
    minWidth: 190,
    maxWidth: 260,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  fileIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileInfo: {
    flex: 1,
  },
  fileName: {
    fontSize: 14,
    fontWeight: '700',
  },
  fileSize: {
    fontSize: 12,
    marginTop: 3,
  },
  messageText: {
    fontSize: Layout.fontSize.md,
    lineHeight: 20,
    fontWeight: Layout.fontWeight.regular,
  },
  translateContainer: {
    marginTop: Layout.spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Layout.spacing.xs,
    alignItems: 'flex-start',
  },
  translateBtnText: {
    fontSize: 12,
    fontWeight: Layout.fontWeight.semibold,
  },
  metaContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: Layout.spacing.xs,
    alignSelf: 'flex-end',
    gap: Layout.spacing.xs,
  },
  groupAvatarContainer: {
    marginRight: Layout.spacing.sm,
    alignSelf: 'flex-end',
  },
  senderName: {
    // Имя отправителя в группе — цветное, в компактном стиле.
    fontSize: 13,
    fontWeight: Layout.fontWeight.semibold,
    marginBottom: 2,
  },
timeText: {
    fontSize: 11,
    marginTop: 2,
  },
  pendingText: {
    fontSize: 11,
    marginTop: 2,
  },
  failedStatus: {
    flexShrink: 1,
    alignItems: 'flex-end',
    marginLeft: 3,
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginTop: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 59, 48, 0.16)',
  },
  retryButtonText: {
    color: '#FFB4AC',
    fontSize: 10,
    fontWeight: '700',
  },
  statusIcon: {
    marginLeft: 1,
  },
  pollContainer: {
    width: '100%',
    marginTop: Layout.spacing.xs,
  },
  pollQuestion: {
    fontSize: Layout.fontSize.md,
    fontWeight: Layout.fontWeight.semibold,
    marginBottom: Layout.spacing.sm,
  },
  pollOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.sm,
    paddingVertical: Layout.spacing.sm,
    borderRadius: Layout.radius.button,
    marginBottom: Layout.spacing.sm,
    overflow: 'hidden',
  },
  pollOptionBar: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: Layout.radius.button,
  },
  pollOptionText: {
    flex: 1,
    // Длинный вариант не должен наезжать на процент справа.
    marginRight: 8,
    fontSize: 13,
    fontWeight: Layout.fontWeight.medium,
    zIndex: 1,
  },
  pollOptionPercent: {
    fontSize: 11,
    marginLeft: 4,
    zIndex: 1,
  },
  linkContainer: {
    width: '100%',
  },
  linkPreview: {
    borderRadius: Layout.radius.xl,
    overflow: 'hidden',
  },
  linkImagePlaceholder: {
    height: 80,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkContent: {
    padding: Layout.spacing.sm,
  },
  linkTitle: {
    fontSize: 13,
    fontWeight: Layout.fontWeight.bold,
    marginBottom: Layout.spacing.xs,
  },
  linkDesc: {
    fontSize: 11,
  },
  taskContainer: {
    width: '100%',
    marginTop: Layout.spacing.xs,
  },
  taskHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
    marginBottom: Layout.spacing.sm,
  },
  taskTitle: {
    fontSize: 14,
    fontWeight: Layout.fontWeight.semibold,
  },
  taskBadges: {
    flexDirection: 'row',
    gap: Layout.spacing.sm,
    marginBottom: Layout.spacing.sm,
  },
  taskBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.sm,
    paddingVertical: Layout.spacing.xs,
    borderRadius: Layout.radius.chip,
  },
  taskBadgeText: {
    fontSize: 11,
    fontWeight: Layout.fontWeight.semibold,
    color: '#FFF',
  },
  taskTicket: {
    fontSize: 11,
  },
  meetingContainer: {
    width: '100%',
    marginTop: Layout.spacing.xs,
  },
  meetingTitle: {
    fontSize: 14,
    fontWeight: Layout.fontWeight.bold,
    marginBottom: Layout.spacing.xs,
  },
  meetingDesc: {
    fontSize: 12,
    marginBottom: Layout.spacing.sm,
  },
  meetingActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Layout.spacing.sm,
  },
  meetingBtn: {
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.xs,
    borderRadius: Layout.radius.button,
    borderWidth: StyleSheet.hairlineWidth,
    backgroundColor: 'transparent',
  },
  meetingBtnText: {
    fontSize: 11,
    fontWeight: Layout.fontWeight.semibold,
  },
  codeContainer: {
    width: '100%',
    marginTop: Layout.spacing.xs,
    backgroundColor: '#1E1E1E',
    borderRadius: Layout.radius.xl,
    overflow: 'hidden',
  },
  codeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Layout.spacing.sm,
    paddingHorizontal: Layout.spacing.md,
    paddingVertical: Layout.spacing.sm,
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  codeHeaderText: {
    color: '#A855F7',
    fontSize: 11,
    fontWeight: Layout.fontWeight.semibold,
  },
  codeScrollView: {
    maxHeight: 200,
  },
  codeBlock: {
    padding: Layout.spacing.md,
  },
  codeText: {
    color: '#D4D4D8',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 12,
  },
});
