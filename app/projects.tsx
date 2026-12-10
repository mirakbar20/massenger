import React, { useMemo, useState } from 'react';
import {
Platform,
Pressable,
TouchableOpacity,
ScrollView,
StyleSheet,
Text,
TextInput,
Linking,
useWindowDimensions,
View,
Modal,
FlatList,
ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Avatar } from '@/components/ui';
import { Layout } from '@/constants/Layout';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useWorkspaceStore, Room, FeedItem, KanbanCard, FileItem } from '@/store/useWorkspaceStore';
import { useIntegrationStore } from '@/store/useIntegrationStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useOrgStore } from '@/store/useOrgStore';
import { useSupabaseProjects } from '@/hooks/useSupabaseProjects';
import { useGoogleDriveAPI } from '@/hooks/useGoogleDriveAPI';
import BottomSheet from '@gorhom/bottom-sheet';
import { IntegrationsModal } from '@/components/ui';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Clipboard from 'expo-clipboard';
import { platformAlert } from '@/lib/platformAlert';
import { supabase } from '@/lib/supabase';
import * as ExpoLinking from 'expo-linking';

type IoniconName = keyof typeof Ionicons.glyphMap;

const ACCENT_COLORS = ['#22D3EE', '#34D399', '#60A5FA', '#F97316', '#A78BFA', '#F43F5E'];
const ALL_WIDGET_TYPES = [
  { key: 'figma', label: 'Дизайн Figma', icon: 'logo-figma' as IoniconName, color: '#F24E1E' },
  { key: 'github', label: 'Активность GitHub', icon: 'logo-github' as IoniconName, color: '#A78BFA' },
  { key: 'jira', label: 'Доска задач Jira', icon: 'checkbox-outline' as IoniconName, color: '#2563EB' },
  { key: 'drive', label: 'Файлы Google Drive', icon: 'cloud-outline' as IoniconName, color: '#34D399' },
  { key: 'kyc', label: 'KYC Аудит', icon: 'shield-checkmark' as IoniconName, color: '#10B981' },
];

