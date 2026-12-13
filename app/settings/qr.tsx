import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Share,
  useWindowDimensions,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { Stack, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import QRCode from 'react-native-qrcode-svg';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useAuthStore } from '@/store/useAuthStore';
import { Avatar } from '@/components/ui';
import { platformAlert } from '@/lib/platformAlert';

export default function QrCodeScreen() {
  const { colors, isDark } = useAppTheme();
  const { profile } = useAuthStore();
  const { width } = useWindowDimensions();

  // On a cold deep load the session is restored before the profile query
  // finishes. Rendering "@user" and a QR code with the wrong payload for a
  // moment is worse than a short loading state.
  if (!profile) {
    return (
      <>
        <Stack.Screen
          options={{
            title: 'QR-код профиля',
            headerShown: true,
            headerStyle: { backgroundColor: colors.background },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <View style={[styles.container, { backgroundColor: colors.background }]}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={{ color: isDark ? '#8B949E' : '#586069', marginTop: 12 }}>
            Загрузка профиля…
          </Text>
        </View>
      </>
    );
  }

  if (!profile.username) {
    return (
      <>
        <Stack.Screen
          options={{
            title: 'QR-код профиля',
            headerShown: true,
            headerStyle: { backgroundColor: colors.background },
            headerTintColor: colors.text,
            headerShadowVisible: false,
          }}
        />
        <View style={[styles.container, { backgroundColor: colors.background }]}>
          <Ionicons name="at-outline" size={48} color={colors.textSecondary} />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>Сначала задайте @username</Text>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
            Без уникального имени QR-код и ссылка не смогут открыть диалог именно с вами.
          </Text>
          <Pressable
            style={[styles.copyButton, { backgroundColor: colors.primary }]}
            onPress={() => router.push('/settings/edit-profile' as any)}
          >
            <Text style={styles.copyButtonText}>Открыть профиль</Text>
          </Pressable>
        </View>
      </>
    );
  }

  const username = profile.username;
  const name = profile.name || 'User';
  const avatar = profile.avatar || `https://ui-avatars.com/api/?name=${name}`;
  const deepLink = Linking.createURL(`/user/${encodeURIComponent(username)}`);

  const handleCopyLink = async () => {
    await Clipboard.setStringAsync(deepLink);
    platformAlert('Ссылка скопирована', `Ссылка на профиль скопирована в буфер обмена:\n${deepLink}`);
  };

  const handleShare = async () => {
    const message = `Мой профиль в Messenger: ${deepLink}`;
    try {
      if (
        Platform.OS === 'web' &&
        (typeof navigator === 'undefined' || typeof navigator.share !== 'function')
      ) {
        await Clipboard.setStringAsync(message);
        platformAlert('Ссылка скопирована', 'Браузер не поддерживает системное окно «Поделиться», поэтому ссылка скопирована в буфер обмена.');
        return;
      }
      await Share.share({
        title: 'Мой профиль в Messenger',
        message,
        url: deepLink,
      });
    } catch (error: any) {
      if (error?.name === 'AbortError') return;
      await Clipboard.setStringAsync(message).catch(() => {});
      platformAlert('Ошибка', 'Не удалось открыть окно «Поделиться». Ссылка скопирована в буфер обмена.');
    }
  };

  const cardBg = isDark ? '#1C2128' : '#FFF';
  const borderColor = isDark ? '#30363D' : '#E1E4E8';
  const qrColor = '#0D1117'; // Always dark for scannability against white qrBorderBox

  // Make QR code box smaller for mobile screens to fit nicely
  const qrBoxSize = Math.min(width - 64, 260);
  const cellSize = qrBoxSize / 15;

  return (
    <>
      <Stack.Screen
        options={{
          title: 'QR-код профиля',
          headerShown: true,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerShadowVisible: false,
        }}
      />
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={[styles.card, { backgroundColor: cardBg, borderColor }]}>
          
          <Avatar uri={avatar} name={name} size="lg" />
          <Text style={[styles.name, { color: colors.text }]}>{name}</Text>
          <Text style={[styles.username, { color: colors.primary }]}>@{username}</Text>

          {/* Real QR code */}
          <View style={[styles.qrBorderBox, { borderColor }]}>
            <View style={[styles.qrContainer, { width: qrBoxSize, height: qrBoxSize }]}>
              <QRCode
                value={deepLink}
                size={qrBoxSize}
                color={qrColor}
                backgroundColor="transparent"
                logoSize={qrBoxSize * 0.2}
                logoBackgroundColor="white"
                logoBorderRadius={8}
              />
            </View>
          </View>

          <Text style={{ color: isDark ? '#8B949E' : '#586069', fontSize: 12, textAlign: 'center', marginHorizontal: 20, marginTop: 12 }}>
            Отсканируйте этот код в приложении Messenger или отправьте ссылку другу — она сразу откроет диалог с вами.
          </Text>

          <View style={styles.btnRow}>
            <Pressable style={[styles.actionBtn, { borderColor }]} onPress={handleCopyLink}>
              <Ionicons name="copy-outline" size={18} color={colors.primary} />
              <Text style={[styles.actionBtnText, { color: colors.text }]}>Копировать</Text>
            </Pressable>
            <Pressable style={[styles.actionBtn, { borderColor }]} onPress={handleShare}>
              <Ionicons name="share-social-outline" size={18} color={colors.primary} />
              <Text style={[styles.actionBtnText, { color: colors.text }]}>Поделиться</Text>
            </Pressable>
          </View>

        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  card: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 24,
    alignItems: 'center',
    width: '100%',
    maxWidth: 360,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  name: { fontSize: 18, fontWeight: '700', marginTop: 12 },
  username: { fontSize: 14, fontWeight: '600', marginTop: 4 },
  emptyTitle: { fontSize: 18, fontWeight: '700', marginTop: 16, textAlign: 'center' },
  emptyText: { fontSize: 14, lineHeight: 20, marginTop: 8, textAlign: 'center', maxWidth: 320 },
  copyButton: { marginTop: 20, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 10 },
  copyButtonText: { color: '#000', fontSize: 15, fontWeight: '700' },
  qrBorderBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    padding: 12,
    marginTop: 20,
    backgroundColor: '#FFF', // Always white background for QR scannability
  },
  qrContainer: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  btnRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 24,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 40,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 16,
    gap: 8,
  },
  actionBtnText: { fontSize: 13, fontWeight: '700' },
});
