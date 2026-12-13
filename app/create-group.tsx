import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, TextInput, Pressable, ScrollView, Platform, ActivityIndicator, Switch } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';
import { AppButton, Avatar, SearchBar } from '@/components/ui';
import * as ImagePicker from 'expo-image-picker';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { useChatStore } from '@/store/useChatStore';
import { useOrgStore } from '@/store/useOrgStore';
import { platformAlert } from '@/lib/platformAlert';
import { uploadChatMedia } from '@/lib/chatMedia';
import { registerChatMedia } from '@/lib/chatMediaUrl';
import { canShowOnline, fetchPresence } from '@/lib/presence';

interface Contact {
  id: string;
  username: string;
  name: string;
  avatar?: string;
  isOnline: boolean;
}

export default function CreateGroupScreen() {
  const { colors } = useAppTheme();
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const fetchChats = useChatStore((state) => state.fetchChats);
  const activeWorkspaceId = useOrgStore((state) => state.activeWorkspaceId);

  const [groupName, setGroupName] = useState('');
  const [groupUsername, setGroupUsername] = useState('');
  const [groupAvatar, setGroupAvatar] = useState<string | null>(null);
  const [isSecret, setIsSecret] = useState(false);
  const [selectedContacts, setSelectedContacts] = useState<Set<string>>(new Set());
  
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [filteredContacts, setFilteredContacts] = useState<Contact[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Fetch all users (contacts) from Supabase
  useEffect(() => {
    async function fetchContacts() {
      if (!user) return;
      
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, username, full_name, avatar_url')
          .neq('id', user.id)
          .order('username');

        if (error) throw error;

        if (data) {
          const presence = await fetchPresence(data.map((p: any) => p.id));
          const mapped: Contact[] = data.map((p: any) => ({
            id: p.id,
            username: p.username || '',
            name: p.full_name || p.username || 'Unknown',
            avatar: p.avatar_url,
            isOnline: canShowOnline(p, presence),
          }));
          setContacts(mapped);
          setFilteredContacts(mapped);
        }
      } catch (error) {
        console.error('Failed to fetch contacts:', error);
      } finally {
        setLoading(false);
      }
    }
    fetchContacts();
  }, [user]);

  // Filter contacts by search query
  useEffect(() => {
    if (!searchQuery.trim()) {
      setFilteredContacts(contacts);
      return;
    }
    const q = searchQuery.toLowerCase().replace(/^@/, '');
    setFilteredContacts(
      contacts.filter(c => 
        c.name.toLowerCase().includes(q) || 
        c.username.toLowerCase().includes(q)
      )
    );
  }, [searchQuery, contacts]);

  // Check group username availability
  const checkGroupUsername = useCallback((value: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    
    if (!value || value.length < 3) {
      setUsernameStatus('idle');
      return;
    }
    if (!/^[a-zA-Z0-9_]{3,30}$/.test(value)) {
      setUsernameStatus('invalid');
      return;
    }

    setUsernameStatus('checking');
    debounceRef.current = setTimeout(async () => {
      try {
        // Check both profiles and chats
        const { data: profileMatch } = await supabase
          .from('profiles')
          .select('id')
          .eq('username', value.toLowerCase())
          .maybeSingle();

        const { data: chatMatch } = await supabase
          .from('chats')
          .select('id')
          .eq('username', value.toLowerCase())
          .maybeSingle();

        setUsernameStatus(profileMatch || chatMatch ? 'taken' : 'available');
      } catch {
        setUsernameStatus('idle');
      }
    }, 500);
  }, []);

  const handleGroupUsernameChange = (value: string) => {
    const clean = value.replace(/^@/, '').toLowerCase().replace(/[^a-z0-9_]/g, '');
    setGroupUsername(clean);
    checkGroupUsername(clean);
  };

  const handlePickImage = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      platformAlert('Галерея недоступна', 'Разрешите доступ к фотографиям в настройках устройства.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.5,
    });

    if (!result.canceled) {
      setGroupAvatar(result.assets[0].uri);
    }
  };

  const toggleContact = (id: string) => {
    const next = new Set(selectedContacts);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelectedContacts(next);
  };

  const handleCreate = async () => {
    if (!groupName.trim() || selectedContacts.size === 0 || !user) return;
    
    setCreating(true);
    try {
      // Create the group chat with a client-generated id
      // (avoiding .select() — RLS blocks the SELECT until the creator is a participant)
      const groupId = randomUUID();

      // Create the chat and all participant rows atomically on the server.
      // The avatar is uploaded afterwards because chat media is bound to a
      // real chat id and the storage trigger verifies membership.
      const { error: groupError } = await supabase.rpc('create_group_chat', {
        p_chat_id: groupId,
        p_name: groupName.trim(),
        p_username: groupUsername && usernameStatus === 'available' ? groupUsername.toLowerCase() : null,
        p_avatar_url: null,
        p_member_ids: Array.from(selectedContacts),
      });
      if (groupError) throw groupError;

      if (activeWorkspaceId) {
        const { error: workspaceError } = await supabase.rpc('set_chat_workspace', {
          p_chat_id: groupId,
          p_workspace_id: activeWorkspaceId,
        });
        if (workspaceError) {
          console.warn('Group workspace binding failed:', workspaceError.message);
        }
      }

      if (groupAvatar) {
        const avatarUpload = await uploadChatMedia(
          groupAvatar,
          `group_${groupId}.jpg`,
          'image/jpeg',
          groupId,
        );
        if (avatarUpload.success && avatarUpload.url) {
          const registered = await registerChatMedia(avatarUpload.url, groupId);
          if (registered) {
            const { error: avatarError } = await supabase
              .from('chats')
              .update({ avatar_url: avatarUpload.url })
              .eq('id', groupId);
            if (avatarError) {
              console.warn('Group avatar update failed:', avatarError.message);
            }
          }
        } else {
          console.warn('Group avatar upload failed:', avatarUpload.error);
        }
      }

      if (isSecret) {
        const { error: encryptionError } = await supabase.rpc('set_chat_encrypted', {
          p_chat_id: groupId,
          p_encrypted: true,
        });
        if (encryptionError) throw encryptionError;
      }

      await fetchChats();
      router.replace(`/chat/${groupId}`);
    } catch (error) {
      console.error('Error creating group:', error);
      platformAlert('Ошибка', 'Произошла ошибка при создании группы');
    } finally {
      setCreating(false);
    }
  };

  const getUsernameHintColor = () => {
    switch (usernameStatus) {
      case 'available': return '#22C55E';
      case 'taken': case 'invalid': return '#EF4444';
      default: return colors.textSecondary;
    }
  };

  const getUsernameHintText = () => {
    switch (usernameStatus) {
      case 'checking': return 'Проверяем...';
      case 'available': return '✓ Свободен';
      case 'taken': return '✗ Занят';
      case 'invalid': return 'a-z, 0-9, _, 3-30 символов';
      default: return '';
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top']}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border, backgroundColor: colors.surface }]}>
        <Pressable onPress={() => router.back()} style={styles.backButton} hitSlop={12}>
          <Ionicons name="chevron-back" size={28} color={colors.primary} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Новая группа</Text>
        <Pressable 
          onPress={handleCreate} 
          disabled={!groupName.trim() || selectedContacts.size === 0 || creating}
        >
          {creating ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Text style={[
              styles.createButtonText, 
              { color: (!groupName.trim() || selectedContacts.size === 0) ? colors.textTertiary : colors.primary }
            ]}>
              Создать
            </Text>
          )}
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Info Section */}
        <View style={styles.infoSection}>
          <Pressable style={styles.avatarPicker} onPress={handlePickImage}>
            {groupAvatar ? (
              <Avatar name={groupName} uri={groupAvatar} size="xl" />
            ) : (
              <View style={[styles.avatarPlaceholder, { backgroundColor: colors.surfaceSecondary }]}>
                <Ionicons name="camera-outline" size={32} color={colors.icon} />
              </View>
            )}
          </Pressable>

          <TextInput
            style={[styles.input, { color: colors.text, borderBottomColor: colors.border }]}
            placeholder="Название группы"
            placeholderTextColor={colors.textTertiary}
            value={groupName}
            onChangeText={setGroupName}
            maxLength={50}
          />

          {/* Group Username */}
          <View style={styles.usernameSection}>
            <TextInput
              style={[styles.usernameInput, { color: colors.text, borderBottomColor: colors.border }]}
              placeholder="@username группы (опционально)"
              placeholderTextColor={colors.textTertiary}
              value={groupUsername}
              onChangeText={handleGroupUsernameChange}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={30}
            />
            {usernameStatus !== 'idle' && (
              <View style={styles.usernameHintRow}>
                {usernameStatus === 'checking' && (
                  <ActivityIndicator size="small" color={colors.primary} style={{ marginRight: 6 }} />
                )}
                <Text style={[styles.usernameHint, { color: getUsernameHintColor() }]}>
                  {getUsernameHintText()}
                </Text>
              </View>
            )}
          </View>
        </View>

        {/* Selected Chips */}
        {selectedContacts.size > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.selectedChips} contentContainerStyle={{ gap: 8 }}>
            {Array.from(selectedContacts).map(id => {
              const c = contacts.find(cc => cc.id === id);
              if (!c) return null;
              return (
                <Pressable 
                  key={id} 
                  style={[styles.chip, { backgroundColor: colors.primary + '20' }]}
                  onPress={() => toggleContact(id)}
                >
                  <Text style={[styles.chipText, { color: colors.primary }]}>{c.name}</Text>
                  <Ionicons name="close" size={14} color={colors.primary} />
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        {/* Search */}
        <View style={{ marginBottom: 12 }}>
          <SearchBar
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Поиск по имени или @username"
          />
        </View>

        <Pressable
          style={[styles.secretRow, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => setIsSecret((value) => !value)}
        >
          <Ionicons
            name={isSecret ? 'lock-closed' : 'lock-open-outline'}
            size={20}
            color={isSecret ? colors.primary : colors.textSecondary}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.secretTitle, { color: colors.text }]}>Секретная группа (E2EE)</Text>
            <Text style={[styles.secretHint, { color: colors.textSecondary }]}>
              Текст шифруется на устройствах. Новые участники получают ключ после ротации; без ключа история не читается.
            </Text>
          </View>
          <Switch
            value={isSecret}
            onValueChange={setIsSecret}
            trackColor={{ false: colors.border, true: colors.primary + '80' }}
            thumbColor={isSecret ? colors.primary : colors.surface}
          />
        </Pressable>

        {/* Contacts Section */}
        <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
          УЧАСТНИКИ ({selectedContacts.size})
        </Text>

        <View style={[styles.contactsContainer, { backgroundColor: colors.surface }]}>
          {loading ? (
            <View style={{ padding: 20, alignItems: 'center' }}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={[{ color: colors.textSecondary, marginTop: 8 }]}>Загрузка контактов...</Text>
            </View>
          ) : filteredContacts.length === 0 ? (
            <View style={{ padding: 20, alignItems: 'center' }}>
              <Ionicons name="people-outline" size={32} color={colors.textTertiary} />
              <Text style={[{ color: colors.textSecondary, marginTop: 8 }]}>Пользователи не найдены</Text>
            </View>
          ) : (
            filteredContacts.map((contact, index) => (
              <Pressable 
                key={contact.id} 
                style={[
                  styles.contactRow, 
                  index !== filteredContacts.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.border }
                ]}
                onPress={() => toggleContact(contact.id)}
              >
                <Avatar name={contact.name} uri={contact.avatar} size="md" showOnline isOnline={contact.isOnline} />
                <View style={styles.contactInfo}>
                  <Text style={[styles.contactName, { color: colors.text }]}>{contact.name}</Text>
                  {contact.username ? (
                    <Text style={[styles.contactUsername, { color: colors.textSecondary }]}>@{contact.username}</Text>
                  ) : null}
                </View>
                <View style={[
                  styles.checkbox,
                  { borderColor: selectedContacts.has(contact.id) ? colors.primary : colors.border },
                  selectedContacts.has(contact.id) && { backgroundColor: colors.primary }
                ]}>
                  {selectedContacts.has(contact.id) && <Ionicons name="checkmark" size={16} color={colors.onPrimary} />}
                </View>
              </Pressable>
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Layout.spacing.md,
    height: Platform.OS === 'ios' ? 44 : 56,
    borderBottomWidth: 1,
  },
  backButton: {
    width: 40,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '600',
  },
  createButtonText: {
    fontSize: 17,
    fontWeight: '600',
  },
  content: {
    padding: Layout.spacing.md,
  },
  infoSection: {
    alignItems: 'center',
    marginVertical: Layout.spacing.xl,
  },
  avatarPicker: {
    marginBottom: Layout.spacing.lg,
  },
  avatarPlaceholder: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    width: '100%',
    fontSize: 20,
    paddingVertical: Layout.spacing.sm,
    borderBottomWidth: 1,
    textAlign: 'center',
  },
  usernameSection: {
    width: '100%',
    marginTop: 12,
  },
  usernameInput: {
    width: '100%',
    fontSize: 16,
    paddingVertical: Layout.spacing.sm,
    borderBottomWidth: 1,
    textAlign: 'center',
  },
  usernameHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  usernameHint: {
    fontSize: 12,
    fontWeight: '500',
  },
  selectedChips: {
    marginBottom: 12,
    flexGrow: 0,
    flexShrink: 0,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Layout.radius.chip,
    gap: 4,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '500',
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: Layout.spacing.sm,
    marginLeft: Layout.spacing.xs,
  },
  contactsContainer: {
    borderRadius: 14,
    overflow: 'hidden',
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: Layout.spacing.md,
  },
  contactInfo: {
    flex: 1,
    marginLeft: Layout.spacing.md,
  },
  contactName: {
    fontSize: 16,
  },
  contactUsername: {
    fontSize: 13,
    marginTop: 1,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secretRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Layout.radius.md,
    padding: Layout.spacing.md,
    marginBottom: Layout.spacing.sm,
  },
  secretTitle: {
    fontSize: 14,
    fontWeight: Layout.fontWeight.semibold,
  },
  secretHint: {
    fontSize: 11,
    lineHeight: 16,
    marginTop: 2,
  },
});
