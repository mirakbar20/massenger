import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { BottomSheetModal, BottomSheetView, BottomSheetBackdrop } from '@gorhom/bottom-sheet';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';

export interface StatusOption {
  icon: string;
  text: string;
}

const STATUS_OPTIONS: StatusOption[] = [
  { icon: '💬', text: 'Говорю' },
  { icon: '🎧', text: 'Слушаю музыку' },
  { icon: '💻', text: 'Пишу код' },
  { icon: '✈️', text: 'В полете' },
  { icon: '🏃', text: 'На тренировке' },
  { icon: '😴', text: 'Сплю' },
];

interface StatusSelectorSheetProps {
  sheetRef: React.RefObject<BottomSheetModal | null>;
  onSelectStatus: (status: StatusOption | null) => void;
}

export function StatusSelectorSheet({ sheetRef, onSelectStatus }: StatusSelectorSheetProps) {
  const { colors } = useAppTheme();
  // Садим сетку статусов выше home-индикатора.
  const insets = useSafeAreaInsets();
  const snapPoints = ['50%'];

  const renderBackdrop = (props: any) => (
    <BottomSheetBackdrop {...props} appearsOnIndex={0} disappearsOnIndex={-1} />
  );

  return (
    <BottomSheetModal
      ref={sheetRef}
      index={0}
      snapPoints={snapPoints}
      bottomInset={insets.bottom}
      backdropComponent={renderBackdrop}
      backgroundStyle={{ backgroundColor: colors.surface }}
      handleIndicatorStyle={{ backgroundColor: colors.border }}
    >
      <BottomSheetView style={styles.content}>
        <Text style={[styles.title, { color: colors.text }]}>Установить статус</Text>
        
        <View style={styles.grid}>
          {STATUS_OPTIONS.map((status, idx) => (
            <Pressable 
              key={idx} 
              style={[styles.statusBtn, { backgroundColor: colors.surfaceSecondary }]}
              onPress={() => {
                onSelectStatus(status);
                sheetRef.current?.dismiss();
              }}
            >
              <Text style={styles.statusIcon}>{status.icon}</Text>
              <Text style={[styles.statusText, { color: colors.text }]}>{status.text}</Text>
            </Pressable>
          ))}
          <Pressable 
            style={[styles.statusBtn, { backgroundColor: 'transparent', borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth }]}
            onPress={() => {
              onSelectStatus(null);
              sheetRef.current?.dismiss();
            }}
          >
            <Ionicons name="trash-outline" size={20} color="#EF4444" style={{ marginBottom: 8 }} />
            <Text style={[styles.statusText, { color: '#EF4444' }]}>Сбросить</Text>
          </Pressable>
        </View>
      </BottomSheetView>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Layout.spacing.lg,
  },
  title: {
    fontSize: Layout.fontSize.xl,
    fontWeight: 'bold',
    marginBottom: Layout.spacing.xl,
    textAlign: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    justifyContent: 'center',
  },
  statusBtn: {
    width: '30%',
    aspectRatio: 1,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 8,
  },
  statusIcon: {
    fontSize: 24,
    marginBottom: 8,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '500',
    textAlign: 'center',
  },
});
