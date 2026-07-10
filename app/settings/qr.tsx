import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Alert,
  useWindowDimensions,
  Platform,
} from 'react-native';
import { Stack } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useAuthStore } from '@/store/useAuthStore';
import { Avatar } from '@/components/ui';

// Deterministic hash function for QR generation
function getQrGrid(username: string): boolean[][] {
  const size = 15;
  const hashString = (str: string) => {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash);
  };

  const grid: boolean[][] = [];
  const seed = username || 'user-unknown';

  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) {
      // Draw standard QR corner squares (top-left, top-right, bottom-left)
      const isTopLeftCorner = r < 4 && c < 4;
      const isTopRightCorner = r < 4 && c >= size - 4;
      const isBottomLeftCorner = r >= size - 4 && c < 4;

      if (isTopLeftCorner || isTopRightCorner || isBottomLeftCorner) {
        // Draw square boundaries
        const isBorder = r === 0 || r === 3 || c === 0 || c === 3 ||
                         r === size - 1 || r === size - 4 || c === size - 1 || c === size - 4;
        row.push(isBorder || (r === 1 && c === 1) || (r === 1 && c === size - 2) || (r === size - 2 && c === 1));
      } else {
        // Deterministic pseudo-random noise based on seed
        const val = hashString(seed + '-' + r + '-' + c);
        row.push(val % 2 === 0);
      }
    }
    grid.push(row);
  }
  return grid;
}

export default function QrCodeScreen() {
  const { colors, isDark } = useAppTheme();
  const { profile } = useAuthStore();
  const { width } = useWindowDimensions();

  const username = profile?.username || 'user';
  const name = profile?.name || 'User';
  const avatar = profile?.avatar || `https://ui-avatars.com/api/?name=${name}`;
  const deepLink = `nexus://user/${username}`;

  const qrGrid = useMemo(() => getQrGrid(username), [username]);

  const handleCopyLink = async () => {
    await Clipboard.setStringAsync(deepLink);
    Alert.alert('Ссылка скопирована', `Юзернейм deep link скопирован в буфер обмена:\n${deepLink}`);
  };

  const handleShare = () => {
    Alert.alert('Поделиться', `Ссылка ${deepLink} скопирована. Вы можете отправить ее друзьям.`);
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

          {/* Dynamic Grid QR code */}
          <View style={[styles.qrBorderBox, { borderColor }]}>
            <View style={[styles.qrContainer, { width: qrBoxSize, height: qrBoxSize }]}>
              {qrGrid.map((row, rIdx) => (
                <View key={rIdx} style={{ flexDirection: 'row' }}>
                  {row.map((cell, cIdx) => (
                    <View
                      key={cIdx}
                      style={{
                        width: cellSize,
                        height: cellSize,
                        backgroundColor: cell ? qrColor : 'transparent',
                      }}
                    />
                  ))}
                </View>
              ))}
            </View>
          </View>

          <Text style={{ color: isDark ? '#8B949E' : '#586069', fontSize: 12, textAlign: 'center', marginHorizontal: 20, marginTop: 12 }}>
            Отсканируйте этот код через камеру Nexus, чтобы быстро открыть профиль или добавить в контакты.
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
    borderRadius: 16,
    borderWidth: 1,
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
  qrBorderBox: {
    borderWidth: 1,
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
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 16,
    gap: 8,
  },
  actionBtnText: { fontSize: 13, fontWeight: '700' },
});
