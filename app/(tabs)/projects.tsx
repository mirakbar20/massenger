import React, { useMemo, useState, useRef } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  Modal,
  FlatList,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Avatar, SafeScreen } from '@/components/ui';
import { Layout } from '@/constants/Layout';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useWorkspaceStore, Room, FeedItem, KanbanCard, FileItem } from '@/store/useWorkspaceStore';
import { useSupabaseProjects } from '@/hooks/useSupabaseProjects';
import { CameraView, useCameraPermissions } from 'expo-camera';
import BottomSheet from '@gorhom/bottom-sheet';
import { IntegrationsModal } from '@/components/ui';
import * as ImagePicker from 'expo-image-picker';
import { platformAlert } from '@/lib/platformAlert';

type IoniconName = keyof typeof Ionicons.glyphMap;

const ACCENT_COLORS = ['#22D3EE', '#34D399', '#60A5FA', '#F97316', '#A78BFA', '#F43F5E'];
const ALL_WIDGET_TYPES = [
  { key: 'figma', label: 'Дизайн Figma', icon: 'logo-figma' as IoniconName, color: '#F24E1E' },
  { key: 'github', label: 'Активность GitHub', icon: 'logo-github' as IoniconName, color: '#A78BFA' },
  { key: 'jira', label: 'Доска задач Jira', icon: 'checkbox-outline' as IoniconName, color: '#2563EB' },
  { key: 'drive', label: 'Файлы Google Drive', icon: 'cloud-outline' as IoniconName, color: '#34D399' },
  { key: 'calendar', label: 'Календарь встреч', icon: 'calendar-outline' as IoniconName, color: '#FBBF24' },
  { key: 'kyc', label: 'KYC Аудит', icon: 'shield-checkmark' as IoniconName, color: '#10B981' },
];

// Участники загружаются из Supabase project_members
const externalFeeds: any[] = [];

