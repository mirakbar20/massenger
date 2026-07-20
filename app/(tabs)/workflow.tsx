import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
  Modal,
  Alert,
  useWindowDimensions,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { useWorkflowStore, Workflow, ExecutionLog, WorkflowNode } from '@/store/useWorkflowStore';
import { WorkflowBuilder } from '@/components/ui/WorkflowBuilder';
import { SafeScreen } from '@/components/ui';

type IoniconName = keyof typeof Ionicons.glyphMap;

// Removed constants as they are in the Builder now

export default function WorkflowScreen() {
  const { colors, isDark } = useAppTheme();
  const { width } = useWindowDimensions();
  const isDesktop = Platform.OS === 'web' && width >= 800;

  // Store bindings
  const {
    workflows,
    logs,
    createWorkflow,
    toggleWorkflow,
    deleteWorkflow,
    runWorkflow,
    clearLogs,
  } = useWorkflowStore();

  // Local state
  const [showBuilder, setShowBuilder] = useState(false);

  const handleCreateSubmit = (name: string, nodes: WorkflowNode[]) => {
    createWorkflow(name, nodes);
    setShowBuilder(false);
    Alert.alert('Успешно', 'Автоматизация создана и активирована.');
  };

  const handleRunManual = (id: string) => {
    runWorkflow(id);
    Alert.alert('Выполнение', 'Запрос на выполнение отправлен. Проверьте логи.');
  };

  const cardBackground = isDark ? '#161B22' : '#FFFFFF';
  const borderColor = isDark ? '#30363D' : '#E1E4E8';
  const subtleBackground = isDark ? '#21262D' : '#F6F8FA';
  const descriptionColor = isDark ? '#8B949E' : '#586069';

  return (
    <SafeScreen edges={['top']} style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scrollContainer} showsVerticalScrollIndicator={false}>
        
        {/* Header section */}
        <View style={[styles.headerSection, { borderBottomColor: borderColor }]}>
          <View>
            <Text style={[styles.headerTitle, { color: colors.text }]}>Рабочие процессы</Text>
            <Text style={{ color: descriptionColor, fontSize: 14, marginTop: 4 }}>
              Визуальный конструктор автоматизаций. Настраивайте триггеры и действия.
            </Text>
          </View>
          <Pressable
            style={[styles.createBtn, { backgroundColor: colors.primary }]}
            onPress={() => setShowBuilder(true)}
          >
            <Ionicons name="add" size={18} color="#000" />
            <Text style={styles.createBtnText}>Новый процесс</Text>
          </Pressable>
        </View>

        {/* Visual Workflows List */}
        <Text style={[styles.sectionTitle, { color: colors.text, marginTop: 20 }]}>Ваши автоматизации</Text>
        <View style={[styles.workflowsGrid, isDesktop && styles.workflowsGridWeb]}>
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
                    onPress={() => handleRunManual(wf.id)}
                  >
                    <Ionicons name="play" size={14} color="#10B981" />
                  </Pressable>
                  <Pressable
                    hitSlop={8}
                    style={[styles.iconButton, { borderColor }]}
                    onPress={() => toggleWorkflow(wf.id)}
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
                    onPress={() => deleteWorkflow(wf.id)}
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

          {workflows.length === 0 && (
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
            <Pressable onPress={clearLogs}>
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
    </SafeScreen>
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
  createBtnText: { color: '#000', fontWeight: '700', fontSize: 13 },
  sectionTitle: { fontSize: 16, fontWeight: '800', marginBottom: 12 },
  workflowsGrid: { gap: 12 },
  workflowsGridWeb: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  wfCard: {
    flex: 1,
    minWidth: 320,
    borderRadius: 8,
    borderWidth: 1,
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
    borderWidth: 1,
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
    borderWidth: 1,
    padding: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logsContainer: {
    borderRadius: 8,
    borderWidth: 1,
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
    borderWidth: 1,
    padding: 20,
    maxHeight: '90%',
  },
  modalTitle: { fontSize: 16, fontWeight: '800' },
  inputLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase', marginBottom: 4 },
  modalInput: {
    height: 40,
    borderWidth: 1,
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
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  modalBtns: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 20 },
  cancelBtn: {
    height: 38,
    borderWidth: 1,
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
