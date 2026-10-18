import React, { useEffect, useState } from 'react';
import {
View,
Text,
StyleSheet,
ScrollView,
Pressable,
ActivityIndicator,
Linking,
Platform,
} from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useGoogleDriveAPI, DriveFile } from '@/hooks/useGoogleDriveAPI';
import { useIntegrationStore } from '@/store/useIntegrationStore';

type Tab = 'drive' | 'figma';

export default function FilesScreen() {
  const { colors, isDark } = useAppTheme();
  const [activeTab, setActiveTab] = useState<Tab>('drive');

  const {
    files,
    fetchFiles,
    loading: driveLoading,
    error: driveError,
    isConnected: isDriveConnected,
  } = useGoogleDriveAPI();

  const integrations = useIntegrationStore((s) => s.integrations);
  const figmaConfig = integrations.find((i) => i.id === 'figma')?.config || {};
  const figmaUrl = figmaConfig.fileUrl || '';

  useEffect(() => {
    if (activeTab === 'drive' && isDriveConnected) {
      fetchFiles();
    }
  }, [activeTab, isDriveConnected]);

  const cardBg = isDark ? '#161B22' : '#FFFFFF';
  const borderColor = isDark ? '#30363D' : '#E1E4E8';
  const muted = isDark ? '#8B949E' : '#586069';

  const renderDriveFile = (file: DriveFile) => (
    <Pressable
      key={file.id}
      style={[styles.card, { backgroundColor: cardBg, borderColor }]}
      onPress={() => Linking.openURL(file.webViewLink)}
    >
      <View style={styles.cardHeader}>
        {file.iconLink ? (
          <Image source={{ uri: file.iconLink }} style={{ width: 16, height: 16, marginRight: 8 }} contentFit="cover" cachePolicy="memory-disk" />
        ) : (
          <Ionicons name="document-text-outline" size={16} color={colors.primary} style={{ marginRight: 8 }} />
        )}
        <Text style={[styles.cardTitle, { color: colors.text }]} numberOfLines={2}>
          {file.name}
        </Text>
      </View>
      <View style={styles.cardMeta}>
        <Text style={[styles.metaText, { color: muted }]}>
          Изменено: {new Date(file.modifiedTime).toLocaleDateString()}
        </Text>
      </View>
    </Pressable>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: borderColor }]}>
        <Text style={[styles.title, { color: colors.text }]}>Файлы и Дизайн</Text>
      </View>

      <View style={styles.tabsRow}>
        <Pressable
          style={[styles.tabBtn, activeTab === 'drive' && { borderBottomColor: colors.primary, borderBottomWidth: 2 }]}
          onPress={() => setActiveTab('drive')}
        >
          <Ionicons name="logo-google" size={16} color={activeTab === 'drive' ? colors.primary : muted} />
          <Text style={[styles.tabLabel, { color: activeTab === 'drive' ? colors.primary : muted }]}>Google Drive</Text>
        </Pressable>
        <Pressable
          style={[styles.tabBtn, activeTab === 'figma' && { borderBottomColor: colors.primary, borderBottomWidth: 2 }]}
          onPress={() => setActiveTab('figma')}
        >
          <Ionicons name="logo-figma" size={16} color={activeTab === 'figma' ? colors.primary : muted} />
          <Text style={[styles.tabLabel, { color: activeTab === 'figma' ? colors.primary : muted }]}>Figma</Text>
        </Pressable>
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.listContent}>
        {activeTab === 'drive' && (
          <>
            {driveLoading && <ActivityIndicator color={colors.primary} style={{ marginTop: 32 }} />}
            
            {driveError && (
              <View style={[styles.errorBox, { borderColor: '#F85149' }]}>
                <Ionicons name="warning-outline" size={16} color="#F85149" />
                <Text style={[styles.errorText, { color: '#F85149' }]}>{driveError}</Text>
              </View>
            )}

            {!isDriveConnected && (
              <Text style={{ color: muted, textAlign: 'center', marginTop: 40 }}>
                Google Drive не подключен. Перейдите в Интеграции.
              </Text>
            )}

            {isDriveConnected && !driveLoading && files.map(renderDriveFile)}

            {isDriveConnected && !driveLoading && files.length === 0 && !driveError && (
              <Text style={{ color: muted, textAlign: 'center', marginTop: 40 }}>Файлов не найдено.</Text>
            )}
          </>
        )}

        {activeTab === 'figma' && (
          <>
            {!figmaUrl ? (
              <Text style={{ color: muted, textAlign: 'center', marginTop: 40 }}>
                Ссылка на Figma не добавлена. Перейдите в Интеграции и добавьте fileUrl.
              </Text>
            ) : (
              <View style={[styles.figmaContainer, { borderColor, backgroundColor: cardBg }]}>
                {Platform.OS === 'web' ? (
                  // Web: Embed iframe directly
                  <iframe
                    src={`https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(figmaUrl)}`}
                    style={{ width: '100%', height: 600, border: 'none' }}
                    allowFullScreen
                  />
                ) : (
                  // Mobile: Show link out card
                  <View style={styles.figmaMobileCard}>
                    <Ionicons name="logo-figma" size={48} color="#F24E1E" style={{ marginBottom: 16 }} />
                    <Text style={[styles.figmaMobileTitle, { color: colors.text }]}>Макет Figma</Text>
                    <Text style={{ color: muted, textAlign: 'center', marginBottom: 20 }}>
                      Просмотр встроенных макетов пока доступен только в веб-версии. Нажмите ниже, чтобы открыть файл в приложении Figma.
                    </Text>
                    <Pressable
                      style={[styles.figmaOpenBtn, { backgroundColor: '#F24E1E' }]}
                      onPress={() => Linking.openURL(figmaUrl)}
                    >
                      <Text style={{ color: '#FFF', fontWeight: '700' }}>Открыть в Figma</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { padding: 16, borderBottomWidth: 1 },
  title: { fontSize: 20, fontWeight: '800' },
  tabsRow: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(150,150,150,0.2)' },
  tabBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14 },
  tabLabel: { fontSize: 14, fontWeight: '700' },
  listContent: { padding: 16, gap: 12 },
  card: { borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, padding: 14, gap: 10 },
  cardHeader: { flexDirection: 'row', alignItems: 'center' },
  cardTitle: { flex: 1, fontSize: 14, fontWeight: '600', lineHeight: 20 },
  cardMeta: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  metaText: { fontSize: 12 },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 12, marginBottom: 8 },
  errorText: { flex: 1, fontSize: 13 },
  figmaContainer: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', minHeight: 300 },
  figmaMobileCard: { padding: 30, alignItems: 'center', justifyContent: 'center' },
  figmaMobileTitle: { fontSize: 18, fontWeight: '800', marginBottom: 8 },
  figmaOpenBtn: { paddingHorizontal: 24, paddingVertical: 12, borderRadius: 8 },
});
