import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import type { ChatFolder } from '@/types';

interface ChatFoldersProps {
  folders: ChatFolder[];
  activeFolderId: string;
  onSelectFolder: (id: string) => void;
  onAddFolder?: () => void;
}

export function ChatFolders({ folders, activeFolderId, onSelectFolder, onAddFolder }: ChatFoldersProps) {
  const { colors, isDark } = useAppTheme();

  return (
    <View style={[styles.container, { borderBottomColor: colors.border }]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        {folders.map((folder) => {
          const isActive = folder.id === activeFolderId;
          return (
            <TouchableOpacity
              key={folder.id}
              style={[
                styles.folderTab,
                isActive && { borderBottomColor: colors.primary, borderBottomWidth: 3 }
              ]}
              onPress={() => onSelectFolder(folder.id)}
            >
              <Ionicons 
                name={folder.icon as any} 
                size={20} 
                color={isActive ? colors.primary : colors.textSecondary} 
                style={styles.folderIcon}
              />
              <Text style={[
                styles.folderName, 
                { color: isActive ? colors.primary : colors.textSecondary, fontWeight: isActive ? '600' : '400' }
              ]}>
                {folder.name}
              </Text>
            </TouchableOpacity>
          );
        })}
        {onAddFolder && (
          <TouchableOpacity style={styles.addFolderBtn} onPress={onAddFolder}>
            <Ionicons name="add" size={24} color={colors.textSecondary} />
          </TouchableOpacity>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    height: 50,
    borderBottomWidth: 1,
  },
  scrollContent: {
    paddingHorizontal: Layout.spacing.md,
    alignItems: 'center',
  },
  folderTab: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Layout.spacing.lg,
    height: '100%',
  },
  folderIcon: {
    marginRight: 6,
  },
  folderName: {
    fontSize: 15,
  },
  addFolderBtn: {
    paddingHorizontal: Layout.spacing.lg,
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
