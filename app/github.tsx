// ============================================================
// GitHubScreen — реальный GitHub виджет
// Показывает PR, коммиты, issues из реального репозитория
// ============================================================

import React, { useEffect, useState } from 'react';
import {
View,
Text,
ScrollView,
Pressable,
StyleSheet,
ActivityIndicator,
TextInput,
Modal,
Linking,
Platform,
} from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useGitHubAPI } from '@/hooks/useGitHubAPI';
import { useIntegrationStore } from '@/store/useIntegrationStore';

type Tab = 'prs' | 'commits' | 'issues' | 'repos';

export default function GitHubScreen() {
  const { colors, isDark } = useAppTheme();
  const { updateConfig, connectIntegration, disconnectIntegration, integrations } = useIntegrationStore();
  const github = integrations.find(i => i.id === 'github');
  const {
    user, repos, prs, commits, issues,
    loading, error, isConnected, repoFullName,
    fetchAll, fetchPRs, fetchCommits, fetchIssues, fetchRepos,
  } = useGitHubAPI();

  const [tab, setTab] = useState<Tab>('prs');
  // Не открываем модалку автоматически: раньше при входе без подключения
  // она тут же перекрывала пустое состояние «GitHub не подключён».
  const [showSetup, setShowSetup] = useState(false);
  const [tokenInput, setTokenInput] = useState(github?.config.token || '');
  const [repoInput, setRepoInput] = useState(github?.config.repo || '');

  const cardBg = isDark ? '#161B22' : '#FFFFFF';
  const borderColor = isDark ? '#30363D' : '#E1E4E8';
  const muted = isDark ? '#8B949E' : '#586069';
  const subBg = isDark ? '#0D1117' : '#F6F8FA';

  useEffect(() => {
    if (isConnected) {
      fetchAll();
      setShowSetup(false);
    }
  }, [isConnected]);

  useEffect(() => {
    if (!isConnected) return;
    if (tab === 'prs') fetchPRs();
    else if (tab === 'commits') fetchCommits();
    else if (tab === 'issues') fetchIssues();
    else if (tab === 'repos') fetchRepos();
  }, [tab]);

  const handleSaveConfig = () => {
    if (!tokenInput.trim()) return;
    updateConfig('github', { token: tokenInput.trim(), repo: repoInput.trim() });
    connectIntegration('github', { token: tokenInput.trim(), repo: repoInput.trim() });
    setShowSetup(false);
    setTimeout(() => fetchAll(), 300);
  };

  const handleDisconnect = () => {
    disconnectIntegration('github');
    setShowSetup(true);
    setTokenInput('');
    setRepoInput('');
  };

  const prStateColor = (state: string, draft: boolean) => {
    if (draft) return '#8B949E';
    if (state === 'open') return '#3FB950';
    if (state === 'closed') return '#F85149';
    return '#A371F7';
  };

  const prStateIcon = (state: string, draft: boolean): any => {
    if (draft) return 'git-branch-outline';
    if (state === 'open') return 'git-pull-request';
    if (state === 'closed') return 'close-circle-outline';
    return 'checkmark-circle-outline';
  };

  const timeAgo = (dateStr: string) => {
    const diff = Date.now() - new Date(dateStr).getTime();
    const h = Math.floor(diff / 3600000);
    const d = Math.floor(diff / 86400000);
    if (h < 1) return 'только что';
    if (h < 24) return `${h}ч назад`;
    return `${d}д назад`;
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: borderColor }]}>
        <View style={styles.headerLeft}>
          <Ionicons name="logo-github" size={28} color={colors.text} />
          <View>
            <Text style={[styles.title, { color: colors.text }]}>GitHub</Text>
            {user && (
              <Text style={[styles.subtitle, { color: muted }]}>@{user.login} · {user.public_repos} repos</Text>
            )}
          </View>
        </View>
        <View style={styles.headerRight}>
          {isConnected && (
            <View style={styles.connectedBadge}>
              <View style={styles.greenDot} />
              <Text style={styles.connectedText}>Подключено</Text>
            </View>
          )}
          <Pressable
            style={[styles.settingsBtn, { borderColor }]}
            onPress={() => setShowSetup(true)}
          >
            <Ionicons name="settings-outline" size={18} color={muted} />
          </Pressable>
        </View>
      </View>

      {/* Not connected */}
      {!isConnected ? (
        <View style={styles.emptyState}>
          <Ionicons name="logo-github" size={64} color={muted} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>GitHub не подключён</Text>
          <Text style={[styles.emptyDesc, { color: muted }]}>
            Добавь Personal Access Token чтобы видеть PR, коммиты и issues прямо здесь
          </Text>
          <Pressable
            style={[styles.connectBtn, { backgroundColor: colors.primary }]}
            onPress={() => setShowSetup(true)}
          >
            <Ionicons name="link-outline" size={18} color="#000" />
            <Text style={styles.connectBtnText}>Подключить GitHub</Text>
          </Pressable>
          <Pressable onPress={() => Linking.openURL('https://github.com/settings/tokens/new')}>
            <Text style={[styles.linkText, { color: colors.primary }]}>
              Создать токен на GitHub →
            </Text>
          </Pressable>
        </View>
      ) : (
        <>
          {/* Repo indicator */}
          {repoFullName && (
            <Pressable
              style={[styles.repoBar, { backgroundColor: subBg, borderColor }]}
              onPress={() => Linking.openURL(`https://github.com/${repoFullName}`)}
            >
              <Ionicons name="git-branch-outline" size={14} color={colors.primary} />
              <Text style={[styles.repoBarText, { color: colors.primary }]}>{repoFullName}</Text>
              <Ionicons name="open-outline" size={14} color={muted} />
            </Pressable>
          )}

          {/* Tabs */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabsRow}>
            {(['prs', 'commits', 'issues', 'repos'] as Tab[]).map((t) => (
              <Pressable
                key={t}
                style={[styles.tabBtn, tab === t && { borderBottomColor: colors.primary, borderBottomWidth: 2 }]}
                onPress={() => setTab(t)}
              >
                <Ionicons
                  name={
                    t === 'prs' ? 'git-pull-request' :
                    t === 'commits' ? 'git-commit-outline' :
                    t === 'issues' ? 'bug-outline' : 'folder-outline'
                  }
                  size={15}
                  color={tab === t ? colors.primary : muted}
                />
                <Text style={[styles.tabLabel, { color: tab === t ? colors.primary : muted }]}>
                  {t === 'prs' ? 'Pull Requests' :
                   t === 'commits' ? 'Коммиты' :
                   t === 'issues' ? 'Issues' : 'Репозитории'}
                </Text>
                {t === 'prs' && prs.filter(p => p.state === 'open').length > 0 && (
                  <View style={[styles.badge, { backgroundColor: '#3FB950' }]}>
                    <Text style={styles.badgeText}>{prs.filter(p => p.state === 'open').length}</Text>
                  </View>
                )}
                {t === 'issues' && issues.length > 0 && (
                  <View style={[styles.badge, { backgroundColor: '#F85149' }]}>
                    <Text style={styles.badgeText}>{issues.length}</Text>
                  </View>
                )}
              </Pressable>
            ))}
          </ScrollView>

          {/* Content */}
          <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
            {loading && <ActivityIndicator color={colors.primary} style={{ marginTop: 32 }} />}
            {error && (
              <View style={[styles.errorBox, { borderColor: '#F85149' }]}>
                <Ionicons name="warning-outline" size={16} color="#F85149" />
                <Text style={[styles.errorText, { color: '#F85149' }]}>{error}</Text>
              </View>
            )}

            {/* PRs */}
            {tab === 'prs' && !loading && prs.map((pr) => (
              <Pressable
                key={pr.id}
                style={[styles.card, { backgroundColor: cardBg, borderColor }]}
                onPress={() => Linking.openURL(pr.html_url)}
              >
                <View style={styles.cardHeader}>
                  <Ionicons name={prStateIcon(pr.state, pr.draft)} size={18} color={prStateColor(pr.state, pr.draft)} />
                  <Text style={[styles.cardTitle, { color: colors.text }]} numberOfLines={2}>{pr.title}</Text>
                </View>
                <View style={styles.cardMeta}>
                  {pr.user?.avatar_url && (
                    <Image source={{ uri: pr.user.avatar_url }} style={styles.avatar} contentFit="cover" cachePolicy="memory-disk" />
                  )}
                  <Text style={[styles.metaText, { color: muted }]}>
                    #{pr.number} · {pr.user?.login} · {timeAgo(pr.created_at)}
                  </Text>
                  <View style={[styles.statePill, { backgroundColor: prStateColor(pr.state, pr.draft) + '20' }]}>
                    <Text style={[styles.stateText, { color: prStateColor(pr.state, pr.draft) }]}>
                      {pr.draft ? 'Draft' : pr.state}
                    </Text>
                  </View>
                </View>
              </Pressable>
            ))}

            {/* Commits */}
            {tab === 'commits' && !loading && commits.map((c) => (
              <Pressable
                key={c.sha}
                style={[styles.card, { backgroundColor: cardBg, borderColor }]}
                onPress={() => Linking.openURL(c.html_url)}
              >
                <View style={styles.cardHeader}>
                  <Ionicons name="git-commit-outline" size={16} color="#A371F7" />
                  <Text style={[styles.cardTitle, { color: colors.text }]} numberOfLines={2}>
                    {c.commit.message.split('\n')[0]}
                  </Text>
                </View>
                <View style={styles.cardMeta}>
                  {c.author?.avatar_url && (
                    <Image source={{ uri: c.author.avatar_url }} style={styles.avatar} contentFit="cover" cachePolicy="memory-disk" />
                  )}
                  <Text style={[styles.metaText, { color: muted }]}>
                    {c.sha.slice(0, 7)} · {c.commit.author.name} · {timeAgo(c.commit.author.date)}
                  </Text>
                </View>
              </Pressable>
            ))}

            {/* Issues */}
            {tab === 'issues' && !loading && issues.map((issue) => (
              <Pressable
                key={issue.id}
                style={[styles.card, { backgroundColor: cardBg, borderColor }]}
                onPress={() => Linking.openURL(issue.html_url)}
              >
                <View style={styles.cardHeader}>
                  <Ionicons name="bug-outline" size={16} color="#F85149" />
                  <Text style={[styles.cardTitle, { color: colors.text }]} numberOfLines={2}>{issue.title}</Text>
                </View>
                <View style={styles.cardMeta}>
                  {issue.user?.avatar_url && (
                    <Image source={{ uri: issue.user.avatar_url }} style={styles.avatar} contentFit="cover" cachePolicy="memory-disk" />
                  )}
                  <Text style={[styles.metaText, { color: muted }]}>
                    #{issue.number} · {issue.user?.login} · {timeAgo(issue.created_at)}
                  </Text>
                </View>
                {issue.labels.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 6, flexGrow: 0, flexShrink: 0 }}>
                    {issue.labels.map((label) => (
                      <View
                        key={label.name}
                        style={[styles.label, { backgroundColor: `#${label.color}30`, borderColor: `#${label.color}` }]}
                      >
                        <Text style={[styles.labelText, { color: `#${label.color}` }]}>{label.name}</Text>
                      </View>
                    ))}
                  </ScrollView>
                )}
              </Pressable>
            ))}

            {/* Repos */}
            {tab === 'repos' && !loading && repos.map((repo) => (
              <Pressable
                key={repo.id}
                style={[styles.card, { backgroundColor: cardBg, borderColor }]}
                onPress={() => Linking.openURL(repo.html_url)}
              >
                <View style={styles.cardHeader}>
                  <Ionicons name="folder-outline" size={16} color={colors.primary} />
                  <Text style={[styles.cardTitle, { color: colors.primary }]}>{repo.full_name}</Text>
                </View>
                {repo.description && (
                  <Text style={[styles.repoDesc, { color: muted }]} numberOfLines={2}>{repo.description}</Text>
                )}
                <View style={styles.repoStats}>
                  <View style={styles.repoStat}>
                    <Ionicons name="star-outline" size={13} color={muted} />
                    <Text style={[styles.metaText, { color: muted }]}>{repo.stargazers_count}</Text>
                  </View>
                  <View style={styles.repoStat}>
                    <Ionicons name="bug-outline" size={13} color={muted} />
                    <Text style={[styles.metaText, { color: muted }]}>{repo.open_issues_count} issues</Text>
                  </View>
                  <Pressable
                    style={[styles.useRepoBtn, { borderColor: colors.primary }]}
                    onPress={() => {
                      updateConfig('github', { repo: repo.full_name });
                      setRepoInput(repo.full_name);
                    }}
                  >
                    <Text style={[styles.useRepoBtnText, { color: colors.primary }]}>Использовать</Text>
                  </Pressable>
                </View>
              </Pressable>
            ))}

            {!loading && !error && (
              (tab === 'prs' && prs.length === 0) ||
              (tab === 'commits' && commits.length === 0) ||
              (tab === 'issues' && issues.length === 0) ||
              (tab === 'repos' && repos.length === 0)
            ) && (
              <View style={styles.emptyTab}>
                <Ionicons name="checkmark-circle-outline" size={40} color={muted} />
                <Text style={[{ color: muted, marginTop: 8, fontSize: 14 }]}>Нет данных</Text>
              </View>
            )}
          </ScrollView>
        </>
      )}

      {/* Setup Modal */}
      <Modal visible={showSetup} transparent animationType="fade" onRequestClose={() => setShowSetup(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalBox, { backgroundColor: cardBg, borderColor }]}>
            <View style={styles.modalHeader}>
              <Ionicons name="logo-github" size={24} color={colors.text} />
              <Text style={[styles.modalTitle, { color: colors.text }]}>Настройка GitHub</Text>
              <Pressable onPress={() => setShowSetup(false)}>
                <Ionicons name="close" size={22} color={muted} />
              </Pressable>
            </View>

            <Text style={[styles.inputLabel, { color: muted }]}>Personal Access Token</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor, backgroundColor: subBg }]}
              value={tokenInput}
              onChangeText={setTokenInput}
              placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
              placeholderTextColor={muted}
              secureTextEntry
              autoCapitalize="none"
            />
            <Pressable onPress={() => Linking.openURL('https://github.com/settings/tokens/new?scopes=repo,read:user')}>
              <Text style={[styles.linkText, { color: colors.primary, marginBottom: 12 }]}>
                Создать токен (нужны права: repo, read:user) →
              </Text>
            </Pressable>

            <Text style={[styles.inputLabel, { color: muted }]}>Репозиторий (необязательно)</Text>
            <TextInput
              style={[styles.input, { color: colors.text, borderColor, backgroundColor: subBg }]}
              value={repoInput}
              onChangeText={setRepoInput}
              placeholder="owner/repository"
              placeholderTextColor={muted}
              autoCapitalize="none"
            />

            <View style={styles.modalBtns}>
              {isConnected && (
                <Pressable style={[styles.disconnectBtn, { borderColor: '#F85149' }]} onPress={handleDisconnect}>
                  <Text style={{ color: '#F85149', fontWeight: '600' }}>Отключить</Text>
                </Pressable>
              )}
              <Pressable
                style={[styles.saveBtn, { backgroundColor: colors.primary, opacity: tokenInput.trim() ? 1 : 0.5 }]}
                onPress={handleSaveConfig}
                disabled={!tokenInput.trim()}
              >
                <Text style={{ color: '#000', fontWeight: '700' }}>Сохранить</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1 },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 20, fontWeight: '800' },
  subtitle: { fontSize: 12, marginTop: 1 },
  connectedBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#3FB95020', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12 },
  greenDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#3FB950' },
  connectedText: { color: '#3FB950', fontSize: 12, fontWeight: '600' },
  settingsBtn: { width: 34, height: 34, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
  repoBar: { flexDirection: 'row', alignItems: 'center', gap: 8, margin: 12, padding: 10, borderRadius: 8, borderWidth: 1 },
  repoBarText: { flex: 1, fontSize: 13, fontWeight: '600' },
  tabsRow: { paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(150,150,150,0.2)' },
  tabBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 12, marginRight: 4 },
  tabLabel: { fontSize: 13, fontWeight: '600' },
  badge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 10 },
  badgeText: { color: '#FFF', fontSize: 10, fontWeight: '700' },
  listContent: { padding: 12, paddingBottom: 40, gap: 8 },
  card: { borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, padding: 12, gap: 8 },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  cardTitle: { flex: 1, fontSize: 14, fontWeight: '600', lineHeight: 20 },
  cardMeta: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  avatar: { width: 18, height: 18, borderRadius: 9 },
  metaText: { fontSize: 12, flex: 1 },
  statePill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  stateText: { fontSize: 11, fontWeight: '700' },
  repoDesc: { fontSize: 12, lineHeight: 18 },
  repoStats: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  repoStat: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  useRepoBtn: { marginLeft: 'auto', borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 },
  useRepoBtnText: { fontSize: 12, fontWeight: '600' },
  label: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, marginRight: 6 },
  labelText: { fontSize: 11, fontWeight: '600' },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, padding: 12, marginBottom: 8 },
  errorText: { flex: 1, fontSize: 13 },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  emptyTitle: { fontSize: 20, fontWeight: '700' },
  emptyDesc: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  connectBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 10, marginTop: 8 },
  connectBtnText: { color: '#000', fontWeight: '700', fontSize: 15 },
  linkText: { fontSize: 13, fontWeight: '600', marginTop: 4 },
  emptyTab: { alignItems: 'center', paddingTop: 40 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalBox: { width: '100%', maxWidth: 400, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 20, gap: 10 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  modalTitle: { flex: 1, fontSize: 17, fontWeight: '800' },
  inputLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  input: { height: 44, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, paddingHorizontal: 12, fontSize: 14 },
  modalBtns: { flexDirection: 'row', gap: 10, marginTop: 8 },
  disconnectBtn: { flex: 1, height: 42, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  saveBtn: { flex: 1, height: 42, borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
});

