import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  Platform,
  ActivityIndicator,
  Dimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useAuthStore } from '@/store/useAuthStore';
import { useImageUpload } from '@/hooks/useImageUpload';
import { Avatar, AppTextInput, AppButton } from '@/components/ui';
import * as ImagePicker from 'expo-image-picker';
import { supabase } from '@/lib/supabase';
import { platformAlert } from '@/lib/platformAlert';

export default function EditProfileScreen() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { profile, updateProfile, user } = useAuthStore();
  const { uploadImage, isUploading } = useImageUpload();

  const [name, setName] = useState(profile?.name || '');
  const [phone, setPhone] = useState(profile?.phone || '');
  const [username, setUsername] = useState(profile?.username || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [birthday, setBirthday] = useState(profile?.birthday || '');
  const [avatar, setAvatar] = useState(profile?.avatar || '');
  const [coverUrl, setCoverUrl] = useState(profile?.coverUrl || '');
  const [saving, setSaving] = useState(false);

  // Username validation state
  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isUsernameFormatValid = (value: string) => {
    return /^[a-zA-Z0-9_]{3,30}$/.test(value);
  };

  const checkUsername = useCallback((value: string) => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);

    if (!value || value.toLowerCase() === profile?.username?.toLowerCase()) {
      setUsernameStatus('idle');
      return;
    }

    if (!isUsernameFormatValid(value)) {
      setUsernameStatus('invalid');
      return;
    }

    setUsernameStatus('checking');
    debounceTimer.current = setTimeout(async () => {
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('id')
          .eq('username', value.toLowerCase())
          .maybeSingle();

        if (error) {
          setUsernameStatus('idle');
          return;
        }

        setUsernameStatus(data ? 'taken' : 'available');
      } catch {
        setUsernameStatus('idle');
      }
    }, 500);
  }, [profile]);

  const handleUsernameChange = (value: string) => {
    const clean = value.replace(/^@/, '').toLowerCase().replace(/[^a-z0-9_]/g, '');
    setUsername(clean);
    checkUsername(clean);
  };

  useEffect(() => {
    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  }, []);

  const handlePickAvatar = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0 && user) {
        const uri = result.assets[0].uri;
        setAvatar(uri);

        // Upload to Supabase Storage
        const uploadedUrl = await uploadImage(uri, 'avatars', user.id, result.assets[0].mimeType);
        if (uploadedUrl) {
          setAvatar(uploadedUrl);
        }
      }
    } catch (error) {
      platformAlert('Ошибка', 'Не удалось открыть галерею');
    }
  };

  const handlePickCover = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [16, 9],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0 && user) {
        const uri = result.assets[0].uri;
        setCoverUrl(uri);

        // Upload to Supabase Storage
        const uploadedUrl = await uploadImage(uri, 'covers', user.id, result.assets[0].mimeType);
        if (uploadedUrl) {
          setCoverUrl(uploadedUrl);
        }
      }
    } catch (error) {
      platformAlert('Ошибка', 'Не удалось открыть галерею');
    }
  };

  const handleSave = async () => {
    if (usernameStatus === 'taken' || usernameStatus === 'invalid') {
      platformAlert('Ошибка', 'Исправьте юзернейм');
      return;
    }

    console.log('[EditProfile] Saving:', { name, phone, username, bio, birthday, avatar, coverUrl });

    setSaving(true);
    try {
      await updateProfile({
        name,
        phone,
        username,
        bio,
        birthday,
        avatar,
        coverUrl,
      });
      console.log('[EditProfile] Save completed');
      platformAlert('Успех', 'Профиль сохранён!');
      router.back();
    } catch (error: any) {
      console.error('[EditProfile] Save failed:', error);
      platformAlert('Ошибка', error.message || 'Не удалось обновить профиль');
    } finally {
      setSaving(false);
    }
  };

  const getUsernameHint = () => {
    switch (usernameStatus) {
      case 'checking':
        return { text: 'Проверяем...', color: colors.textSecondary };
      case 'available':
        return { text: '✓ Юзернейм свободен', color: '#22C55E' };
      case 'taken':
        return { text: '✗ Юзернейм занят', color: '#EF4444' };
      case 'invalid':
        return { text: 'Только a-z, 0-9 и _, от 3 до 30 символов', color: '#EF4444' };
      default:
        return null;
    }
  };

  const usernameHint = getUsernameHint();
  const displayAvatar = avatar || `https://ui-avatars.com/api/?name=${name || 'User'}`;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border, paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={12}>
          <Ionicons name="chevron-back" size={28} color={colors.primary} />
          <Text style={[styles.backText, { color: colors.primary }]}>Отмена</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>Информация</Text>
        <Pressable onPress={handleSave} disabled={saving} style={styles.saveBtn} hitSlop={12}>
          {saving ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Text style={[styles.saveText, { color: colors.primary, fontWeight: '600' }]}>Готово</Text>
          )}
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {/* Cover Photo Section */}
        <Pressable style={styles.coverSection} onPress={handlePickCover}>
          {coverUrl ? (
            <Image source={{ uri: coverUrl }} style={styles.coverImage} contentFit="cover" cachePolicy="memory-disk" />
          ) : (
            <View style={[styles.coverPlaceholder, { backgroundColor: colors.surfaceSecondary }]}>
              <Ionicons name="image-outline" size={32} color={colors.textTertiary} />
              <Text style={[styles.coverText, { color: colors.textTertiary }]}>Добавить обложку</Text>
            </View>
          )}
          <View style={styles.coverOverlay}>
            <Ionicons name="camera" size={20} color="#FFF" />
          </View>
        </Pressable>

        {/* Avatar Editor Section */}
        <View style={styles.avatarSection}>
          <Pressable style={styles.avatarContainer} onPress={handlePickAvatar}>
            <Avatar uri={displayAvatar} name={name} size="xl" />
            <View style={[styles.cameraOverlay, { backgroundColor: 'rgba(0,0,0,0.45)' }]}>
              <Ionicons name="camera" size={26} color="#FFF" />
            </View>
          </Pressable>
          {isUploading && (
            <ActivityIndicator size="small" color={colors.primary} style={{ marginTop: 8 }} />
          )}
          <Text style={[styles.avatarTip, { color: colors.textSecondary }]}>Нажмите, чтобы изменить фото</Text>
        </View>

        {/* Form Fields */}
        <View style={[styles.formCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <AppTextInput
            label="Имя"
            placeholder="Ваше имя"
            value={name}
            onChangeText={setName}
            icon="person-outline"
          />

          <AppTextInput
            label="Номер телефона"
            placeholder="+998 99 202 57 97"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            icon="call-outline"
          />

          <View style={styles.usernameWrapper}>
            <AppTextInput
              label="Имя пользователя"
              placeholder="username"
              value={username}
              onChangeText={handleUsernameChange}
              autoCapitalize="none"
              autoCorrect={false}
              icon="at-outline"
            />
            {usernameHint && (
              <View style={styles.hintRow}>
                {usernameStatus === 'checking' && (
                  <ActivityIndicator size="small" color={colors.primary} style={{ marginRight: 6 }} />
                )}
                <Text style={[styles.hintText, { color: usernameHint.color }]}>
                  {usernameHint.text}
                </Text>
              </View>
            )}
            <Text style={[styles.fieldDescription, { color: colors.textSecondary }]}>
              С помощью имени пользователя другие люди смогут связаться с Вами в Messenger, не зная Вашего телефона.
            </Text>
          </View>

          <View style={styles.bioWrapper}>
            <AppTextInput
              label={`О себе (${80 - bio.length} симв.)`}
              placeholder="Расскажите о себе"
              value={bio}
              onChangeText={setBio}
              multiline
              numberOfLines={3}
              maxLength={80}
              icon="information-circle-outline"
            />
            <Text style={[styles.fieldDescription, { color: colors.textSecondary }]}>
              Любые подробности, например: возраст, род занятий или город (макс. 80 символов).
            </Text>
          </View>

          <AppTextInput
            label="День рождения"
            placeholder="ГГГГ-ММ-ДД (например: 1995-12-31)"
            value={birthday}
            onChangeText={setBirthday}
            icon="gift-outline"
          />
        </View>
      </ScrollView>
    </View>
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
    paddingBottom: 12,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  backText: {
    fontSize: 16,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
  },
  saveBtn: {
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  saveText: {
    fontSize: 16,
  },
  scrollContent: {
    paddingVertical: 24,
    paddingHorizontal: 16,
  },
  coverSection: {
    height: 160,
    borderRadius: 14,
    overflow: 'hidden',
    marginBottom: 20,
    position: 'relative',
  },
  coverImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  coverPlaceholder: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  coverText: {
    fontSize: 14,
  },
  coverOverlay: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarSection: {
    alignItems: 'center',
    marginBottom: 28,
  },
  avatarContainer: {
    position: 'relative',
    borderRadius: 60,
    overflow: 'hidden',
  },
  cameraOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarTip: {
    fontSize: 13,
    marginTop: 8,
  },
  formCard: {
    borderRadius: 14,
    padding: 16,
    gap: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  usernameWrapper: {
    gap: 4,
  },
  bioWrapper: {
    gap: 4,
  },
  hintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    marginLeft: 4,
  },
  hintText: {
    fontSize: 12,
    fontWeight: '500',
  },
  fieldDescription: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 4,
    paddingHorizontal: 4,
  },
});
