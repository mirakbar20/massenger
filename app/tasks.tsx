import React, { useEffect, useState } from 'react';
import {
View,
Text,
StyleSheet,
ScrollView,
Pressable,
ActivityIndicator,
Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useTaskTrackerAPI, JiraIssue, LinearIssue } from '@/hooks/useTaskTrackerAPI';
import { supabase } from '@/lib/supabase';

type Tab = 'linear' | 'jira';

export default function TasksScreen() {
  const { colors, isDark } = useAppTheme();
  const [activeTab, setActiveTab] = useState<Tab>('linear');

  const {
    linearIssues,
    jiraIssues,
    fetchLinearIssues,
    fetchJiraIssues,
    loading,
    error,
    isLinearConnected,
    isJiraConnected,
  } = useTaskTrackerAPI();

  useEffect(() => {
    if (activeTab === 'linear' && isLinearConnected) {
      fetchLinearIssues();
    } else if (activeTab === 'jira' && isJiraConnected) {
      fetchJiraIssues();
    }
  }, [activeTab, isLinearConnected, isJiraConnected]);

  // Jira/Linear Edge Functions broadcast a short event after a signed webhook
  // arrives. Refresh the visible tracker data instead of polling.
  useEffect(() => {
    if (!isLinearConnected && !isJiraConnected) return;

    const channel = supabase
      .channel('integrations')
      .on('broadcast', { event: 'linear_update' }, () => {
        if (isLinearConnected) void fetchLinearIssues();
      })
      .on('broadcast', { event: 'jira_update' }, () => {
        if (isJiraConnected) void fetchJiraIssues();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [fetchLinearIssues, fetchJiraIssues, isLinearConnected, isJiraConnected]);

  const cardBg = isDark ? '#161B22' : '#FFFFFF';
  const borderColor = isDark ? '#30363D' : '#E1E4E8';
  const muted = isDark ? '#8B949E' : '#586069';

  const renderLinearIssue = (issue: LinearIssue) => (
    <Pressable key={issue.id} style={[styles.card, { backgroundColor: cardBg, borderColor }]} onPress={() => Linking.openURL(issue.url)}>
      <View style={styles.cardHeader}>
        <Ionicons name="shapes-outline" size={16} color="#5E6AD2" />
        <Text style={[styles.cardTitle, { color: colors.text }]} numberOfLines={2}>{issue.title}</Text>
      </View>
      <View style={styles.cardMeta}>
        <View style={[styles.statePill, { borderColor: issue.state.color }]}>
          <Text style={[styles.stateText, { color: issue.state.color }]}>{issue.state.name}</Text>
        </View>
        <Text style={[styles.metaText, { color: muted }]}>
          {issue.assignee?.name || 'Unassigned'}
        </Text>
      </View>
    </Pressable>
  );

  const renderJiraIssue = (issue: JiraIssue) => (
    <Pressable key={issue.id} style={[styles.card, { backgroundColor: cardBg, borderColor }]} onPress={() => Linking.openURL(issue.url)}>
      <View style={styles.cardHeader}>
        <Ionicons name="albums-outline" size={16} color="#0052CC" />
        <Text style={[styles.cardTitle, { color: colors.text }]} numberOfLines={2}>{issue.fields.summary}</Text>
      </View>
      <View style={styles.cardMeta}>
        <View style={[styles.statePill, { borderColor }]}>
          <Text style={[styles.stateText, { color: colors.text }]}>{issue.fields.status.name}</Text>
        </View>
        <Text style={[styles.metaText, { color: muted }]}>
          {issue.fields.assignee?.displayName || 'Unassigned'}
        </Text>
      </View>
    </Pressable>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: borderColor }]}>
        <Text style={[styles.title, { color: colors.text }]}>Мои задачи</Text>
      </View>

      <View style={styles.tabsRow}>
        <Pressable
          style={[styles.tabBtn, activeTab === 'linear' && { borderBottomColor: colors.primary, borderBottomWidth: 2 }]}
          onPress={() => setActiveTab('linear')}
        >
          <Ionicons name="shapes-outline" size={16} color={activeTab === 'linear' ? colors.primary : muted} />
          <Text style={[styles.tabLabel, { color: activeTab === 'linear' ? colors.primary : muted }]}>Linear</Text>
        </Pressable>
        <Pressable
          style={[styles.tabBtn, activeTab === 'jira' && { borderBottomColor: colors.primary, borderBottomWidth: 2 }]}
          onPress={() => setActiveTab('jira')}
        >
          <Ionicons name="albums-outline" size={16} color={activeTab === 'jira' ? colors.primary : muted} />
          <Text style={[styles.tabLabel, { color: activeTab === 'jira' ? colors.primary : muted }]}>Jira</Text>
        </Pressable>
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.listContent}>
        {loading && <ActivityIndicator color={colors.primary} style={{ marginTop: 32 }} />}
        
        {error && (
          <View style={[styles.errorBox, { borderColor: '#F85149' }]}>
            <Ionicons name="warning-outline" size={16} color="#F85149" />
            <Text style={[styles.errorText, { color: '#F85149' }]}>{error}</Text>
          </View>
        )}

        {activeTab === 'linear' && !isLinearConnected && (
          <Text style={{ color: muted, textAlign: 'center', marginTop: 40 }}>Linear не подключен. Перейдите в Интеграции.</Text>
        )}
        {activeTab === 'linear' && isLinearConnected && !loading && linearIssues.map(renderLinearIssue)}

        {activeTab === 'jira' && !isJiraConnected && (
          <Text style={{ color: muted, textAlign: 'center', marginTop: 40 }}>Jira не подключена. Перейдите в Интеграции.</Text>
        )}
        {activeTab === 'jira' && isJiraConnected && !loading && jiraIssues.map(renderJiraIssue)}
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
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  cardTitle: { flex: 1, fontSize: 14, fontWeight: '600', lineHeight: 20 },
  cardMeta: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  statePill: { borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  stateText: { fontSize: 11, fontWeight: '700' },
  metaText: { fontSize: 12 },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 12, marginBottom: 8 },
  errorText: { flex: 1, fontSize: 13 },
});
