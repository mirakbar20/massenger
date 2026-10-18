import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  ActivityIndicator,
  useWindowDimensions,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useWorkflowStore, WorkflowNode } from '@/store/useWorkflowStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { useSupabaseProjects } from '@/hooks/useSupabaseProjects';
import { useSupabaseWorkflows } from '@/hooks/useSupabaseWorkflows';
import { WorkflowBuilder } from '@/components/ui/WorkflowBuilder';
import { platformAlert } from '@/lib/platformAlert';

type IoniconName = keyof typeof Ionicons.glyphMap;

// Removed constants as they are in the Builder now

export default function WorkflowScreen() {
  const { colors, isDark } = useAppTheme();
  const { width } = useWindowDimensions();
  const isDesktop = Platform.OS === 'web' && width >= 800;
  // Ensure a direct deep-link to this screen still hydrates projects before
  // workflows are queried.
  useSupabaseProjects();
  // Селектор должен возвращать стабильные значения: объект целиком
  // (как было раньше) создаётся заново на каждый вызов, React видит
  // «новый» снапшот и уходит в бесконечный рендер (ошибка #185).
  const rooms = useWorkspaceStore((state) => state.rooms);
  const activeRoomId = useWorkspaceStore((state) => state.activeRoomId);
  const setActiveRoomId = useWorkspaceStore((state) => state.setActiveRoomId);
  const activeRoom = useMemo(() => rooms.find((room) => room.id === activeRoomId), [rooms, activeRoomId]);
  const {
    isLoading,
    backendError,
    createWorkflow: saveWorkflow,
    toggleWorkflow: persistToggle,
    deleteWorkflow: persistDelete,
    runWorkflow: executeWorkflow,
    clearLogs: clearServerLogs,
  } = useSupabaseWorkflows();

  // Store bindings
  const { workflows, logs } = useWorkflowStore();

  // Local state
  const [showBuilder, setShowBuilder] = useState(false);
  const [busyWorkflowId, setBusyWorkflowId] = useState<string | null>(null);

  const handleCreateSubmit = async (name: string, nodes: WorkflowNode[]) => {
    const result = await saveWorkflow(name, nodes, activeRoomId);
    if (!result.ok) {
      platformAlert('Не удалось сохранить', result.error || 'Проверьте подключение и права доступа к проекту.');
      return false;
    }
    setShowBuilder(false);
    platformAlert('Сохранено', `Процесс сохранён в проекте «${activeRoom?.title || 'Проект'}».`);
    return true;
  };

  const handleRunManual = async (id: string) => {
    if (busyWorkflowId) return;
    setBusyWorkflowId(id);
    try {
      const result = await executeWorkflow(id);
      if (result.ok) {
        platformAlert('Запуск завершён', result.details || 'Действия выполнены.');
      } else {
        platformAlert('Запуск не выполнен', result.error || 'Проверьте журнал запусков.');
      }
    } finally {
      setBusyWorkflowId(null);
    }
  };

  const handleToggle = async (id: string) => {
    const result = await persistToggle(id);
    if (!result.ok) platformAlert('Не удалось изменить процесс', result.error);
  };

  const handleDelete = (id: string, name: string) => {
    platformAlert('Удалить процесс?', `«${name}» и его журнал запусков будут удалены.`, [
      { text: 'Отмена', style: 'cancel' },
      {
        text: 'Удалить',
        style: 'destructive',
        onPress: async () => {
          const result = await persistDelete(id);
          if (!result.ok) platformAlert('Не удалось удалить', result.error);
        },
      },
    ]);
  };

  const handleClearLogs = async () => {
    const result = await clearServerLogs();
    if (!result.ok) platformAlert('Не удалось очистить журнал', result.error);
  };

  const cardBackground = isDark ? '#161B22' : '#FFFFFF';
  const borderColor = isDark ? '#30363D' : '#E1E4E8';
  const subtleBackground = isDark ? '#21262D' : '#F6F8FA';
  const descriptionColor = isDark ? '#8B949E' : '#586069';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scrollContainer} showsVerticalScrollIndicator={false}>
        
        {/* Header section */}
        <View style={[styles.headerSection, { borderBottomColor: borderColor }]}>
          <View>
            <Text style={[styles.headerTitle, { color: colors.text }]}>Рабочие процессы</Text>
            <Text style={{ color: descriptionColor, fontSize: 14, marginTop: 4 }}>
              Визуальный конструктор автоматизаций. Настраивайте триггеры и действия.
            </Text>
            <Text style={{ color: activeRoom ? colors.primary : '#F59E0B', fontSize: 12, marginTop: 8, fontWeight: '700' }}>
              {activeRoom ? `Проект: ${activeRoom.title}` : 'Выберите проект, чтобы создавать процессы'}
            </Text>
          </View>
          <Pressable
            disabled={!activeRoomId}
            style={[styles.createBtn, { backgroundColor: colors.primary, opacity: activeRoomId ? 1 : 0.45 }]}
            onPress={() => activeRoomId ? setShowBuilder(true) : platformAlert('Проект не выбран', 'Сначала создайте или выберите проект в разделе «Проекты».')}
          >
            <Ionicons name="add" size={18} color={colors.onPrimary} />
            <Text style={styles.createBtnText}>Новый процесс</Text>
          </Pressable>
        </View>

        {backendError && (
          <View style={[styles.errorBanner, { backgroundColor: isDark ? '#3A1F22' : '#FEF2F2', borderColor: '#FCA5A5' }]}>
            <Ionicons name="warning-outline" size={18} color="#EF4444" />
            <Text style={{ flex: 1, color: isDark ? '#FECACA' : '#991B1B', fontSize: 12 }}>{backendError}</Text>
          </View>
        )}

        {rooms.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.projectSwitcherRow} contentContainerStyle={styles.projectSwitcher}>
            {rooms.map((room) => (
              <Pressable
                key={room.id}
                onPress={() => setActiveRoomId(room.id)}
                style={[styles.projectChip, {
                  borderColor: room.id === activeRoomId ? colors.primary : borderColor,
                  backgroundColor: room.id === activeRoomId ? (isDark ? '#0D1B2A' : '#E0F2FE') : cardBackground,
                }]}
              >
                <View style={[styles.projectDot, { backgroundColor: room.accent || colors.primary }]} />
                <Text style={{ color: room.id === activeRoomId ? colors.primary : colors.text, fontSize: 12, fontWeight: '700' }} numberOfLines={1}>
                  {room.title}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        )}

        {/* Visual Workflows List */}
        <Text style={[styles.sectionTitle, { color: colors.text, marginTop: 20 }]}>Ваши автоматизации</Text>
        <View style={[styles.workflowsGrid, isDesktop && styles.workflowsGridWeb]}>
          {isLoading && workflows.length === 0 && (
            <View style={[styles.emptyState, { borderColor, backgroundColor: cardBackground }]}>
              <ActivityIndicator color={colors.primary} />
              <Text style={{ color: descriptionColor, marginTop: 8, fontSize: 13 }}>Загрузка процессов…</Text>
            </View>
          )}

          {workflows.map((wf) => (
            <View key={wf.id} style={[styles.wfCard, { backgroundColor: cardBackground, borderColor }]}>
              <View style={styles.wfCardHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.wfName, { color: colors.text }]}>{wf.name}</Text>
                  <Text style={{ color: descriptionColor, fontSize: 11 }}>Создано: {wf.createdAt}</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Pressable
                    hitSlop={8}
                    style={[styles.iconButton, { borderColor }]}
                    disabled={busyWorkflowId !== null}
                    onPress={() => handleRunManual(wf.id)}
                  >
                    <Ionicons name={busyWorkflowId === wf.id ? 'sync' : 'play'} size={14} color="#10B981" />
                  </Pressable>
                  <Pressable
                    hitSlop={8}
                    style={[styles.iconButton, { borderColor }]}
                    onPress={() => handleToggle(wf.id)}
                  >
                    <Ionicons
                      name={wf.enabled ? 'toggle' : 'toggle-outline'}
                      size={24}
                      color={wf.enabled ? '#10B981' : descriptionColor}
                    />
                  </Pressable>
                  <Pressable
                    hitSlop={8}
                    style={[styles.iconButton, { borderColor }]}
                    onPress={() => handleDelete(wf.id, wf.name)}
                  >
                    <Ionicons name="trash-outline" size={16} color="#EF4444" />
                  </Pressable>
                </View>
              </View>

              {/* Visual Node Connection Diagram */}
              <ScrollView 
                horizontal 
                showsHorizontalScrollIndicator={false} 
                contentContainerStyle={styles.diagramContainer}
                style={{ backgroundColor: subtleBackground, borderRadius: 8 }}
              >
                {wf.nodes?.map((node, index) => {
                  const isTrigger = node.type === 'trigger';
                  const nodeColor = isTrigger ? colors.primary : '#A78BFA';
                  const nodeBg = isTrigger ? (isDark ? '#0D1B2A' : '#E0F2FE') : (isDark ? '#1E1B29' : '#F3E8FF');

                  return (
                    <React.Fragment key={node.id}>
                      <View style={[styles.nodeBox, { borderColor: nodeColor, backgroundColor: nodeBg }]}>
                        <Ionicons name={(node.config?.icon || 'flash') as any} size={14} color={nodeColor} />
                        <Text style={[styles.nodeText, { color: colors.text }]} numberOfLines={1}>
                          {node.name}
                        </Text>
                      </View>
                      
                      {index < wf.nodes.length - 1 && (
                        <View style={styles.connectLine}>
                          <View style={[styles.line, { backgroundColor: borderColor }]} />
                          <Ionicons name="chevron-forward" size={12} color={colors.primary} style={{ marginLeft: -6 }} />
                        </View>
                      )}
                    </React.Fragment>
                  );
                })}
              </ScrollView>
            </View>
          ))}

          {workflows.length === 0 && !isLoading && (
            <View style={[styles.emptyState, { borderColor, backgroundColor: cardBackground }]}>
              <Ionicons name="git-network-outline" size={36} color={descriptionColor} />
              <Text style={{ color: descriptionColor, marginTop: 8, fontSize: 13 }}>Нет созданных рабочих процессов</Text>
            </View>
          )}
        </View>

        {/* Execution Logs */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 24, marginBottom: 12 }}>
          <Text style={[styles.sectionTitle, { color: colors.text, marginBottom: 0 }]}>Журнал запусков</Text>
          {logs.length > 0 && (
            <Pressable onPress={handleClearLogs}>
              <Text style={{ color: '#EF4444', fontSize: 13, fontWeight: '600' }}>Очистить</Text>
            </Pressable>
          )}
        </View>

        <View style={[styles.logsContainer, { backgroundColor: cardBackground, borderColor }]}>
          {logs.map((log) => (
            <View key={log.id} style={[styles.logRow, { borderBottomColor: borderColor }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{
                    width: 6,
                    height: 6,
                    borderRadius: 3,
                    backgroundColor: log.status === 'success' ? '#10B981' : '#EF4444'
                  }} />
                  <Text style={[styles.logName, { color: colors.text }]}>{log.workflowName}</Text>
                </View>
                <Text style={{ color: descriptionColor, fontSize: 10 }}>{log.timestamp}</Text>
              </View>
              <Text style={{ color: descriptionColor, fontSize: 11, marginTop: 4, lineHeight: 15 }}>
                {log.details}
              </Text>
            </View>
          ))}

          {logs.length === 0 && (
            <Text style={{ color: descriptionColor, textAlign: 'center', padding: 20, fontSize: 12 }}>Журнал пуст</Text>
          )}
        </View>

      </ScrollView>

      {/* Full Screen Workflow Builder */}
      <WorkflowBuilder
        visible={showBuilder}
        onClose={() => setShowBuilder(false)}
        onSave={handleCreateSubmit}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContainer: { padding: 16, paddingBottom: 60 },
  headerSection: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 16,
    borderBottomWidth: 1,
    flexWrap: 'wrap',
    gap: 12,
  },
  headerTitle: { fontSize: 24, fontWeight: '800' },
  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    height: 38,
    borderRadius: 8,
    gap: 6,
  },
  createBtnText: { color: '#08192B', fontWeight: '700', fontSize: 13 },
  sectionTitle: { fontSize: 16, fontWeight: '800', marginBottom: 12 },
  workflowsGrid: { gap: 12 },
  workflowsGridWeb: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  wfCard: {
    flex: 1,
    minWidth: 320,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
    gap: 12,
  },
  wfCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  wfName: { fontSize: 14, fontWeight: '700' },
  iconButton: {
    padding: 4,
  },
  diagramContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    borderRadius: 8,
  },
  nodeBox: {
    flex: 1,
    minWidth: 90,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 6,
    paddingHorizontal: 8,
    height: 30,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  nodeText: { fontSize: 10, fontWeight: '700' },
  connectLine: {
    width: 30,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  line: {
    height: 2,
    flex: 1,
  },
  emptyState: {
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    padding: 12,
    marginTop: 14,
  },
  projectSwitcher: {
    gap: 8,
    paddingTop: 12,
  },
  projectSwitcherRow: { flexGrow: 0, flexShrink: 0 },
  projectChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 8,
    maxWidth: 220,
  },
  projectDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  logsContainer: {
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  logRow: {
    padding: 12,
    borderBottomWidth: 1,
  },
  logName: { fontSize: 12, fontWeight: '700' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalBox: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
    maxHeight: '90%',
  },
  modalTitle: { fontSize: 16, fontWeight: '800' },
  inputLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', marginBottom: 4 },
  modalInput: {
    height: 40,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 14,
    marginBottom: 8,
  },
  pickerContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 8,
  },
  pickerOption: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  modalBtns: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 20 },
  cancelBtn: {
    height: 38,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitButton: {
    height: 38,
    borderRadius: 8,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
