import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  ScrollView,
  TextInput,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { WorkflowNode } from '@/store/useWorkflowStore';
import { platformAlert } from '@/lib/platformAlert';

interface WorkflowBuilderProps {
  visible: boolean;
  onClose: () => void;
  onSave: (name: string, nodes: WorkflowNode[]) => void | boolean | Promise<void | boolean>;
}

const TRIGGERS = [
  { id: 't1', name: 'New GitHub PR', icon: 'logo-github' },
  { id: 't2', name: 'Jira issue moved', icon: 'clipboard-outline' },
  { id: 't3', name: 'Figma comment added', icon: 'color-palette-outline' },
  { id: 't4', name: 'Payment received', icon: 'card-outline' },
  { id: 't5', name: 'Message contains keyword', icon: 'chatbubble-ellipses-outline' },
];

const ACTIONS = [
  { id: 'a1', name: 'Send message to project', icon: 'send-outline' },
  { id: 'a2', name: 'Create task', icon: 'checkbox-outline' },
  { id: 'a3', name: 'Summarize thread (AI)', icon: 'sparkles-outline' },
  { id: 'a4', name: 'Request KYC', icon: 'shield-checkmark-outline' },
  { id: 'a5', name: 'Notify members', icon: 'notifications-outline' },
];

export function WorkflowBuilder({ visible, onClose, onSave }: WorkflowBuilderProps) {
  const { colors, isDark } = useAppTheme();
  
  const [name, setName] = useState('');
  const [nodes, setNodes] = useState<WorkflowNode[]>([]);
  const [stepCounter, setStepCounter] = useState(1);
  const [isSaving, setIsSaving] = useState(false);

  // For selection modals
  const [showNodeSelector, setShowNodeSelector] = useState<{ type: 'trigger' | 'action', insertIndex?: number } | null>(null);

  const handleAddNode = (item: { id: string, name: string, icon: string }, type: 'trigger' | 'action') => {
    const newNode: WorkflowNode = {
      id: `node-${stepCounter}`,
      type,
      name: item.name,
      config: { icon: item.icon }
    };
    setStepCounter(prev => prev + 1);
    
    setNodes((currentNodes) => type === 'trigger'
      // A workflow has one deterministic trigger. Selecting another one
      // replaces it instead of creating a broken second trigger step.
      ? [newNode, ...currentNodes.filter((node) => node.type !== 'trigger')]
      : [...currentNodes, newNode]);
    setShowNodeSelector(null);
  };

  const handleRemoveNode = (id: string) => {
    setNodes(nodes.filter(n => n.id !== id));
  };

  const handleSave = async () => {
    if (isSaving) return;
    if (!name.trim()) {
      platformAlert('Ошибка', 'Введите название процесса');
      return;
    }
    if (nodes.length < 2) {
      platformAlert('Ошибка', 'Процесс должен содержать минимум 1 триггер и 1 действие');
      return;
    }
    if (nodes[0].type !== 'trigger') {
      platformAlert('Ошибка', 'Первым шагом должен быть триггер (Когда...)');
      return;
    }

    setIsSaving(true);
    try {
      const saved = await onSave(name.trim(), nodes);
      if (saved === false) return;
      // Reset state only after the server accepted the workflow.
      setName('');
      setNodes([]);
      setStepCounter(1);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    setName('');
    setNodes([]);
    setStepCounter(1);
    onClose();
  };

  const bg = isDark ? '#0D1117' : '#F6F8FA';
  const cardBg = isDark ? '#161B22' : '#FFFFFF';
  const border = isDark ? '#30363D' : '#E1E4E8';
  const muted = isDark ? '#8B949E' : '#586069';

  const hasTrigger = nodes.some(n => n.type === 'trigger');

  return (
    <Modal visible={visible} animationType="slide">
      <SafeAreaView style={[styles.container, { backgroundColor: bg }]}>
        
        {/* Header */}
        <View style={[styles.header, { borderBottomColor: border, backgroundColor: cardBg }]}>
          <Pressable onPress={handleCancel} style={styles.iconBtn}>
            <Ionicons name="close" size={24} color={colors.text} />
          </Pressable>
          <Text style={[styles.headerTitle, { color: colors.text }]}>Новый процесс</Text>
          <Pressable disabled={isSaving} onPress={handleSave} style={[styles.saveBtn, { backgroundColor: colors.primary, opacity: isSaving ? 0.6 : 1 }]}>
            <Text style={styles.saveBtnText}>{isSaving ? 'Сохранение…' : 'Готово'}</Text>
          </Pressable>
        </View>

        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={styles.scrollContent}>
            
            <View style={[styles.nameCard, { backgroundColor: cardBg, borderColor: border }]}>
              <Text style={[styles.label, { color: muted }]}>НАЗВАНИЕ ПРОЦЕССА</Text>
              <TextInput
                style={[styles.input, { color: colors.text }]}
                placeholder="Например: Уведомление о PR..."
                placeholderTextColor={muted}
                value={name}
                onChangeText={setName}
              />
            </View>

            <Text style={[styles.sectionTitle, { color: colors.text }]}>Цепочка шагов</Text>

            <View style={styles.nodesContainer}>
              {nodes.map((node, index) => {
                const isTrigger = node.type === 'trigger';
                const nodeColor = isTrigger ? colors.primary : '#A78BFA';
                
                return (
                  <View key={node.id} style={styles.nodeWrapper}>
                    {/* Connection Line from previous node */}
                    {index > 0 && (
                      <View style={[styles.connectionLine, { backgroundColor: border }]} />
                    )}
                    
                    <View style={[styles.nodeCard, { backgroundColor: cardBg, borderColor: nodeColor }]}>
                      <View style={[styles.nodeIconWrap, { backgroundColor: isTrigger ? (isDark ? '#0D1B2A' : '#E0F2FE') : (isDark ? '#1E1B29' : '#F3E8FF') }]}>
                        <Ionicons name={(node.config?.icon || 'flash') as any} size={20} color={nodeColor} />
                      </View>
                      
                      <View style={styles.nodeBody}>
                        <Text style={[styles.nodeTypeLabel, { color: nodeColor }]}>
                          {index === 0 ? 'ТРИГГЕР (1)' : `ДЕЙСТВИЕ (${index + 1})`}
                        </Text>
                        <Text style={[styles.nodeName, { color: colors.text }]}>{node.name}</Text>

                        {node.type === 'trigger' && node.name.toLowerCase().includes('keyword') && (
                          <View style={styles.configBlock}>
                            <Text style={[styles.configLabel, { color: muted }]}>КЛЮЧЕВОЕ СЛОВО</Text>
                            <TextInput
                              value={typeof node.config?.keyword === 'string' ? node.config.keyword : ''}
                              onChangeText={(value) => setNodes((currentNodes) => currentNodes.map((currentNode) => currentNode.id === node.id
                                ? { ...currentNode, config: { ...currentNode.config, keyword: value } }
                                : currentNode))}
                              placeholder="например: срочно"
                              placeholderTextColor={muted}
                              style={[styles.configInput, { color: colors.text, borderColor: border }]}
                            />
                          </View>
                        )}

                        {node.type === 'action' && (node.name.toLowerCase().includes('send message') || node.name.toLowerCase().includes('create task')) && (
                          <View style={styles.configBlock}>
                            <Text style={[styles.configLabel, { color: muted }]}>ТЕКСТ (НЕОБЯЗАТЕЛЬНО)</Text>
                            <TextInput
                              value={typeof node.config?.message === 'string'
                                ? node.config.message
                                : typeof node.config?.taskLabel === 'string' ? node.config.taskLabel : ''}
                              onChangeText={(value) => setNodes((currentNodes) => currentNodes.map((currentNode) => currentNode.id === node.id
                                ? { ...currentNode, config: { ...currentNode.config, ...(node.name.toLowerCase().includes('create task') ? { taskLabel: value } : { message: value }) } }
                                : currentNode))}
                              placeholder={node.name.toLowerCase().includes('create task') ? 'Название задачи' : 'Сообщение в проект'}
                              placeholderTextColor={muted}
                              style={[styles.configInput, { color: colors.text, borderColor: border }]}
                            />
                          </View>
                        )}
                      </View>
                      
                      <Pressable hitSlop={10} onPress={() => handleRemoveNode(node.id)}>
                        <Ionicons name="trash-outline" size={18} color="#EF4444" />
                      </Pressable>
                    </View>
                  </View>
                );
              })}

              {/* Add Node Button */}
              {nodes.length > 0 && (
                <View style={styles.nodeWrapper}>
                  <View style={[styles.connectionLine, { backgroundColor: border }]} />
                  <Pressable
                    style={[styles.addNodeBtn, { backgroundColor: cardBg, borderColor: border, borderStyle: 'dashed' }]}
                    onPress={() => setShowNodeSelector({ type: 'action' })}
                  >
                    <Ionicons name="add" size={20} color={muted} />
                    <Text style={{ color: muted, fontWeight: '600', marginLeft: 8 }}>Добавить действие</Text>
                  </Pressable>
                </View>
              )}

              {/* Empty state / Initial add */}
              {nodes.length === 0 && (
                <Pressable
                  style={[styles.addNodeBtn, { backgroundColor: cardBg, borderColor: colors.primary, borderStyle: 'dashed' }]}
                  onPress={() => setShowNodeSelector({ type: 'trigger' })}
                >
                  <Ionicons name="flash-outline" size={20} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontWeight: '700', marginLeft: 8 }}>Добавить Триггер</Text>
                </Pressable>
              )}
            </View>

          </ScrollView>
        </KeyboardAvoidingView>

        {/* Node Selector Modal */}
        <Modal visible={!!showNodeSelector} transparent animationType="fade">
          <View style={styles.modalOverlay}>
            <View style={[styles.selectorBox, { backgroundColor: cardBg, borderColor: border }]}>
              <View style={styles.selectorHeader}>
                <Text style={[styles.selectorTitle, { color: colors.text }]}>
                  {showNodeSelector?.type === 'trigger' ? 'Выберите триггер' : 'Выберите действие'}
                </Text>
                <Pressable onPress={() => setShowNodeSelector(null)}>
                  <Ionicons name="close" size={24} color={muted} />
                </Pressable>
              </View>
              
              <ScrollView style={{ maxHeight: 400 }}>
                {(showNodeSelector?.type === 'trigger' ? TRIGGERS : ACTIONS).map((item) => (
                  <Pressable
                    key={item.id}
                    style={[styles.selectorItem, { borderBottomColor: border }]}
                    onPress={() => handleAddNode(item, showNodeSelector?.type as 'trigger' | 'action')}
                  >
                    <View style={[styles.selectorIcon, { backgroundColor: bg }]}>
                      <Ionicons name={item.icon as any} size={20} color={showNodeSelector?.type === 'trigger' ? colors.primary : '#A78BFA'} />
                    </View>
                    <Text style={[styles.selectorItemText, { color: colors.text }]}>{item.name}</Text>
                    <Ionicons name="chevron-forward" size={16} color={muted} />
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          </View>
        </Modal>

      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  iconBtn: { padding: 4 },
  headerTitle: { fontSize: 17, fontWeight: '700' },
  saveBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 16,
  },
  saveBtnText: { color: '#000', fontWeight: '700', fontSize: 14 },
  scrollContent: { padding: 16, paddingBottom: 60 },
  nameCard: {
    padding: 16,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 24,
  },
  label: { fontSize: 11, fontWeight: '800', marginBottom: 8 },
  input: { fontSize: 16, fontWeight: '600', padding: 0 },
  sectionTitle: { fontSize: 18, fontWeight: '800', marginBottom: 16, paddingHorizontal: 4 },
  nodesContainer: { alignItems: 'center', paddingBottom: 40 },
  nodeWrapper: { alignItems: 'center', width: '100%' },
  connectionLine: {
    width: 2,
    height: 30,
  },
  nodeCard: {
    width: '100%',
    maxWidth: 400,
    borderWidth: 2,
    borderRadius: 12,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  nodeIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  nodeBody: { flex: 1 },
  nodeTypeLabel: { fontSize: 10, fontWeight: '800', marginBottom: 2 },
  nodeName: { fontSize: 15, fontWeight: '700' },
  configBlock: { marginTop: 8, marginRight: 8 },
  configLabel: { fontSize: 9, fontWeight: '800', marginBottom: 4 },
  configInput: {
    minHeight: 34,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 12,
  },
  addNodeBtn: {
    width: '100%',
    maxWidth: 400,
    borderWidth: 2,
    borderRadius: 12,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  selectorBox: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  selectorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(150,150,150,0.2)',
  },
  selectorTitle: { fontSize: 16, fontWeight: '800' },
  selectorItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
  },
  selectorIcon: {
    width: 36,
    height: 36,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  selectorItemText: { flex: 1, fontSize: 15, fontWeight: '600' },
});
