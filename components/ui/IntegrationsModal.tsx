import React, { useMemo, useState, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

const EMPTY_ARRAY: IntegrationId[] = [];

export type IntegrationId = 'figma' | 'github' | 'jira' | 'gdrive' | 'calendar' | 'kyc';

export interface IntegrationItem {
  id: IntegrationId;
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  isDefaultChecked: boolean;
}

interface IntegrationsModalProps {
  chatId: string;
  onClose: () => void;
}

const ALL_INTEGRATIONS: IntegrationItem[] = [
  { id: 'figma', title: 'Дизайн Figma', icon: 'logo-figma', isDefaultChecked: true },
  { id: 'github', title: 'Активность GitHub', icon: 'logo-github', isDefaultChecked: true },
  { id: 'jira', title: 'Доска задач Jira', icon: 'albums-outline', isDefaultChecked: true },
  { id: 'gdrive', title: 'Файлы Google Drive', icon: 'cloud-outline', isDefaultChecked: true },
  { id: 'calendar', title: 'Календарь встреч', icon: 'calendar-outline', isDefaultChecked: false },
  { id: 'kyc', title: 'KYC Аудит', icon: 'shield-checkmark', isDefaultChecked: false },
];

export const IntegrationsModal: React.FC<IntegrationsModalProps> = ({ chatId, onClose }) => {
  const roomWidgets = useWorkspaceStore((state) => state.roomWidgets[chatId]) || EMPTY_ARRAY;
  const saveIntegrations = useWorkspaceStore((state) => state.saveIntegrations);

  const [localIntegrations, setLocalIntegrations] = useState<IntegrationId[]>([]);

  useEffect(() => {
    if (roomWidgets.length > 0) {
      setLocalIntegrations(roomWidgets as IntegrationId[]);
    } else {
      const defaultActive = ALL_INTEGRATIONS.filter(i => i.isDefaultChecked).map(i => i.id);
      setLocalIntegrations(defaultActive);
    }
  }, [roomWidgets]);

  const handleToggle = (id: IntegrationId) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setLocalIntegrations(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleSave = async () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (saveIntegrations) {
      await saveIntegrations(chatId, localIntegrations);
    }
    onClose();
  };

  return (
    <Modal visible={true} transparent animationType="slide">
      <View style={styles.overlay}>
        <View style={styles.bottomSheetBg}>
          <View style={styles.container}>
            <View style={styles.headerRow}>
              <View style={styles.header}>
                <Text style={styles.title}>Настройка интеграций</Text>
                <Text style={styles.subtitle}>Включите или отключите панели инструментов для проекта.</Text>
              </View>
              <Pressable onPress={onClose} style={styles.closeBtn}>
                <Ionicons name="close" size={24} color="#6B7280" />
              </Pressable>
            </View>

            <View style={styles.list}>
              {ALL_INTEGRATIONS.map((item, index) => {
                const isActive = localIntegrations.includes(item.id);
                return (
                  <React.Fragment key={item.id}>
                    <Pressable 
                      style={styles.itemRow} 
                      onPress={() => handleToggle(item.id)}
                    >
                      <View style={styles.itemInfo}>
                        <View style={styles.iconContainer}>
                          <Ionicons name={item.icon} size={20} color="#4B5563" />
                        </View>
                        <Text style={styles.itemTitle}>{item.title}</Text>
                      </View>
                      
                      <View style={[
                        styles.checkbox,
                        isActive ? styles.checkboxActive : styles.checkboxInactive
                      ]}>
                        {isActive && <Ionicons name="checkmark" size={16} color="#FFFFFF" />}
                      </View>
                    </Pressable>
                    {index < ALL_INTEGRATIONS.length - 1 && <View style={styles.divider} />}
                  </React.Fragment>
                );
              })}
            </View>

            <View style={styles.footer}>
              <Pressable style={styles.submitButton} onPress={handleSave}>
                <Text style={styles.submitButtonText}>Сохранить</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  bottomSheetBg: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '90%',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 24,
  },
  closeBtn: {
    padding: 4,
  },
  container: {
    flex: 1,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 40,
  },
  header: {
    marginBottom: 24,
  },
  title: {
    fontSize: 22,
    fontWeight: 'bold', // xl bold
    color: '#111827', // dark gray
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 16, // md
    color: '#6B7280', // text-gray-500
  },
  list: {
    flex: 1,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 16,
  },
  itemInfo: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconContainer: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#F3F4F6', // light gray bg for icon
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  itemTitle: {
    fontSize: 17,
    fontWeight: '500',
    color: '#374151',
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxInactive: {
    borderWidth: 2,
    borderColor: '#D1D5DB',
    backgroundColor: 'transparent',
  },
  checkboxActive: {
    backgroundColor: '#4F46E5', // bg-indigo-600
    borderWidth: 0,
  },
  divider: {
    height: 1,
    backgroundColor: '#F3F4F6',
    marginLeft: 54, // сдвигаем правее чтобы не подчеркивать иконку
  },
  footer: {
    marginTop: 'auto',
    paddingTop: 20,
  },
  submitButton: {
    backgroundColor: '#4F46E5', // bg-indigo-600
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
    width: '100%',
  },
  submitButtonText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '600',
  },
});