export default function ProjectsScreen() {
  const { colors, isDark } = useAppTheme();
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
    renameRoom,
    toggleHideRoom,
    toggleRoomWidget,
    addFile,
    addFeedItem,
    deleteFeedItem,
    widgets,
    reorderWidget,
  } = useWorkspaceStore();

  // Supabase-backed actions (replace local createRoom, deleteRoom, addTask etc.)
  const {
    createProject,
    deleteProject,
    createTask,
    moveTask,
    removeTask,
  } = useSupabaseProjects();

  // Navigation states
  const [mobileView, setMobileView] = useState<'rooms' | 'workspace'>('rooms');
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

  const [showAddFileModal, setShowAddFileModal] = useState(false);
  const [fileName, setFileName] = useState('');

  // KYC Camera State
  const [showKycCamera, setShowKycCamera] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [kycStatus, setKycStatus] = useState<'pending' | 'scanning' | 'verified'>('pending');
  const cameraRef = useRef<CameraView>(null);

  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState('Рабочее пространство готово');
  const [showHiddenList, setShowHiddenList] = useState(false);

  // Figma Custom Widget States
  const [figmaComments, setFigmaComments] = useState<{ id: string; author: string; text: string }[]>([
    { id: '1', author: 'Figma Bot', text: 'Цветовая палитра адаптирована под темный режим' },
  ]);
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

  const [driveFiles, setDriveFiles] = useState<{ id: string; name: string }[]>([]);
  const [driveLoading, setDriveLoading] = useState(false);

  // Calendar State
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  const [selectedDate, setSelectedDate] = useState(() => new Date());

  React.useEffect(() => {
    if (enabledWidgets.includes('drive')) {
      const fetchDriveFiles = async () => {
        setDriveLoading(true);
        const apiKey = process.env.EXPO_PUBLIC_GOOGLE_API_KEY;
        try {
          const res = await fetch(`https://www.googleapis.com/drive/v3/files?key=${apiKey}&pageSize=5`);
          const data = await res.json();
          if (data && data.files) {
            setDriveFiles(data.files);
          }
        } catch (e) {
          console.warn('Google Drive API error, falling back locally:', e);
        } finally {
          setDriveLoading(false);
        }
      };
      fetchDriveFiles();
    }
  }, [enabledWidgets, currentRoomId]);

  const panelBg = isDark ? '#10141B' : '#FFFFFF';
  const raisedSurface = isDark ? '#171C24' : '#F7FAFC';
  const subtleSurface = isDark ? '#202732' : '#E8EEF5';
  const borderColor = isDark ? '#28313F' : '#D8E1EA';
  const mutedText = isDark ? '#9AA8B8' : '#5C6B7A';
  const onlineCount = 0; // участники загружаются из Supabase
  const workspaceBackground = isDark ? '#090B10' : '#EEF3F8';

  const handleSend = () => {
    const text = draft.trim();
    if (!text || !currentRoomId) return;

    addFeedItem(currentRoomId, {
      author: 'Алексей',
      role: 'Founder',
      avatar: 'https://i.pravatar.cc/100?img=12',
      kind: 'text',
      body: text,
    });
    setDraft('');
  };

  const handleCreateRoomSubmit = () => {
    if (!newTitle.trim()) return;
    createProject(newTitle.trim(), newSubtitle.trim() || 'Custom workspace', newAccent);
    setNewTitle('');
    setNewSubtitle('');
    setShowCreateModal(false);
    setNotice('Рабочая зона создана');
    if (isMobile) setMobileView('workspace');
  };

  const handleEditRoomSubmit = () => {
    if (!editTitle.trim() || !currentRoomId) return;
    renameRoom(currentRoomId, editTitle.trim(), editSubtitle.trim());
    setShowEditModal(false);
  };

  const handleAddTaskSubmit = () => {
    if (!taskText.trim() || !currentRoomId) return;
    createTask(currentRoomId, taskText.trim(), taskColor, taskColumn);
    setTaskText('');
    setShowAddTaskModal(false);
  };

  const handleAddFileSubmit = () => {
    if (!fileName.trim() || !currentRoomId) return;
    addFile(currentRoomId, fileName.trim());
    setFileName('');
    setShowAddFileModal(false);
  };

  const handleAddFigmaComment = () => {
    if (!newFigmaComment.trim()) return;
    setFigmaComments((prev) => [
      ...prev,
      { id: Date.now().toString(), author: 'Алексей', text: newFigmaComment.trim() },
    ]);
    setNewFigmaComment('');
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
            <Pressable onPress={() => currentRoomId && deleteFeedItem(currentRoomId, item.id)}>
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
          <Pressable onPress={() => reorderWidget('figma', -1)} hitSlop={8}>
            <Ionicons name="chevron-up" size={16} color={mutedText} />
          </Pressable>
          <Pressable onPress={() => reorderWidget('figma', 1)} hitSlop={8}>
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

  const renderGitHubWidget = () => (
    <View style={[styles.widgetWrapper, { backgroundColor: panelBg, borderColor }]}>
      <View style={styles.widgetHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="logo-github" size={16} color="#A78BFA" />
          <Text style={[styles.widgetTitle, { color: colors.text }]}>Активность GitHub</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable onPress={() => reorderWidget('github', -1)} hitSlop={8}>
            <Ionicons name="chevron-up" size={16} color={mutedText} />
          </Pressable>
          <Pressable onPress={() => reorderWidget('github', 1)} hitSlop={8}>
            <Ionicons name="chevron-down" size={16} color={mutedText} />
          </Pressable>
          <Pressable onPress={() => toggleRoomWidget(currentRoomId, 'github')}>
            <Ionicons name="close-circle-outline" size={16} color={mutedText} />
          </Pressable>
        </View>
      </View>
      <View style={{ gap: 8 }}>
        {externalFeeds.map((feed) => (
          <View key={feed.id} style={[styles.gitFeedItem, { borderLeftColor: feed.type === 'pr' ? '#A78BFA' : '#34D399', backgroundColor: raisedSurface }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ color: colors.text, fontSize: 11, fontWeight: '700' }}>{feed.author}</Text>
              <Text style={{ color: mutedText, fontSize: 9 }}>{feed.time}</Text>
            </View>
            <Text style={{ color: colors.text, fontSize: 11, marginTop: 2 }}>{feed.body}</Text>
          </View>
        ))}
        <Pressable
          style={[styles.gitActionBtn, { borderColor: colors.primary }]}
          onPress={() => platformAlert('GitHub', 'Webhook deploy отправлен.')}
        >
          <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '700' }}>Синхронизировать Webhooks</Text>
        </Pressable>
      </View>
    </View>
  );

  const renderJiraWidget = () => (
    <View style={[styles.widgetWrapper, { backgroundColor: panelBg, borderColor }]}>
      <View style={styles.widgetHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="checkbox-outline" size={16} color="#2563EB" />
          <Text style={[styles.widgetTitle, { color: colors.text }]}>Задачи Jira</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable onPress={() => reorderWidget('jira', -1)} hitSlop={8}>
            <Ionicons name="chevron-up" size={16} color={mutedText} />
          </Pressable>
          <Pressable onPress={() => reorderWidget('jira', 1)} hitSlop={8}>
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
                <Text style={{ color: mutedText, fontSize: 9, fontWeight: '800' }} numberOfLines={1}>{colName}</Text>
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
          <Pressable onPress={() => reorderWidget('drive', -1)} hitSlop={8}>
            <Ionicons name="chevron-up" size={16} color={mutedText} />
          </Pressable>
          <Pressable onPress={() => reorderWidget('drive', 1)} hitSlop={8}>
            <Ionicons name="chevron-down" size={16} color={mutedText} />
          </Pressable>
          <Pressable onPress={() => toggleRoomWidget(currentRoomId, 'drive')}>
            <Ionicons name="close-circle-outline" size={16} color={mutedText} />
          </Pressable>
        </View>
      </View>

      <Pressable style={[styles.addBtn, { borderColor }]} onPress={() => setShowAddFileModal(true)}>
        <Ionicons name="add" size={14} color={colors.primary} />
        <Text style={{ color: colors.primary, fontSize: 11, fontWeight: '700' }}>Добавить файл</Text>
      </Pressable>

      <View style={{ gap: 6 }}>
        {driveLoading ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : driveFiles.length > 0 ? (
          driveFiles.map((file) => (
            <View key={file.id} style={[styles.fileRowItem, { backgroundColor: raisedSurface, borderColor }]}>
              <Ionicons name="document-text-outline" size={14} color="#60A5FA" />
              <Text style={{ color: colors.text, fontSize: 11, flex: 1 }} numberOfLines={1}>{file.name}</Text>
              <Ionicons name="chevron-forward" size={12} color={mutedText} />
            </View>
          ))
        ) : (
          currentFiles.map((file) => (
            <View key={file.id} style={[styles.fileRowItem, { backgroundColor: raisedSurface, borderColor }]}>
              <Ionicons name="document-text-outline" size={14} color="#60A5FA" />
              <Text style={{ color: colors.text, fontSize: 11, flex: 1 }} numberOfLines={1}>{file.name}</Text>
              <Ionicons name="chevron-forward" size={12} color={mutedText} />
            </View>
          ))
        )}
      </View>
    </View>
  );

  const renderCalendarWidget = () => {
    const year = calendarDate.getFullYear();
    const month = calendarDate.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const startDay = new Date(year, month, 1).getDay(); // 0 (Sun) to 6 (Sat)
    const today = new Date();
    const isCurrentMonth = today.getFullYear() === year && today.getMonth() === month;
    const currentDay = today.getDate();
    const isSelectedMonth = selectedDate.getFullYear() === year && selectedDate.getMonth() === month;
    const selectedDayNum = selectedDate.getDate();

    const monthNames = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

    const changeMonth = (diff: number) => {
      setCalendarDate(new Date(year, month + diff, 1));
    };

    const days = ['В', 'П', 'В', 'С', 'Ч', 'П', 'С'];
    const grid = [];
    
    // Header days
    days.forEach(d => grid.push({ label: d, isHeader: true, isEmpty: false, isCurrent: false, isSelected: false }));

    // Empty cells
    for (let i = 0; i < startDay; i++) {
      grid.push({ label: '', isHeader: false, isEmpty: true, isCurrent: false, isSelected: false });
    }

    // Days
    for (let i = 1; i <= daysInMonth; i++) {
      grid.push({ 
        label: i.toString(), 
        isHeader: false, 
        isEmpty: false, 
        isCurrent: isCurrentMonth && i === currentDay,
        isSelected: isSelectedMonth && i === selectedDayNum
      });
    }

    return (
      <View style={[styles.widgetWrapper, { backgroundColor: panelBg, borderColor }]}>
        <View style={styles.widgetHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="calendar-outline" size={16} color="#FBBF24" />
            <Text style={[styles.widgetTitle, { color: colors.text }]}>{monthNames[month]} {year}</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Pressable onPress={() => changeMonth(-1)} hitSlop={8}>
              <Ionicons name="chevron-back" size={16} color={mutedText} />
            </Pressable>
            <Pressable onPress={() => changeMonth(1)} hitSlop={8}>
              <Ionicons name="chevron-forward" size={16} color={mutedText} />
            </Pressable>
            <Pressable onPress={() => toggleRoomWidget(currentRoomId, 'calendar')}>
              <Ionicons name="close-circle-outline" size={16} color={mutedText} />
            </Pressable>
          </View>
        </View>
        <View style={styles.calendarGrid}>
          {grid.map((cell, index) => (
            <Pressable
              key={index}
              style={[
                styles.calendarCell,
                cell.isCurrent && !cell.isSelected && { borderWidth: 1, borderColor: '#FBBF24', borderRadius: 4 },
                cell.isSelected && { backgroundColor: '#FBBF24', borderRadius: 4 },
              ]}
              onPress={() => {
                if (!cell.isHeader && !cell.isEmpty) {
                  setSelectedDate(new Date(year, month, parseInt(cell.label)));
                  platformAlert('Календарь', `Событие на ${cell.label} ${monthNames[month].toLowerCase()}`);
                }
              }}
            >
              <Text style={{ 
                fontSize: 10, 
                color: cell.isCurrent ? '#000' : cell.isHeader ? mutedText : colors.text, 
                fontWeight: cell.isCurrent || cell.isHeader ? '800' : '500' 
              }}>
                {cell.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
    );
  };

  const renderKycWidget = () => (
    <View style={[styles.widgetWrapper, { backgroundColor: panelBg, borderColor }]}>
      <View style={styles.widgetHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="shield-checkmark" size={16} color="#10B981" />
          <Text style={[styles.widgetTitle, { color: colors.text }]}>KYC Аудит</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable onPress={() => reorderWidget('kyc', -1)} hitSlop={8}>
            <Ionicons name="chevron-up" size={16} color={mutedText} />
          </Pressable>
          <Pressable onPress={() => reorderWidget('kyc', 1)} hitSlop={8}>
            <Ionicons name="chevron-down" size={16} color={mutedText} />
          </Pressable>
          <Pressable onPress={() => toggleRoomWidget(currentRoomId, 'kyc')}>
            <Ionicons name="close-circle-outline" size={16} color={mutedText} />
          </Pressable>
        </View>
      </View>
      <View style={{ padding: 10, alignItems: 'center' }}>
        <Text style={{ color: mutedText, fontSize: 12, textAlign: 'center', marginBottom: 12 }}>
          {kycStatus === 'verified' 
            ? '✅ Личность подтверждена. Операции разрешены.' 
            : 'Пройдите биометрическую проверку (KYC) для разблокировки платежей.'}
        </Text>
        {kycStatus !== 'verified' && (
          <Pressable 
            style={[styles.submitButton, { backgroundColor: '#10B981', alignSelf: 'stretch' }]}
            onPress={async () => {
              if (!cameraPermission?.granted) {
                const { status } = await requestCameraPermission();
                if (status === 'granted') setShowKycCamera(true);
              } else {
                setShowKycCamera(true);
              }
            }}
          >
            <Text style={styles.submitButtonText}>Пройти верификацию</Text>
          </Pressable>
        )}
      </View>
    </View>
  );

  // Main UI sections
  const renderRoomsListPanel = () => (
    <View style={[styles.roomsPanel, { backgroundColor: panelBg, borderColor }]}>
      <View style={styles.panelHeader}>
        <View>
          <Text style={[styles.panelEyebrow, { color: mutedText }]}>Projects</Text>
          <Text style={[styles.panelTitle, { color: colors.text }]}>Workspace</Text>
        </View>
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
              {activeRoomData?.subtitle} · {onlineCount} на связи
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
          <Pressable style={[styles.iconButton, { backgroundColor: raisedSurface }]} onPress={() => activeRoomData && deleteProject(activeRoomData.id)}>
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
      {widgets.map((widgetKey) => {
        if (!enabledWidgets.includes(widgetKey)) return null;
        switch (widgetKey) {
          case 'figma': return <React.Fragment key={widgetKey}>{renderFigmaWidget()}</React.Fragment>;
          case 'github': return <React.Fragment key={widgetKey}>{renderGitHubWidget()}</React.Fragment>;
          case 'jira': return <React.Fragment key={widgetKey}>{renderJiraWidget()}</React.Fragment>;
          case 'drive': return <React.Fragment key={widgetKey}>{renderDriveWidget()}</React.Fragment>;
          case 'calendar': return <React.Fragment key={widgetKey}>{renderCalendarWidget()}</React.Fragment>;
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
      <SafeScreen edges={['top']} style={[styles.safeArea, { backgroundColor: workspaceBackground, justifyContent: 'center', alignItems: 'center' }]}>
        <View style={[styles.createModal, { backgroundColor: panelBg, borderColor, width: 340, padding: 24, borderRadius: 12 }]}>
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
      </SafeScreen>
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
    <SafeScreen edges={['top']} style={[styles.safeArea, { backgroundColor: workspaceBackground }]}>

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
          <View style={{ flex: 1, borderWidth: 1, borderRadius: 8, borderColor, overflow: 'hidden' }}>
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

      {showAddFileModal && (
        <Modal visible={showAddFileModal} transparent animationType="fade">
          <View style={styles.overlay}>
            <View style={[styles.createModal, { backgroundColor: panelBg, borderColor }]}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Загрузить документ</Text>
              <TextInput
                style={[styles.modalInput, { color: colors.text, borderColor }]}
                value={fileName}
                onChangeText={setFileName}
                placeholder="Имя файла (например: spec.pdf)"
                placeholderTextColor={mutedText}
                autoFocus
              />
              <View style={styles.modalBtns}>
                <Pressable style={[styles.cancelBtn, { borderColor }]} onPress={() => setShowAddFileModal(false)}>
                  <Text style={{ color: colors.text }}>Отмена</Text>
                </Pressable>
                <Pressable style={[styles.submitButton, { backgroundColor: colors.primary }]} onPress={handleAddFileSubmit}>
                  <Text style={styles.submitButtonText}>Создать</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      )}

      {/* KYC Camera Modal */}
      {showKycCamera && (
        <Modal visible={showKycCamera} transparent animationType="slide">
          <View style={[styles.overlay, { backgroundColor: '#000' }]}>
            <SafeScreen edges={['top']} style={{ flex: 1, width: '100%' }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: 16, alignItems: 'center', zIndex: 10 }}>
                <Text style={{ color: '#FFF', fontSize: 18, fontWeight: '700' }}>Сканирование лица</Text>
                <Pressable onPress={() => setShowKycCamera(false)}>
                  <Ionicons name="close" size={28} color="#FFF" />
                </Pressable>
              </View>

              <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', position: 'relative' }}>
                {cameraPermission?.granted ? (
                  <CameraView 
                    ref={cameraRef}
                    style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
                    facing="front"
                  />
                ) : (
                  <Text style={{ color: '#FFF' }}>Нет доступа к камере</Text>
                )}
                
                {/* Face frame overlay */}
                <View style={{
                  width: 280, height: 280, borderRadius: 140, 
                  borderWidth: 4, borderColor: kycStatus === 'scanning' ? '#10B981' : '#FFF',
                  justifyContent: 'center', alignItems: 'center',
                  backgroundColor: 'transparent',
                }}>
                  {kycStatus === 'scanning' && <ActivityIndicator size="large" color="#10B981" />}
                </View>
                <Text style={{ color: '#FFF', marginTop: 30, fontSize: 16, textAlign: 'center', paddingHorizontal: 20 }}>
                  {kycStatus === 'scanning' ? 'Идет проверка биометрии...' : 'Поместите лицо в овал и нажмите сканировать'}
                </Text>
              </View>

              <View style={{ padding: 30, paddingBottom: 50 }}>
                <Pressable 
                  style={[styles.submitButton, { backgroundColor: '#10B981', height: 56, borderRadius: 28 }]}
                  onPress={() => {
                    setKycStatus('scanning');
                    setTimeout(() => {
                      setKycStatus('verified');
                      setShowKycCamera(false);
                      setNotice('Личность подтверждена!');
                    }, 2500);
                  }}
                >
                  <Text style={[styles.submitButtonText, { fontSize: 16 }]}>Начать сканирование</Text>
                </Pressable>
              </View>
            </SafeScreen>
          </View>
        </Modal>
      )}
    </SafeScreen>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  shell: { flex: 1, flexDirection: 'row', gap: 10, padding: 10 },
  roomsPanel: { width: 260, borderWidth: 1, borderRadius: 8, overflow: 'hidden' },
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
    borderWidth: 1,
    borderRadius: 8,
    padding: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  roomAvatar: {
    width: 38,
    height: 38,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roomCopy: { flex: 1, minWidth: 0 },
  roomTitle: { fontSize: 13, fontWeight: '700' },
  roomSubtitle: { fontSize: 11, marginTop: 2 },
  mainPanel: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: 8, overflow: 'hidden' },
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
  mainTitle: { fontSize: 16, fontWeight: '800' },
  mainSubtitle: { fontSize: 11, marginTop: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  feedScroll: { flex: 1 },
  feedContent: { padding: 12, gap: 10 },
  feedRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  feedBubble: { flex: 1, minWidth: 0, borderWidth: 1, borderRadius: 8, padding: 10 },
  feedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  feedAuthor: { flexDirection: 'row', alignItems: 'baseline', flex: 1, minWidth: 0, gap: 4 },
  feedAuthorText: { fontSize: 12, fontWeight: '800' },
  feedRoleText: { fontSize: 10 },
  feedTime: { fontSize: 10 },
  feedText: { fontSize: 13, lineHeight: 18 },
  emptyFeed: { flex: 1, justifyContent: 'center', alignItems: 'center', marginTop: 40 },
  composerArea: { borderTopWidth: 1, padding: 10 },
  inputRow: {
    minHeight: 40,
    borderWidth: 1,
    borderRadius: 8,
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
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  
  // Custom Widgets layout
  widgetsSidePanel: { width: 340, borderWidth: 1, borderRadius: 8, overflow: 'hidden' },
  widgetsScroll: { flex: 1 },
  widgetsContent: { padding: 10, gap: 10 },
  widgetWrapper: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    gap: 8,
  },
  widgetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  widgetTitle: { fontSize: 12, fontWeight: '800' },
  sectionTitle: { fontSize: 11, fontWeight: '800', textTransform: 'uppercase' },
  emptyWidgetsCard: {
    borderRadius: 8,
    borderWidth: 1,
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
    borderWidth: 1,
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
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 8,
    fontSize: 10,
  },
  figmaCommentSendBtn: {
    width: 28,
    height: 28,
    borderRadius: 4,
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
    borderWidth: 1,
    borderRadius: 6,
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
    borderRadius: 6,
    borderWidth: 1,
  },

  // Calendar mini
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 2 },
  calendarCell: {
    width: `${100 / 7}%`,
    aspectRatio: 1.1,
    alignItems: 'center',
    justifyContent: 'center',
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
    width: 320,
    borderRadius: 12,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  modalTitle: { fontSize: 15, fontWeight: '800' },
  inputLabel: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  modalInput: {
    height: 38,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    fontSize: 13,
  },
  colorSelect: { width: 24, height: 24, borderRadius: 12 },
  modalBtns: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 8 },
  cancelBtn: {
    height: 36,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitButton: {
    height: 36,
    borderRadius: 8,
    paddingHorizontal: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  submitButtonText: { color: '#000', fontSize: 13, fontWeight: '800' },
  addBtn: {
    height: 30,
    borderRadius: 6,
    borderWidth: 1,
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