export default function ProjectsScreen() {
  const { colors, isDark } = useAppTheme();
  const { profile, user } = useAuthStore();
  const { workspaces, activeWorkspaceId, fetchWorkspaces, createWorkspace, setActiveWorkspace } = useOrgStore();
  const { width } = useWindowDimensions();

  // Responsive breakpoints
  const isMobile = width < 768;
  const isTablet = width >= 768 && width < 1100;
  const isDesktop = width >= 1100;

  // Store bindings
  const {
    rooms,
    activeRoomId,
    tasks,
    files,
    feedItems,
    roomWidgets,
    setActiveRoomId,
    toggleHideRoom,
    toggleRoomWidget,
    saveIntegrations,
  } = useWorkspaceStore();
  const githubIntegration = useIntegrationStore((state) =>
    state.integrations.find((item) => item.id === 'github')
  );

  // Supabase-backed actions (replace local createRoom, deleteRoom, addTask etc.)
  const {
    createProject,
    deleteProject,
    renameProject,
    createTask,
    moveTask,
    removeTask,
    createFeedItem,
    removeFeedItem,
    uploadProjectFile,
    getProjectFileUrl,
    loadProjects,
  } = useSupabaseProjects();
  const { files: driveFiles, loading: driveLoading, error: driveError, fetchFiles } = useGoogleDriveAPI();

  // Navigation states
  const [mobileView, setMobileView] = useState<'rooms' | 'workspace'>('rooms');
  const [showWorkspaceModal, setShowWorkspaceModal] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState('');
  const [isCreatingWorkspace, setIsCreatingWorkspace] = useState(false);
  const activeWorkspace = workspaces.find((workspace) => workspace.id === activeWorkspaceId);
  const [activeTab, setActiveTab] = useState<'chat' | 'widgets'>('chat'); // For Mobile and Tablet views

  // Modals & form states
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSubtitle, setNewSubtitle] = useState('');
  const [newAccent, setNewAccent] = useState('#22D3EE');

  const [showEditModal, setShowEditModal] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editSubtitle, setEditSubtitle] = useState('');

  const [showIntegrationsModal, setShowIntegrationsModal] = useState(false);
  
  const [showAddTaskModal, setShowAddTaskModal] = useState(false);
  const [taskText, setTaskText] = useState('');
  const [taskColumn, setTaskColumn] = useState<'Kanban' | 'Review' | 'Project'>('Kanban');
  const [taskColor, setTaskColor] = useState('#22D3EE');

  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState('Рабочее пространство готово');
  const [showHiddenList, setShowHiddenList] = useState(false);

  // Figma Custom Widget States
  // Do not show fabricated provider data. Real comments are added by the user
  // until the Figma webhook/API connector is configured.
  const [figmaComments, setFigmaComments] = useState<{ id: string; author: string; text: string }[]>([]);
  const [newFigmaComment, setNewFigmaComment] = useState('');
  const [selectedLayer, setSelectedLayer] = useState<string | null>(null);

  // Computed Room values
  const visibleRooms = useMemo(() => rooms.filter(r => !r.hidden), [rooms]);
  const hiddenRooms = useMemo(() => rooms.filter(r => r.hidden), [rooms]);

  const activeRoomData = useMemo(() => {
    if (!activeRoomId) return null;
    return rooms.find((room) => room.id === activeRoomId) || null;
  }, [rooms, activeRoomId]);

  const currentRoomId = activeRoomData?.id || '';
  const currentFeed = useMemo(() => (currentRoomId ? feedItems[currentRoomId] || [] : []), [feedItems, currentRoomId]);
  const currentTasks = useMemo(() => (currentRoomId ? tasks[currentRoomId] || [] : []), [tasks, currentRoomId]);
  const currentFiles = useMemo(() => (currentRoomId ? files[currentRoomId] || [] : []), [files, currentRoomId]);
  const enabledWidgets = useMemo(() => (currentRoomId ? roomWidgets[currentRoomId] || [] : []), [roomWidgets, currentRoomId]);

  const moveWidget = (widgetKey: string, direction: -1 | 1) => {
    if (!currentRoomId) return;
    const index = enabledWidgets.indexOf(widgetKey);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= enabledWidgets.length) return;
    const nextWidgets = [...enabledWidgets];
    [nextWidgets[index], nextWidgets[nextIndex]] = [nextWidgets[nextIndex], nextWidgets[index]];
    void saveIntegrations(currentRoomId, nextWidgets);
  };

  React.useEffect(() => {
    if (enabledWidgets.includes('drive')) {
      fetchFiles();
    }
  }, [enabledWidgets, currentRoomId, fetchFiles]);

  React.useEffect(() => {
    if (user?.id) {
      void fetchWorkspaces();
    }
  }, [user?.id]);

  React.useEffect(() => {
    if (activeWorkspaceId) {
      void loadProjects();
    }
  }, [activeWorkspaceId, loadProjects]);

  const handleCopyWorkspaceInvite = async () => {
    if (!activeWorkspaceId) return;
    const { data, error } = await supabase.rpc('create_workspace_invite', {
      p_workspace_id: activeWorkspaceId,
      p_role: 'member',
    });
    if (error || !data) {
      platformAlert('Ошибка', error?.message || 'Не удалось создать приглашение.');
      return;
    }
    const link = ExpoLinking.createURL(`/workspace/join/${data}`);
    await Clipboard.setStringAsync(link);
    platformAlert('Приглашение скопировано', link);
  };

  const handleCreateWorkspace = async () => {
    const name = newWorkspaceName.trim();
    if (!name || isCreatingWorkspace) return;
    setIsCreatingWorkspace(true);
    try {
      const workspace = await createWorkspace(name);
      if (!workspace) {
        platformAlert('Ошибка', 'Не удалось создать рабочее пространство.');
        return;
      }
      setNewWorkspaceName('');
      setShowWorkspaceModal(false);
      await loadProjects();
    } finally {
      setIsCreatingWorkspace(false);
    }
  };

  const panelBg = isDark ? '#10141B' : '#FFFFFF';
  const raisedSurface = isDark ? '#171C24' : '#F7FAFC';
  const subtleSurface = isDark ? '#202732' : '#E8EEF5';
  const borderColor = isDark ? '#28313F' : '#D8E1EA';
  const mutedText = isDark ? '#9AA8B8' : '#5C6B7A';
  const workspaceBackground = isDark ? '#090B10' : '#EEF3F8';

  const handleSend = async () => {
    const text = draft.trim();
    if (!text || !currentRoomId) return;

    const saved = await createFeedItem(currentRoomId, {
      author: profile?.name || profile?.username || 'Вы',
      role: profile?.isPremium ? 'Premium member' : 'Member',
      avatar: profile?.avatar || '',
      kind: 'text',
      body: text,
    });
    if (saved) {
      setDraft('');
    } else {
      platformAlert('Не удалось отправить', 'Проверьте подключение и права доступа к проекту.');
    }
  };

  const handleCreateRoomSubmit = async () => {
    if (!newTitle.trim()) return;
    const created = await createProject(newTitle.trim(), newSubtitle.trim() || 'Custom workspace', newAccent);
    if (!created) {
      platformAlert('Не удалось создать проект', 'Проверьте подключение и применённые миграции Supabase.');
      return;
    }
    setNewTitle('');
    setNewSubtitle('');
    setShowCreateModal(false);
    setNotice('Рабочая зона создана');
    if (isMobile) setMobileView('workspace');
  };

  const handleEditRoomSubmit = async () => {
    if (!editTitle.trim() || !currentRoomId) return;
    const saved = await renameProject(currentRoomId, editTitle.trim(), editSubtitle.trim());
    if (saved) {
      setShowEditModal(false);
    } else {
      platformAlert('Не удалось сохранить', 'Только владелец проекта может менять его название и описание.');
    }
  };

  const handleDeleteProject = () => {
    if (!currentRoomId) return;
    platformAlert(
      'Удалить проект?',
      'Проект, задачи и лента будут удалены. Действие нельзя отменить.',
      [
        { text: 'Отмена', style: 'cancel' },
        {
          text: 'Удалить',
          style: 'destructive',
          onPress: async () => {
            const deleted = await deleteProject(currentRoomId);
            if (!deleted) {
              platformAlert('Не удалось удалить', 'Только владелец проекта может удалить его.');
            }
          },
        },
      ]
    );
  };

  const handleAddTaskSubmit = async () => {
    if (!taskText.trim() || !currentRoomId) return;
    const created = await createTask(currentRoomId, taskText.trim(), taskColor, taskColumn);
    if (!created) {
      platformAlert('Не удалось добавить задачу', 'Проверьте подключение и права доступа к проекту.');
      return;
    }
    setTaskText('');
    setShowAddTaskModal(false);
  };

  const handlePickFile = async () => {
    if (!currentRoomId) return;
    const result = await DocumentPicker.getDocumentAsync({
      type: '*/*',
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (result.canceled || !result.assets?.[0]) return;

    const asset = result.assets[0];
    const uploaded = await uploadProjectFile(currentRoomId, {
      uri: asset.uri,
      name: asset.name,
      mimeType: asset.mimeType,
      size: asset.size,
    });
    if (!uploaded) {
      platformAlert('Не удалось загрузить файл', 'Проверьте подключение и права доступа к проекту.');
    }
  };

  const handleOpenProjectFile = async (file: FileItem) => {
    if (!file.path) return;
    const url = await getProjectFileUrl(file.path);
    if (url) {
      await Linking.openURL(url);
    } else {
      platformAlert('Файл недоступен', 'Ссылка устарела или у вас больше нет доступа к проекту.');
    }
  };

  const handleAddFigmaComment = () => {
    if (!newFigmaComment.trim()) return;
    setFigmaComments((prev) => [
      ...prev,
      { id: Date.now().toString(), author: profile?.name || profile?.username || 'Вы', text: newFigmaComment.trim() },
    ]);
    setNewFigmaComment('');
  };

  const handleDeleteFeedItem = async (itemId: string) => {
    if (!currentRoomId) return;
    const removed = await removeFeedItem(currentRoomId, itemId);
    if (!removed) {
      platformAlert('Не удалось удалить', 'Проверьте права доступа и подключение.');
    }
  };

  // Render components
  const renderFeedCard = (item: FeedItem) => (
    <View key={item.id} style={styles.feedRow}>
      <Avatar uri={item.avatar} name={item.author} size="sm" />
      <View style={[styles.feedBubble, { backgroundColor: raisedSurface, borderColor }]}>
        <View style={styles.feedHeader}>
          <View style={styles.feedAuthor}>
            <Text style={[styles.feedAuthorText, { color: colors.text }]} numberOfLines={1}>
              {item.author}
            </Text>
            <Text style={[styles.feedRoleText, { color: mutedText }]} numberOfLines={1}>
              {item.role}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Text style={[styles.feedTime, { color: mutedText }]}>{item.time}</Text>
            <Pressable onPress={() => handleDeleteFeedItem(item.id)}>
              <Ionicons name="trash-outline" size={13} color={mutedText} />
            </Pressable>
          </View>
        </View>
        <Text style={[styles.feedText, { color: colors.text }]}>{item.body}</Text>
      </View>
    </View>
  );

  // Modular Custom Widgets renders
  const renderFigmaWidget = () => (
    <View style={[styles.widgetWrapper, { backgroundColor: panelBg, borderColor }]}>
      <View style={styles.widgetHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="logo-figma" size={16} color="#F24E1E" />
          <Text style={[styles.widgetTitle, { color: colors.text }]}>Инспектор Figma</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable onPress={() => moveWidget('figma', -1)} hitSlop={8}>
            <Ionicons name="chevron-up" size={16} color={mutedText} />
          </Pressable>
          <Pressable onPress={() => moveWidget('figma', 1)} hitSlop={8}>
            <Ionicons name="chevron-down" size={16} color={mutedText} />
          </Pressable>
          <Pressable onPress={() => toggleRoomWidget(currentRoomId, 'figma')}>
            <Ionicons name="close-circle-outline" size={16} color={mutedText} />
          </Pressable>
        </View>
      </View>

      <View style={[styles.figmaCanvas, { backgroundColor: isDark ? '#1E1E1E' : '#E5E5E5' }]}>
        <Pressable
          style={[styles.figmaLayer, { top: 20, left: 30, width: 80, height: 40, borderColor: selectedLayer === 'Header' ? colors.primary : '#FFF' }]}
          onPress={() => setSelectedLayer(selectedLayer === 'Header' ? null : 'Header')}
        >
          <Text style={styles.figmaLayerText}>Header</Text>
        </Pressable>
        <Pressable
          style={[styles.figmaLayer, { top: 80, left: 40, width: 140, height: 60, borderColor: selectedLayer === 'ContentCard' ? colors.primary : '#FFF' }]}
          onPress={() => setSelectedLayer(selectedLayer === 'ContentCard' ? null : 'ContentCard')}
        >
          <Text style={styles.figmaLayerText}>Content Card</Text>
        </Pressable>
        {selectedLayer && (
          <View style={styles.layerTooltip}>
            <Text style={{ color: '#FFF', fontSize: 9, fontWeight: '700' }}>{selectedLayer} (W: 100%, H: auto)</Text>
          </View>
        )}
      </View>

      <View style={{ gap: 8, marginTop: 10 }}>
        <Text style={{ color: colors.text, fontSize: 11, fontWeight: '700' }}>Обсуждение макета</Text>
        {figmaComments.map((comment) => (
          <View key={comment.id} style={[styles.figmaCommentRow, { backgroundColor: raisedSurface }]}>
            <Text style={{ color: colors.primary, fontSize: 10, fontWeight: '700' }}>{comment.author}:</Text>
            <Text style={{ color: colors.text, fontSize: 10, marginLeft: 4 }}>{comment.text}</Text>
          </View>
        ))}
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
          <TextInput
            style={[styles.figmaCommentInput, { color: colors.text, borderColor }]}
            value={newFigmaComment}
            onChangeText={setNewFigmaComment}
            placeholder="Оставить отзыв..."
            placeholderTextColor={mutedText}
          />
          <Pressable style={[styles.figmaCommentSendBtn, { backgroundColor: colors.primary }]} onPress={handleAddFigmaComment}>
            <Ionicons name="send" size={12} color="#000" />
          </Pressable>
        </View>
      </View>
    </View>
  );

  const renderGitHubWidget = () => {
    const connected = githubIntegration?.status === 'Connected';
    const repo = githubIntegration?.config.repo?.trim();

    return (
      <View style={[styles.widgetWrapper, { backgroundColor: panelBg, borderColor }]}>
        <View style={styles.widgetHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="logo-github" size={16} color="#A78BFA" />
            <Text style={[styles.widgetTitle, { color: colors.text }]}>GitHub</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Pressable onPress={() => moveWidget('github', -1)} hitSlop={8}>
              <Ionicons name="chevron-up" size={16} color={mutedText} />
            </Pressable>
            <Pressable onPress={() => moveWidget('github', 1)} hitSlop={8}>
              <Ionicons name="chevron-down" size={16} color={mutedText} />
            </Pressable>
            <Pressable onPress={() => toggleRoomWidget(currentRoomId, 'github')}>
              <Ionicons name="close-circle-outline" size={16} color={mutedText} />
            </Pressable>
          </View>
        </View>
        <View style={{ gap: 8 }}>
          <Text style={{ color: connected ? '#34D399' : mutedText, fontSize: 11, fontWeight: '700' }}>
            {connected ? `Подключено${repo ? `: ${repo}` : ''}` : 'GitHub не подключён'}
          </Text>
          <Text style={{ color: mutedText, fontSize: 10 }}>
            {connected
              ? 'PR, коммиты и issues открываются в реальном экране GitHub.'
              : 'Добавьте Personal Access Token и репозиторий, чтобы видеть реальные PR, коммиты и issues.'}
          </Text>
          <Pressable
            style={[styles.gitActionBtn, { borderColor: colors.primary }]}
            onPress={() => router.push('/github' as any)}
          >
            <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '700' }}>
              {connected ? 'Открыть GitHub' : 'Подключить GitHub'}
            </Text>
          </Pressable>
        </View>
      </View>
    );
  };

  const renderJiraWidget = () => (
    <View style={[styles.widgetWrapper, { backgroundColor: panelBg, borderColor }]}>
      <View style={styles.widgetHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="checkbox-outline" size={16} color="#2563EB" />
          <Text style={[styles.widgetTitle, { color: colors.text }]}>Задачи Jira</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable onPress={() => moveWidget('jira', -1)} hitSlop={8}>
            <Ionicons name="chevron-up" size={16} color={mutedText} />
          </Pressable>
          <Pressable onPress={() => moveWidget('jira', 1)} hitSlop={8}>
            <Ionicons name="chevron-down" size={16} color={mutedText} />
          </Pressable>
          <Pressable onPress={() => toggleRoomWidget(currentRoomId, 'jira')}>
            <Ionicons name="close-circle-outline" size={16} color={mutedText} />
          </Pressable>
        </View>
      </View>
      
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {['Kanban', 'Review', 'Project'].map((colName) => {
          const colTasks = currentTasks.filter((t) => t.status === colName);
          return (
            <View key={colName} style={[styles.colContainer, { backgroundColor: raisedSurface }]}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <Text style={{ color: mutedText, fontSize: 9, fontWeight: '700' }} numberOfLines={1}>{colName}</Text>
                <Pressable onPress={() => { setTaskColumn(colName as any); setShowAddTaskModal(true); }}>
                  <Ionicons name="add" size={12} color={colors.primary} />
                </Pressable>
              </View>
              {colTasks.map((t) => (
                <View key={t.id} style={[styles.miniTaskCard, { borderLeftColor: t.color, backgroundColor: subtleSurface }]}>
                  <Text style={{ color: colors.text, fontSize: 9, fontWeight: '700' }} numberOfLines={2}>{t.label}</Text>
                  <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 4, gap: 6 }}>
                    {colName !== 'Kanban' && (
                      <Pressable onPress={() => moveTask(currentRoomId, t.id, colName === 'Project' ? 'Review' : 'Kanban')}>
                        <Ionicons name="arrow-back" size={10} color={mutedText} />
                      </Pressable>
                    )}
                    {colName !== 'Project' && (
                      <Pressable onPress={() => moveTask(currentRoomId, t.id, colName === 'Kanban' ? 'Review' : 'Project')}>
                        <Ionicons name="arrow-forward" size={10} color={mutedText} />
                      </Pressable>
                    )}
                    <Pressable onPress={() => removeTask(currentRoomId, t.id)}>
                      <Ionicons name="trash-outline" size={10} color="#EF4444" />
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>
          );
        })}
      </View>
    </View>
  );

  const renderDriveWidget = () => (
    <View style={[styles.widgetWrapper, { backgroundColor: panelBg, borderColor }]}>
      <View style={styles.widgetHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="cloud-outline" size={16} color="#34D399" />
          <Text style={[styles.widgetTitle, { color: colors.text }]}>Файлы Drive</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable onPress={() => moveWidget('drive', -1)} hitSlop={8}>
            <Ionicons name="chevron-up" size={16} color={mutedText} />
          </Pressable>
          <Pressable onPress={() => moveWidget('drive', 1)} hitSlop={8}>
            <Ionicons name="chevron-down" size={16} color={mutedText} />
          </Pressable>
          <Pressable onPress={() => toggleRoomWidget(currentRoomId, 'drive')}>
            <Ionicons name="close-circle-outline" size={16} color={mutedText} />
          </Pressable>
        </View>
      </View>

      <Pressable style={[styles.addBtn, { borderColor }]} onPress={handlePickFile}>
        <Ionicons name="add" size={14} color={colors.primary} />
        <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '700' }}>Добавить файл</Text>
      </Pressable>

      <View style={{ gap: 6 }}>
        {driveLoading ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : (
          <>
          {driveError && (
            <Text style={{ color: '#F59E0B', fontSize: 11 }}>{driveError}</Text>
          )}
          {driveFiles.map((file) => (
            <Pressable key={file.id} style={[styles.fileRowItem, { backgroundColor: raisedSurface, borderColor }]} onPress={() => file.webViewLink && Linking.openURL(file.webViewLink)}>
              <Ionicons name="document-text-outline" size={14} color="#60A5FA" />
              <Text style={{ color: colors.text, fontSize: 11, flex: 1 }} numberOfLines={1}>{file.name}</Text>
              <Ionicons name="chevron-forward" size={12} color={mutedText} />
            </Pressable>
          ))}
          {currentFiles.map((file) => (
            <Pressable key={file.id} style={[styles.fileRowItem, { backgroundColor: raisedSurface, borderColor }]} onPress={() => handleOpenProjectFile(file)}>
              <Ionicons name="document-text-outline" size={14} color="#60A5FA" />
              <Text style={{ color: colors.text, fontSize: 11, flex: 1 }} numberOfLines={1}>{file.name}</Text>
              <Ionicons name="chevron-forward" size={12} color={mutedText} />
            </Pressable>
          ))}
          {driveFiles.length === 0 && currentFiles.length === 0 && (
            <Text style={{ color: mutedText, fontSize: 11 }}>Файлов пока нет</Text>
          )}
          </>
        )}
      </View>
    </View>
  );

  const renderKycWidget = () => (
    <View style={[styles.widgetWrapper, { backgroundColor: panelBg, borderColor }]}>
      <View style={styles.widgetHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="shield-checkmark" size={16} color="#10B981" />
          <Text style={[styles.widgetTitle, { color: colors.text }]}>KYC Аудит</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable onPress={() => moveWidget('kyc', -1)} hitSlop={8}>
            <Ionicons name="chevron-up" size={16} color={mutedText} />
          </Pressable>
          <Pressable onPress={() => moveWidget('kyc', 1)} hitSlop={8}>
            <Ionicons name="chevron-down" size={16} color={mutedText} />
          </Pressable>
          <Pressable onPress={() => toggleRoomWidget(currentRoomId, 'kyc')}>
            <Ionicons name="close-circle-outline" size={16} color={mutedText} />
          </Pressable>
        </View>
      </View>
      <View style={{ padding: 10, alignItems: 'center' }}>
        <Text style={{ color: mutedText, fontSize: 12, textAlign: 'center', marginBottom: 12 }}>
          KYC-провайдер не настроен. Платёжные операции заблокированы до подключения сертифицированного сервиса.
        </Text>
        <Pressable
          style={[styles.submitButton, { backgroundColor: raisedSurface, borderWidth: StyleSheet.hairlineWidth, borderColor: '#10B981', alignSelf: 'stretch' }]}
          onPress={() => platformAlert('KYC недоступен', 'Подключите сертифицированного KYC-провайдера через backend. Камера сама по себе не подтверждает личность.')}
        >
          <Text style={[styles.submitButtonText, { color: '#10B981' }]}>Настроить провайдера</Text>
        </Pressable>
      </View>
    </View>
  );

  // Main UI sections
  const renderRoomsListPanel = () => (
    <View style={[styles.roomsPanel, { backgroundColor: panelBg, borderColor }]}>
      <View style={styles.panelHeader}>
        <Pressable
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}
          onPress={() => setShowWorkspaceModal(true)}
        >
          <View style={{ flex: 1 }}>
            <Text style={[styles.panelEyebrow, { color: mutedText }]}>Workspace</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={[styles.panelTitle, { color: colors.text }]} numberOfLines={1}>
                {activeWorkspace?.name || 'Рабочее пространство'}
              </Text>
              <Ionicons name="chevron-down" size={15} color={mutedText} />
            </View>
          </View>
        </Pressable>
        <Pressable style={[styles.iconButton, { backgroundColor: raisedSurface }]} onPress={() => setShowCreateModal(true)}>
          <Ionicons name="add" size={20} color={colors.text} />
        </Pressable>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.roomsList}>
        {visibleRooms.map((room) => {
          const selected = room.id === activeRoomId;
          return (
            <Pressable
              key={room.id}
              style={[
                styles.roomCard,
                { backgroundColor: selected ? raisedSurface : 'transparent', borderColor: selected ? borderColor : 'transparent' },
              ]}
              onPress={() => {
                setActiveRoomId(room.id);
                setNotice(`${room.title} открыт`);
                if (isMobile) setMobileView('workspace');
              }}
            >
              <View style={[styles.roomAvatar, { backgroundColor: `${room.accent}22`, borderColor: room.accent }]}>
                <Ionicons name="people" size={18} color={room.accent} />
              </View>
              <View style={styles.roomCopy}>
                <Text style={[styles.roomTitle, { color: colors.text }]} numberOfLines={1}>{room.title}</Text>
                <Text style={[styles.roomSubtitle, { color: mutedText }]} numberOfLines={1}>{room.subtitle}</Text>
              </View>
              <Pressable hitSlop={8} onPress={() => toggleHideRoom(room.id)}>
                <Ionicons name="eye-off-outline" size={15} color={mutedText} />
              </Pressable>
            </Pressable>
          );
        })}

        {hiddenRooms.length > 0 && (
          <View style={{ marginTop: 12 }}>
            <Pressable
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingVertical: 6 }}
              onPress={() => setShowHiddenList(!showHiddenList)}
            >
              <Text style={{ color: mutedText, fontSize: 12, fontWeight: '700' }}>Скрытые ({hiddenRooms.length})</Text>
              <Ionicons name={showHiddenList ? "chevron-up" : "chevron-down"} size={14} color={mutedText} />
            </Pressable>
            {showHiddenList && hiddenRooms.map((room) => (
              <View key={room.id} style={[styles.roomCard, { opacity: 0.6, borderColor: 'transparent' }]}>
                <View style={[styles.roomAvatar, { backgroundColor: `${room.accent}22`, borderColor: room.accent }]}>
                  <Ionicons name="people" size={18} color={room.accent} />
                </View>
                <View style={styles.roomCopy}>
                  <Text style={[styles.roomTitle, { color: colors.text }]} numberOfLines={1}>{room.title}</Text>
                </View>
                <Pressable hitSlop={8} onPress={() => toggleHideRoom(room.id)}>
                  <Ionicons name="eye-outline" size={16} color={colors.primary} />
                </Pressable>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );

  const renderChatPanel = () => (
    <View style={[styles.mainPanel, { backgroundColor: panelBg, borderColor }]}>
      <View style={[styles.mainHeader, { borderBottomColor: borderColor }]}>
        <View style={styles.roomHeading}>
          {isMobile && (
            <Pressable style={{ marginRight: 8 }} onPress={() => setMobileView('rooms')}>
              <Ionicons name="arrow-back" size={22} color={colors.text} />
            </Pressable>
          )}
          <View style={[styles.roomMark, { backgroundColor: activeRoomData?.accent || '#60A5FA' }]} />
          <View style={styles.roomHeadingText}>
            <Text style={[styles.mainTitle, { color: colors.text }]} numberOfLines={1}>
              {activeRoomData?.title || 'Проект'}
            </Text>
            <Text style={[styles.mainSubtitle, { color: mutedText }]}>
              {activeRoomData?.subtitle} · {activeRoomData?.members.length || 0} участников
            </Text>
          </View>
        </View>

        <View style={styles.headerActions}>
          <Pressable style={[styles.iconButton, { backgroundColor: raisedSurface }]} onPress={() => setShowIntegrationsModal(true)}>
            <Ionicons name="apps-outline" size={18} color={colors.primary} />
          </Pressable>
          <Pressable style={[styles.iconButton, { backgroundColor: raisedSurface }]} onPress={() => { setEditTitle(activeRoomData?.title || ''); setEditSubtitle(activeRoomData?.subtitle || ''); setShowEditModal(true); }}>
            <Ionicons name="pencil" size={16} color={colors.text} />
          </Pressable>
          <Pressable style={[styles.iconButton, { backgroundColor: raisedSurface }]} onPress={handleDeleteProject}>
            <Ionicons name="trash-outline" size={16} color="#EF4444" />
          </Pressable>
        </View>
      </View>

      <ScrollView style={styles.feedScroll} contentContainerStyle={styles.feedContent} showsVerticalScrollIndicator={false}>
          {currentFeed.map(renderFeedCard)}
        {currentFeed.length === 0 && (
          <View style={styles.emptyFeed}>
            <Ionicons name="chatbox-ellipses-outline" size={32} color={mutedText} />
            <Text style={{ color: mutedText, fontSize: 13, marginTop: 8 }}>Нет сообщений в этом пространстве</Text>
          </View>
        )}
      </ScrollView>

      {/* Clean Chat Composer */}
      <View style={[styles.composerArea, { borderTopColor: borderColor }]}>
        <View style={[styles.inputRow, { backgroundColor: raisedSurface, borderColor }]}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Написать сообщение..."
            placeholderTextColor={mutedText}
            multiline
            style={[styles.input, { color: colors.text }]}
          />
          <TouchableOpacity
            style={styles.inputIcon}
            activeOpacity={0.6}
            onPress={() => setNotice('Файл прикреплён')}
          >
            <Ionicons name="attach" size={20} color={mutedText} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.inputIcon}
            activeOpacity={0.6}
            onPress={() => setNotice('Смайлы')}
          >
            <Ionicons name="happy-outline" size={20} color={mutedText} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.sendButton, { backgroundColor: activeRoomData?.accent || colors.primary }]}
            activeOpacity={0.7}
            onPress={handleSend}
          >
            <Ionicons name="arrow-up" size={18} color="#061117" />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );

  const renderWidgetsDashboard = () => (
    <ScrollView style={styles.widgetsScroll} contentContainerStyle={styles.widgetsContent} showsVerticalScrollIndicator={false}>
      <Text style={[styles.sectionTitle, { color: colors.primary, marginBottom: 8 }]}>АКТИВНЫЕ ПАНЕЛИ</Text>
      {enabledWidgets.map((widgetKey) => {
        if (!enabledWidgets.includes(widgetKey)) return null;
        switch (widgetKey) {
          case 'figma': return <React.Fragment key={widgetKey}>{renderFigmaWidget()}</React.Fragment>;
          case 'github': return <React.Fragment key={widgetKey}>{renderGitHubWidget()}</React.Fragment>;
          case 'jira': return <React.Fragment key={widgetKey}>{renderJiraWidget()}</React.Fragment>;
          case 'drive': return <React.Fragment key={widgetKey}>{renderDriveWidget()}</React.Fragment>;
          case 'kyc': return <React.Fragment key={widgetKey}>{renderKycWidget()}</React.Fragment>;
          default: return null;
        }
      })}
      {enabledWidgets.length === 0 && (
        <View style={[styles.emptyWidgetsCard, { borderColor, backgroundColor: panelBg }]}>
          <Ionicons name="color-wand-outline" size={32} color={mutedText} />
          <Text style={{ color: mutedText, fontSize: 12, textAlign: 'center', marginTop: 8 }}>
            Подключите нужные панели (Figma, GitHub, Jira) кнопкой настроек сверху.
          </Text>
        </View>
      )}
    </ScrollView>
  );

  // Fallback if no rooms
  if (!activeRoomData) {
    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: workspaceBackground, justifyContent: 'center', alignItems: 'center' }]}>
        <View style={[styles.createModal, { backgroundColor: panelBg, borderColor, width: '92%', maxWidth: 340, padding: 24, borderRadius: 14 }]}>
          <Ionicons name="folder-open-outline" size={48} color={colors.primary} style={{ alignSelf: 'center', marginBottom: 16 }} />
          <Text style={[styles.modalTitle, { color: colors.text, textAlign: 'center', marginBottom: 8 }]}>Создайте проект</Text>
          <Text style={{ color: mutedText, textAlign: 'center', marginBottom: 20, fontSize: 13 }}>
            Добавьте первое рабочее пространство для настройки Figma, GitHub, Jira и планирования задач.
          </Text>
          <Pressable style={[styles.submitButton, { backgroundColor: colors.primary }]} onPress={() => setShowCreateModal(true)}>
            <Text style={styles.submitButtonText}>Создать проект</Text>
          </Pressable>
        </View>
        {showCreateModal && renderCreateRoomModal()}
      {/* Workspace switcher / creator */}
      <Modal visible={showWorkspaceModal} transparent animationType="fade" onRequestClose={() => setShowWorkspaceModal(false)}>
        <Pressable style={styles.overlay} onPress={() => setShowWorkspaceModal(false)}>
          <Pressable
            style={[styles.createModal, { backgroundColor: panelBg, borderColor }]}
            onPress={(event) => event.stopPropagation()}
          >
            <Text style={[styles.modalTitle, { color: colors.text }]}>Рабочие пространства</Text>

            <ScrollView style={{ maxHeight: 240 }} showsVerticalScrollIndicator={false}>
              {workspaces.map((workspace) => {
                const active = workspace.id === activeWorkspaceId;
                return (
                  <Pressable
                    key={workspace.id}
                    style={[
                      styles.workspaceRow,
                      {
                        borderColor: active ? colors.primary : borderColor,
                        backgroundColor: active ? colors.primary + '14' : 'transparent',
                      },
                    ]}
                    onPress={() => {
                      setActiveWorkspace(workspace.id);
                      setShowWorkspaceModal(false);
                    }}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.workspaceName, { color: colors.text }]} numberOfLines={1}>
                        {workspace.name}
                      </Text>
                      <Text style={{ color: mutedText, fontSize: 11 }}>{workspace.role}</Text>
                    </View>
                    {active && <Ionicons name="checkmark-circle" size={18} color={colors.primary} />}
                  </Pressable>
                );
              })}
              {workspaces.length === 0 && (
                <Text style={{ color: mutedText, fontSize: 12, paddingVertical: 8 }}>
                  Пока нет рабочих пространств — создайте первое.
                </Text>
              )}
            </ScrollView>

            {activeWorkspace && (
              <Pressable
                style={[styles.inviteButton, { borderColor }]}
                onPress={handleCopyWorkspaceInvite}
              >
                <Ionicons name="link-outline" size={17} color={colors.primary} />
                <Text style={[styles.inviteText, { color: colors.primary }]}>Скопировать приглашение</Text>
              </Pressable>
            )}

            {activeWorkspace && (
              <Pressable
                style={[styles.inviteButton, { borderColor }]}
                onPress={() => {
                  setShowWorkspaceModal(false);
                  router.push(`/workspace/${activeWorkspace.id}` as any);
                }}
              >
                <Ionicons name="settings-outline" size={17} color={colors.text} />
                <Text style={[styles.inviteText, { color: colors.text }]}>Участники и настройки</Text>
              </Pressable>
            )}

            <TextInput
              style={[styles.modalInput, { color: colors.text, borderColor }]}
              value={newWorkspaceName}
              onChangeText={setNewWorkspaceName}
              placeholder="Название нового workspace"
              placeholderTextColor={mutedText}
            />
            <View style={styles.modalBtns}>
              <Pressable style={[styles.cancelBtn, { borderColor }]} onPress={() => setShowWorkspaceModal(false)}>
                <Text style={{ color: colors.text }}>Закрыть</Text>
              </Pressable>
              <Pressable
                style={[styles.submitButton, { backgroundColor: colors.primary, opacity: isCreatingWorkspace ? 0.6 : 1 }]}
                onPress={handleCreateWorkspace}
                disabled={isCreatingWorkspace}
              >
                <Text style={styles.submitButtonText}>
                  {isCreatingWorkspace ? 'Создаём…' : 'Создать'}
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

    </SafeAreaView>
    );
  }

  function renderCreateRoomModal() {
    return (
      <Modal visible={showCreateModal} transparent animationType="fade">
        <View style={styles.overlay}>
          <View style={[styles.createModal, { backgroundColor: panelBg, borderColor }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Новый проект</Text>
            <Text style={[styles.inputLabel, { color: mutedText }]}>Название</Text>
            <TextInput
              style={[styles.modalInput, { color: colors.text, borderColor }]}
              value={newTitle}
              onChangeText={setNewTitle}
              placeholder="Например: Разработка ядра"
              placeholderTextColor={mutedText}
            />
            <Text style={[styles.inputLabel, { color: mutedText }]}>Описание</Text>
            <TextInput
              style={[styles.modalInput, { color: colors.text, borderColor }]}
              value={newSubtitle}
              onChangeText={setNewSubtitle}
              placeholder="Например: Задачи backend и инспекция"
              placeholderTextColor={mutedText}
            />
            <Text style={[styles.inputLabel, { color: mutedText }]}>Цвет метки</Text>
            <View style={{ flexDirection: 'row', gap: 10, marginVertical: 10 }}>
              {ACCENT_COLORS.map((c) => (
                <Pressable
                  key={c}
                  style={[styles.colorSelect, { backgroundColor: c, borderWidth: newAccent === c ? 2 : 0, borderColor: colors.text }]}
                  onPress={() => setNewAccent(c)}
                />
              ))}
            </View>
            <View style={styles.modalBtns}>
              <Pressable style={[styles.cancelBtn, { borderColor }]} onPress={() => setShowCreateModal(false)}>
                <Text style={{ color: colors.text }}>Отмена</Text>
              </Pressable>
              <Pressable style={[styles.submitButton, { backgroundColor: colors.primary }]} onPress={handleCreateRoomSubmit}>
                <Text style={styles.submitButtonText}>Создать</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    );
  }

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: workspaceBackground }]}>
      
      {/* Desktop Layout (Rooms Panel -> Chat -> Widgets Side-by-Side) */}
      {isDesktop && (
        <View style={styles.shell}>
          {renderRoomsListPanel()}
          {renderChatPanel()}
          <View style={styles.widgetsSidePanel}>
            {renderWidgetsDashboard()}
          </View>
        </View>
      )}

      {/* Tablet Layout (Rooms Panel -> (Chat or Widgets tab)) */}
      {isTablet && (
        <View style={styles.shell}>
          {renderRoomsListPanel()}
          <View style={{ flex: 1, borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, borderColor, overflow: 'hidden' }}>
            <View style={[styles.tabBar, { backgroundColor: panelBg, borderBottomColor: borderColor }]}>
              <Pressable style={[styles.tabItem, activeTab === 'chat' && styles.tabItemActive]} onPress={() => setActiveTab('chat')}>
                <Text style={[styles.tabText, { color: activeTab === 'chat' ? colors.primary : mutedText }]}>Обсуждение</Text>
              </Pressable>
              <Pressable style={[styles.tabItem, activeTab === 'widgets' && styles.tabItemActive]} onPress={() => setActiveTab('widgets')}>
                <Text style={[styles.tabText, { color: activeTab === 'widgets' ? colors.primary : mutedText }]}>Панель инструментов</Text>
              </Pressable>
            </View>
            {activeTab === 'chat' ? renderChatPanel() : renderWidgetsDashboard()}
          </View>
        </View>
      )}

      {/* Mobile Layout (Rooms OR Active Workspace with tabs) */}
      {isMobile && (
        <View style={styles.shell}>
          {mobileView === 'rooms' ? (
            renderRoomsListPanel()
          ) : (
            <View style={{ flex: 1 }}>
              <View style={[styles.tabBar, { backgroundColor: panelBg, borderBottomColor: borderColor }]}>
                <Pressable style={[styles.tabItem, activeTab === 'chat' && styles.tabItemActive]} onPress={() => setActiveTab('chat')}>
                  <Text style={[styles.tabText, { color: activeTab === 'chat' ? colors.primary : mutedText }]}>Чат</Text>
                </Pressable>
                <Pressable style={[styles.tabItem, activeTab === 'widgets' && styles.tabItemActive]} onPress={() => setActiveTab('widgets')}>
                  <Text style={[styles.tabText, { color: activeTab === 'widgets' ? colors.primary : mutedText }]}>Инструменты</Text>
                </Pressable>
              </View>
              {activeTab === 'chat' ? renderChatPanel() : renderWidgetsDashboard()}
            </View>
          )}
        </View>
      )}

      {/* Modals & Dialogs overlays */}
      {showCreateModal && renderCreateRoomModal()}

      {showEditModal && (
        <Modal visible={showEditModal} transparent animationType="fade">
          <View style={styles.overlay}>
            <View style={[styles.createModal, { backgroundColor: panelBg, borderColor }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Редактировать проект</Text>
              <Text style={[styles.inputLabel, { color: mutedText }]}>Название</Text>
              <TextInput
                style={[styles.modalInput, { color: colors.text, borderColor }]}
                value={editTitle}
                onChangeText={setEditTitle}
              />
              <Text style={[styles.inputLabel, { color: mutedText }]}>Описание</Text>
              <TextInput
                style={[styles.modalInput, { color: colors.text, borderColor }]}
                value={editSubtitle}
                onChangeText={setEditSubtitle}
              />
              <View style={styles.modalBtns}>
                <Pressable style={[styles.cancelBtn, { borderColor }]} onPress={() => setShowEditModal(false)}>
                  <Text style={{ color: colors.text }}>Отмена</Text>
                </Pressable>
                <Pressable style={[styles.submitButton, { backgroundColor: colors.primary }]} onPress={handleEditRoomSubmit}>
                  <Text style={styles.submitButtonText}>Сохранить</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* Customize widgets modal */}
      {showIntegrationsModal && (
        <IntegrationsModal
          chatId={currentRoomId}
          onClose={() => setShowIntegrationsModal(false)}
        />
      )}

      {/* Task & File creation modals */}
      {showAddTaskModal && (
        <Modal visible={showAddTaskModal} transparent animationType="fade">
          <View style={styles.overlay}>
            <View style={[styles.createModal, { backgroundColor: panelBg, borderColor }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Добавить задачу в {taskColumn}</Text>
              <TextInput
                style={[styles.modalInput, { color: colors.text, borderColor }]}
                value={taskText}
                onChangeText={setTaskText}
                placeholder="Имя задачи..."
                placeholderTextColor={mutedText}
                autoFocus
              />
              <View style={styles.modalBtns}>
                <Pressable style={[styles.cancelBtn, { borderColor }]} onPress={() => setShowAddTaskModal(false)}>
                  <Text style={{ color: colors.text }}>Отмена</Text>
                </Pressable>
                <Pressable style={[styles.submitButton, { backgroundColor: colors.primary }]} onPress={handleAddTaskSubmit}>
                  <Text style={styles.submitButtonText}>Добавить</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      )}

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  shell: { flex: 1, flexDirection: 'row', gap: 10, padding: 10 },
  roomsPanel: { width: 260, borderRadius: 12, overflow: 'hidden' },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
  },
  panelEyebrow: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  panelTitle: { fontSize: 18, fontWeight: '700', marginTop: 2 },
  iconButton: {
    width: 32,
    height: 32,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roomsList: { padding: 8, gap: 6 },
  roomCard: {
    minHeight: 64,
    borderRadius: 14,
    padding: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  roomAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roomCopy: { flex: 1, minWidth: 0 },
  roomTitle: { fontSize: 13, fontWeight: '700' },
  roomSubtitle: { fontSize: 11, marginTop: 2 },
  mainPanel: { flex: 1, minWidth: 0, borderRadius: 12, overflow: 'hidden' },
  mainHeader: {
    minHeight: 64,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  roomHeading: { flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0, gap: 8 },
  roomMark: { width: 28, height: 28, borderRadius: 6 },
  roomHeadingText: { flex: 1, minWidth: 0 },
  mainTitle: { fontSize: 16, fontWeight: '700' },
  mainSubtitle: { fontSize: 11, marginTop: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  feedScroll: { flex: 1 },
  feedContent: { padding: 12, gap: 10 },
  feedRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  feedBubble: { flex: 1, minWidth: 0, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 10 },
  feedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  feedAuthor: { flexDirection: 'row', alignItems: 'baseline', flex: 1, minWidth: 0, gap: 4 },
  feedAuthorText: { fontSize: 12, fontWeight: '700' },
  feedRoleText: { fontSize: 10 },
  feedTime: { fontSize: 10 },
  feedText: { fontSize: 13, lineHeight: 18 },
  emptyFeed: { flex: 1, justifyContent: 'center', alignItems: 'center', marginTop: 40 },
  composerArea: { borderTopWidth: 1, padding: 10 },
  inputRow: {
    minHeight: 40,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingLeft: 10,
    paddingRight: 4,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
  },
  input: { flex: 1, minHeight: 36, maxHeight: 80, fontSize: 13, paddingVertical: 8 },
  inputIcon: { width: 30, height: 36, alignItems: 'center', justifyContent: 'center' },
  sendButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  
  // Custom Widgets layout
  widgetsSidePanel: { width: 340, borderRadius: 12, overflow: 'hidden' },
  widgetsScroll: { flex: 1 },
  widgetsContent: { padding: 10, gap: 10 },
  widgetWrapper: {
    borderRadius: 14,
    padding: 10,
    gap: 8,
  },
  widgetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  widgetTitle: { fontSize: 12, fontWeight: '700' },
  sectionTitle: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  emptyWidgetsCard: {
    borderRadius: 14,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Figma Custom design canvas
  figmaCanvas: {
    height: 140,
    borderRadius: 6,
    position: 'relative',
    overflow: 'hidden',
  },
  figmaLayer: {
    position: 'absolute',
    borderWidth: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderRadius: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  figmaLayerText: { fontSize: 9, color: '#FFF', fontWeight: '700' },
  layerTooltip: {
    position: 'absolute',
    bottom: 6,
    left: 10,
    backgroundColor: '#000',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  figmaCommentRow: {
    flexDirection: 'row',
    padding: 6,
    borderRadius: 6,
  },
  figmaCommentInput: {
    flex: 1,
    height: 28,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 4,
    paddingHorizontal: 8,
    fontSize: 10,
  },
  figmaCommentSendBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },

  // GitHub widget
  gitFeedItem: {
    borderLeftWidth: 3,
    padding: 6,
    borderRadius: 4,
  },
  gitActionBtn: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    height: 30,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 4,
  },

  // Jira mini kanban
  colContainer: {
    flex: 1,
    borderRadius: 6,
    padding: 6,
    gap: 4,
  },
  miniTaskCard: {
    padding: 4,
    borderRadius: 4,
    borderLeftWidth: 2,
  },

  // Drive list file
  fileRowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    borderRadius: 8,
  },

  // Mobile / Tablet TabBar
  tabBar: {
    flexDirection: 'row',
    height: 40,
    borderBottomWidth: 1,
  },
  tabItem: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabItemActive: {
    borderBottomColor: '#22D3EE',
  },
  tabText: { fontSize: 12, fontWeight: '700' },

  // Overlay forms
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  createModal: {
    width: '92%',
    maxWidth: 360,
    borderRadius: 14,
    padding: 16,
    gap: 12,
  },
  modalTitle: { fontSize: 15, fontWeight: '700' },
  inputLabel: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  modalInput: {
    height: 38,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 13,
  },
  colorSelect: { width: 24, height: 24, borderRadius: 12 },
  modalBtns: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 8 },
  workspaceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 8,
  },
  workspaceName: {
    fontSize: 13,
    fontWeight: '600',
  },
  inviteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingVertical: 9,
    marginBottom: 10,
  },
  inviteText: {
    fontSize: 12,
    fontWeight: '600',
  },
  cancelBtn: {
    height: 36,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitButton: {
    height: 36,
    borderRadius: 10,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitButtonText: { color: '#000', fontSize: 13, fontWeight: '700' },
  addBtn: {
    height: 30,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderStyle: 'dashed',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  customOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
