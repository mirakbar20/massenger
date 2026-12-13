import React, { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { useOrgStore } from '@/store/useOrgStore';
import { platformAlert } from '@/lib/platformAlert';
import type { Message } from '@/types';

interface Props {
  visible: boolean;
  message: Message | null;
  chatId: string;
  onClose: () => void;
}

const REASONS = [
  { key: 'spam', label: 'Спам или реклама', icon: 'mail-unread-outline' as const },
  { key: 'harassment', label: 'Травля или угрозы', icon: 'hand-left-outline' as const },
  { key: 'illegal', label: 'Незаконный контент', icon: 'warning-outline' as const },
  { key: 'copyright', label: 'Авторские права', icon: 'ribbon-outline' as const },
  { key: 'other', label: 'Другое', icon: 'ellipsis-horizontal' as const },
];

export function ReportMessageModal({ visible, message, chatId, onClose }: Props) {
  const { colors } = useAppTheme();
  const user = useAuthStore((state) => state.user);
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleClose = () => {
    setReason(null);
    setDetails('');
    onClose();
  };

  const submit = async () => {
    if (!user || !message || !reason || isSubmitting) return;
    if (reason === 'copyright' && details.trim().length < 20) {
      platformAlert(
        'Добавьте сведения об авторских правах',
        'Укажите в комментарии, какое произведение защищается, где размещён нарушающий материал, на каком основании вы действуете и как с вами связаться.',
      );
      return;
    }
    setIsSubmitting(true);
    try {
      const { error } = await supabase.from('user_reports').insert({
        reporter_id: user.id,
        reported_user_id: message.senderId,
        chat_id: chatId,
        message_id: message.id,
        workspace_id: useOrgStore.getState().activeWorkspaceId,
        reason,
        details: details.trim() || null,
        status: 'open',
      });
      if (error) throw error;
      platformAlert('Жалоба отправлена', 'Мы проверим сообщение и примем меры, если нарушение подтвердится.');
      handleClose();
    } catch (error: any) {
      const text = String(error?.message || '');
      platformAlert(
        'Не удалось отправить жалобу',
        /rate limit/i.test(text)
          ? 'Слишком много жалоб за сутки. Попробуйте позже.'
          : text || 'Попробуйте позже.',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <KeyboardAvoidingView
        style={styles.keyboardAvoider}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={styles.overlay} onPress={handleClose}>
        <Pressable
          style={[styles.sheet, { backgroundColor: colors.surface }]}
          onPress={(event) => event.stopPropagation()}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text }]}>Пожаловаться на сообщение</Text>
            <Pressable onPress={handleClose} hitSlop={10}>
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </Pressable>
          </View>

          {REASONS.map((item) => {
            const active = reason === item.key;
            return (
              <Pressable
                key={item.key}
                style={[
                  styles.reasonRow,
                  {
                    borderColor: active ? colors.primary : colors.border,
                    backgroundColor: active ? colors.primary + '14' : 'transparent',
                  },
                ]}
                onPress={() => setReason(item.key)}
              >
                <Ionicons name={item.icon} size={19} color={active ? colors.primary : colors.textSecondary} />
                <Text style={[styles.reasonText, { color: active ? colors.primary : colors.text }]}>
                  {item.label}
                </Text>
                {active && <Ionicons name="checkmark-circle" size={18} color={colors.primary} />}
              </Pressable>
            );
          })}

          {reason === 'copyright' && (
            <View
              style={[
                styles.copyrightHint,
                { backgroundColor: colors.warning + '18', borderColor: colors.warning },
              ]}
            >
              <Ionicons name="alert-circle-outline" size={16} color={colors.warning} />
              <Text style={[styles.copyrightHintText, { color: colors.text }]}>
                Для жалобы на авторские права укажите в комментарии произведение, нарушающий материал
                (ссылку, чат, дату), основание прав и контакты. Без этих сведений жалоба может быть
                возвращена.
              </Text>
            </View>
          )}

          <TextInput
            value={details}
            onChangeText={setDetails}
            placeholder={
              reason === 'copyright'
                ? 'Произведение, нарушающий материал, основание прав, контакты'
                : 'Комментарий (необязательно)'
            }
            placeholderTextColor={colors.textTertiary}
            multiline
            maxLength={reason === 'copyright' ? 1500 : 500}
            style={[
              styles.input,
              { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceSecondary },
            ]}
          />

          <View style={styles.footer}>
            <Pressable style={[styles.cancelButton, { borderColor: colors.border }]} onPress={handleClose}>
              <Text style={[styles.cancelText, { color: colors.textSecondary }]}>Отмена</Text>
            </Pressable>
            <Pressable
              style={[
                styles.submitButton,
                { backgroundColor: '#EF4444', opacity: !reason || isSubmitting ? 0.5 : 1 },
              ]}
              onPress={submit}
              disabled={!reason || isSubmitting}
            >
              {isSubmitting ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.submitText}>Отправить жалобу</Text>
              )}
            </Pressable>
          </View>
        </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  keyboardAvoider: { flex: 1 },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: Layout.spacing.lg,
  },
  sheet: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    borderRadius: Layout.radius.xl,
    padding: Layout.spacing.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Layout.spacing.md,
  },
  title: { fontSize: 16, fontWeight: Layout.fontWeight.bold, flex: 1, marginRight: 12 },
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: Layout.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 8,
  },
  reasonText: { flex: 1, fontSize: 14, fontWeight: Layout.fontWeight.medium },
  copyrightHint: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderRadius: Layout.radius.md,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: Layout.spacing.xs,
  },
  copyrightHintText: { flex: 1, fontSize: 12, lineHeight: 17 },
  input: {
    borderWidth: 1,
    borderRadius: Layout.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 70,
    fontSize: 14,
    textAlignVertical: 'top',
    marginTop: Layout.spacing.xs,
  },
  footer: { flexDirection: 'row', gap: 10, marginTop: Layout.spacing.lg },
  cancelButton: {
    flex: 1,
    borderWidth: 1,
    borderRadius: Layout.radius.md,
    paddingVertical: 12,
    alignItems: 'center',
  },
  cancelText: { fontSize: 14, fontWeight: Layout.fontWeight.semibold },
  submitButton: {
    flex: 1.4,
    borderRadius: Layout.radius.md,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: { color: '#fff', fontSize: 14, fontWeight: Layout.fontWeight.bold },
});
