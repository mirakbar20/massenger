import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { useChatStore } from '@/store/useChatStore';
import { platformAlert } from '@/lib/platformAlert';
import type { Message } from '@/types';

type TaskColumn = 'Kanban' | 'Review' | 'Project';
type DueOption = 'none' | 'today' | 'tomorrow' | 'week';

interface ProjectOption {
  id: string;
  title: string;
  accent: string;
}

interface Props {
  visible: boolean;
  chatId: string;
  message: Message | null;
  onClose: () => void;
}

const COLUMNS: TaskColumn[] = ['Kanban', 'Review', 'Project'];
const COLUMN_LABELS: Record<TaskColumn, string> = {
  Kanban: 'В работе',
  Review: 'На проверке',
  Project: 'Проект',
};

const COLORS = ['#22D3EE', '#A78BFA', '#F59E0B', '#34D399', '#F472B6'];

function dueDateFor(option: DueOption): string | null {
  if (option === 'none') return null;
  const date = new Date();
  if (option === 'tomorrow') date.setDate(date.getDate() + 1);
  if (option === 'week') date.setDate(date.getDate() + 7);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function defaultLabel(message: Message | null): string {
  const text = (message?.text || '').trim();
  if (text && message?.type === 'text') {
    return text.length > 80 ? `${text.slice(0, 77)}...` : text;
  }
  if (message?.type === 'image') return 'Разобрать изображение';
  if (message?.type === 'video') return 'Разобрать видео';
  if (message?.type === 'voice') return 'Прослушать голосовое';
  if (message?.type === 'file') return `Разобрать файл: ${message.metadata?.name || 'вложение'}`;
  return 'Новая задача из чата';
}

export function CreateTaskFromMessageModal({ visible, chatId, message, onClose }: Props) {
  const { colors } = useAppTheme();
  const user = useAuthStore((state) => state.user);
  const sendMessage = useChatStore((state) => state.sendMessage);

  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [isLoadingProjects, setIsLoadingProjects] = useState(false);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [column, setColumn] = useState<TaskColumn>('Kanban');
  const [due, setDue] = useState<DueOption>('none');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadProjects = useCallback(async () => {
    if (!user) return;
    setIsLoadingProjects(true);
    try {
      const [{ data: owned }, { data: membered }] = await Promise.all([
        supabase
          .from('projects')
          .select('id, title, accent')
          .eq('owner_id', user.id)
          .order('created_at', { ascending: false }),
        supabase
          .from('project_members')
          .select('project_id, projects(id, title, accent)')
          .eq('user_id', user.id),
      ]);

      const map = new Map<string, ProjectOption>();
      for (const project of owned || []) {
        if (project?.id) {
          map.set(project.id, {
            id: project.id,
            title: project.title || 'Проект',
            accent: project.accent || '#22D3EE',
          });
        }
      }
      for (const row of membered || []) {
        const project = (row as any).projects;
        if (project?.id && !map.has(project.id)) {
          map.set(project.id, {
            id: project.id,
            title: project.title || 'Проект',
            accent: project.accent || '#22D3EE',
          });
        }
      }

      const list = Array.from(map.values());
      setProjects(list);
      setProjectId((current) => current && map.has(current) ? current : list[0]?.id || null);
    } catch (error) {
      if (__DEV__) console.warn('[CreateTask] Failed to load projects:', error);
    } finally {
      setIsLoadingProjects(false);
    }
  }, [user]);

  useEffect(() => {
    if (!visible) return;
    setLabel(defaultLabel(message));
    setColumn('Kanban');
    setDue('none');
    void loadProjects();
  }, [visible, message, loadProjects]);

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === projectId) || null,
    [projects, projectId],
  );

  const handleSubmit = async () => {
    if (!user || !selectedProject || isSubmitting) return;
    const trimmed = label.trim();
    if (!trimmed) {
      platformAlert('Нужно название', 'Введите короткое название задачи.');
      return;
    }

    setIsSubmitting(true);
    try {
      const { data: task, error } = await supabase
        .from('tasks')
        .insert({
          project_id: selectedProject.id,
          chat_id: chatId,
          label: trimmed.slice(0, 200),
          color: COLORS[Math.floor(Math.random() * COLORS.length)],
          status: column,
          due_date: dueDateFor(due),
          created_by: user.id,
        })
        .select('id')
        .single();
      if (error) throw error;

      // Card in the chat keeps the conversation and the task board in sync.
      const card = await sendMessage(
        chatId,
        trimmed.slice(0, 4000),
        undefined,
        undefined,
        false,
        {
          taskId: task?.id,
          title: trimmed.slice(0, 200),
          ticket: task?.id ? `#${task.id.slice(0, 6)}` : undefined,
          projectId: selectedProject.id,
          projectTitle: selectedProject.title,
          status: COLUMN_LABELS[column],
          taskStatus: column,
          dueDate: dueDateFor(due),
          sourceMessageId: message?.id,
        },
        'task',
      );

      if (card.status === 'failed') {
        platformAlert(
          'Задача создана',
          `Задача добавлена в «${selectedProject.title}», но карточку в чат отправить не удалось: ${card.error || 'ошибка сети'}.`,
        );
      } else {
        platformAlert('Готово', `Задача добавлена в «${selectedProject.title}».`);
      }
      onClose();
    } catch (error: any) {
      platformAlert('Ошибка', error?.message || 'Не удалось создать задачу.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.keyboardWrap}
        >
          <Pressable
            style={[styles.sheet, { backgroundColor: colors.surface }]}
            onPress={(event) => event.stopPropagation()}
          >
            <View style={styles.header}>
              <Text style={[styles.title, { color: colors.text }]}>Создать задачу из сообщения</Text>
              <Pressable onPress={onClose} hitSlop={10}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </Pressable>
            </View>

            {isLoadingProjects ? (
              <View style={styles.center}>
                <ActivityIndicator color={colors.primary} />
              </View>
            ) : projects.length === 0 ? (
              <View style={styles.center}>
                <Ionicons name="folder-open-outline" size={28} color={colors.textTertiary} />
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                  У вас пока нет проектов. Создайте проект, чтобы добавлять задачи.
                </Text>
                <Pressable
                  style={[styles.primaryButton, { backgroundColor: colors.primary }]}
                  onPress={() => {
                    onClose();
                    router.push('/projects' as any);
                  }}
                >
                  <Text style={styles.primaryButtonText}>Открыть проекты</Text>
                </Pressable>
              </View>
            ) : (
              <ScrollView keyboardShouldPersistTaps="handled">
                <Text style={[styles.label, { color: colors.textSecondary }]}>ПРОЕКТ</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                  {projects.map((project) => {
                    const active = project.id === projectId;
                    return (
                      <Pressable
                        key={project.id}
                        style={[
                          styles.chip,
                          {
                            borderColor: active ? project.accent : colors.border,
                            backgroundColor: active ? project.accent + '22' : colors.surfaceSecondary,
                          },
                        ]}
                        onPress={() => setProjectId(project.id)}
                      >
                        <View style={[styles.chipDot, { backgroundColor: project.accent }]} />
                        <Text
                          style={[styles.chipText, { color: active ? colors.text : colors.textSecondary }]}
                          numberOfLines={1}
                        >
                          {project.title}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                <Text style={[styles.label, { color: colors.textSecondary }]}>НАЗВАНИЕ</Text>
                <TextInput
                  value={label}
                  onChangeText={setLabel}
                  placeholder="Что нужно сделать?"
                  placeholderTextColor={colors.textTertiary}
                  style={[
                    styles.input,
                    { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceSecondary },
                  ]}
                  maxLength={200}
                  multiline
                />

                <Text style={[styles.label, { color: colors.textSecondary }]}>Колонка</Text>
                <View style={styles.columnsRow}>
                  {COLUMNS.map((item) => {
                    const active = item === column;
                    return (
                      <Pressable
                        key={item}
                        onPress={() => setColumn(item)}
                        style={[
                          styles.columnChip,
                          {
                            borderColor: active ? colors.primary : colors.border,
                            backgroundColor: active ? colors.primary + '1A' : 'transparent',
                          },
                        ]}
                      >
                        <Text style={[styles.columnText, { color: active ? colors.primary : colors.textSecondary }]}>
                          {COLUMN_LABELS[item]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={[styles.label, { color: colors.textSecondary }]}>Срок</Text>
                <View style={styles.columnsRow}>
                  {([
                    ['none', 'Без срока'],
                    ['today', 'Сегодня'],
                    ['tomorrow', 'Завтра'],
                    ['week', '7 дней'],
                  ] as const).map(([key, title]) => {
                    const active = due === key;
                    return (
                      <Pressable
                        key={key}
                        onPress={() => setDue(key)}
                        style={[
                          styles.columnChip,
                          {
                            borderColor: active ? colors.primary : colors.border,
                            backgroundColor: active ? colors.primary + '1A' : 'transparent',
                          },
                        ]}
                      >
                        <Text style={[styles.columnText, { color: active ? colors.primary : colors.textSecondary }]}>
                          {title}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.footer}>
                  <Pressable
                    style={[styles.secondaryButton, { borderColor: colors.border }]}
                    onPress={onClose}
                  >
                    <Text style={[styles.secondaryButtonText, { color: colors.textSecondary }]}>Отмена</Text>
                  </Pressable>
                  <Pressable
                    style={[
                      styles.primaryButton,
                      { backgroundColor: colors.primary, opacity: isSubmitting ? 0.6 : 1 },
                    ]}
                    onPress={handleSubmit}
                    disabled={isSubmitting}
                  >
                    {isSubmitting ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <Text style={styles.primaryButtonText}>Создать задачу</Text>
                    )}
                  </Pressable>
                </View>
              </ScrollView>
            )}
          </Pressable>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: Layout.spacing.lg,
  },
  keyboardWrap: { width: '100%', maxWidth: 480, alignSelf: 'center' },
  sheet: {
    borderRadius: Layout.radius.xl,
    padding: Layout.spacing.lg,
    maxHeight: '85%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Layout.spacing.md,
  },
  title: { fontSize: 16, fontWeight: Layout.fontWeight.bold, flex: 1, marginRight: 12 },
  center: { alignItems: 'center', gap: 10, paddingVertical: Layout.spacing.xl },
  emptyText: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  label: {
    fontSize: 11,
    fontWeight: Layout.fontWeight.semibold,
    letterSpacing: 0.6,
    marginTop: Layout.spacing.sm,
    marginBottom: 6,
  },
  chips: { gap: 8, paddingVertical: 2, paddingRight: Layout.spacing.md },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    maxWidth: 200,
  },
  chipDot: { width: 7, height: 7, borderRadius: 4 },
  chipText: { fontSize: 13, fontWeight: Layout.fontWeight.medium },
  input: {
    borderWidth: 1,
    borderRadius: Layout.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    minHeight: 64,
    textAlignVertical: 'top',
  },
  columnsRow: { flexDirection: 'row', gap: 8 },
  columnChip: { flex: 1, borderWidth: 1, borderRadius: Layout.radius.md, paddingVertical: 9, alignItems: 'center' },
  columnText: { fontSize: 12, fontWeight: Layout.fontWeight.semibold },
  footer: { flexDirection: 'row', gap: 10, marginTop: Layout.spacing.lg },
  secondaryButton: {
    flex: 1,
    borderWidth: 1,
    borderRadius: Layout.radius.md,
    paddingVertical: 12,
    alignItems: 'center',
  },
  secondaryButtonText: { fontSize: 14, fontWeight: Layout.fontWeight.semibold },
  primaryButton: {
    flex: 1,
    borderRadius: Layout.radius.md,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: { color: '#fff', fontSize: 14, fontWeight: Layout.fontWeight.bold },
});
