// ============================================================
// SetPinScreen — Экран установки / смены PIN-кода
// ============================================================

import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Vibration,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useAppTheme } from '@/hooks/useAppTheme';
import { savePin } from '@/lib/pinStorage';

type Stage = 'enter' | 'confirm';

function PinDots({ length, filled, error }: { length: number; filled: number; error: boolean }) {
  return (
    <View style={styles.dotsRow}>
      {Array.from({ length }).map((_, i) => (
        <View
          key={i}
          style={[
            styles.dot,
            i < filled
              ? error ? styles.dotError : styles.dotFilled
              : styles.dotEmpty,
          ]}
        />
      ))}
    </View>
  );
}

function Keypad({ onPress, onDelete }: { onPress: (d: string) => void; onDelete: () => void }) {
  const { colors } = useAppTheme();
  const keys = ['1','2','3','4','5','6','7','8','9','','0','⌫'];
  return (
    <View style={styles.keypad}>
      {keys.map((key, i) => (
        <Pressable
          key={i}
          style={({ pressed }) => [
            styles.key,
            { backgroundColor: colors.surface },
            key === '' && { opacity: 0 },
            pressed && key !== '' && { opacity: 0.6, transform: [{ scale: 0.92 }] },
          ]}
          onPress={() => {
            if (key === '⌫') onDelete();
            else if (key !== '') onPress(key);
          }}
          disabled={key === ''}
        >
          <Text style={[styles.keyText, { color: colors.text }]}>{key}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export default function SetPinScreen() {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { setSetting, appLock } = useSettingsStore();

  const [stage, setStage] = useState<Stage>('enter');
  const [firstPin, setFirstPin] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const subtitle = stage === 'enter'
    ? 'Введите 4-значный PIN-код'
    : 'Повторите PIN-код для подтверждения';

  const handleDigit = (digit: string) => {
    if (pin.length >= 4) return;
    const next = pin + digit;
    setPin(next);

    if (next.length === 4) {
      setTimeout(async () => {
        if (stage === 'enter') {
          setFirstPin(next);
          setPin('');
          setStage('confirm');
        } else {
          // Confirm stage
          if (next === firstPin) {
            // Success! Save PIN
            await savePin(next);
            setSetting('hasPinCode', true);
            setSetting('appLock', true);
            router.back();
          } else {
            // Mismatch
            Vibration.vibrate(300);
            setError(true);
            setErrorMsg('PIN-коды не совпадают. Попробуйте снова.');
            setPin('');
            setTimeout(() => {
              setError(false);
              setErrorMsg('');
              setStage('enter');
              setFirstPin('');
            }, 800);
          }
        }
      }, 100);
    }
  };

  const handleDelete = () => {
    setPin(p => p.slice(0, -1));
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: colors.border, backgroundColor: colors.surface, paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} hitSlop={12}>
          <Ionicons name="chevron-back" size={28} color={colors.primary} />
          <Text style={[styles.backText, { color: colors.primary }]}>Назад</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>Установить PIN</Text>
        <View style={styles.headerRightPlaceholder} />
      </View>

      <View style={styles.body}>
        {/* Step indicator */}
        <View style={styles.stepRow}>
          <View style={[styles.stepDot, { backgroundColor: colors.primary }]} />
          <View style={[styles.stepLine, { backgroundColor: stage === 'confirm' ? colors.primary : colors.border }]} />
          <View style={[styles.stepDot, { backgroundColor: stage === 'confirm' ? colors.primary : colors.border }]} />
        </View>

        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>{subtitle}</Text>

        <PinDots length={4} filled={pin.length} error={error} />
        {errorMsg ? (
          <Text style={styles.errorMsg}>{errorMsg}</Text>
        ) : null}

        <Keypad onPress={handleDigit} onDelete={handleDelete} />

        <Text style={[styles.hint, { color: colors.textSecondary }]}>
          💡 PIN-код хранится только на вашем устройстве
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 70,
  },
  backText: { fontSize: 16 },
  title: {
    fontSize: 18,
    fontWeight: '600',
    textAlign: 'center',
  },
  headerRightPlaceholder: {
    minWidth: 70,
  },
  body: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 8,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 0,
    marginBottom: 20,
  },
  stepDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  stepLine: {
    width: 48,
    height: 2,
  },
  subtitle: {
    fontSize: 17,
    fontWeight: '500',
    marginBottom: 12,
    textAlign: 'center',
  },
  dotsRow: {
    flexDirection: 'row',
    gap: 18,
    marginVertical: 8,
  },
  dot: {
    width: 18,
    height: 18,
    borderRadius: 9,
  },
  dotFilled: {
    backgroundColor: '#A29BFE',
  },
  dotEmpty: {
    borderWidth: 1.5,
    borderColor: '#A29BFE',
    backgroundColor: 'transparent',
  },
  dotError: {
    backgroundColor: '#EF4444',
  },
  errorMsg: {
    color: '#EF4444',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: 240,
    marginTop: 20,
    gap: 8,
  },
  key: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: {
    fontSize: 26,
    fontWeight: '500',
  },
  hint: {
    fontSize: 13,
    textAlign: 'center',
    marginTop: 20,
  },
});
