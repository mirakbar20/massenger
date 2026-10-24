// ============================================================
// SearchBar — Input component for searching chats/contacts
// ============================================================

import React, { useState } from 'react';
import {
  View,
  TextInput,
  StyleSheet,
  Pressable,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppTheme } from '@/hooks/useAppTheme';
import { Layout } from '@/constants/Layout';

interface SearchBarProps extends Omit<TextInputProps, 'style'> {
  onClear?: () => void;
  style?: StyleProp<ViewStyle>;
}

export function SearchBar({
  value,
  onChangeText,
  onClear,
  style,
  ...props
}: SearchBarProps) {
  const { colors } = useAppTheme();
  const [isFocused, setIsFocused] = useState(false);

  const handleClear = () => {
    if (onChangeText) onChangeText('');
    if (onClear) onClear();
  };

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.inputBackground,
          borderColor: isFocused ? colors.primary : colors.inputBorder,
          borderWidth: isFocused ? 1.5 : 1,
        },
        style,
      ]}
    >
      <Ionicons
        name="search"
        size={20}
        color={isFocused ? colors.primary : colors.inputPlaceholder}
        style={styles.searchIcon}
      />
      <TextInput
        style={[
          styles.input,
          { color: colors.inputText },
        ]}
        value={value}
        onChangeText={onChangeText}
        placeholderTextColor={colors.textTertiary}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        {...props}
      />
      {value ? (
        <Pressable onPress={handleClear} hitSlop={8} style={styles.clearButton}>
          <Ionicons name="close-circle" size={20} color={colors.icon} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 44,
    borderRadius: Layout.radius.lg,
    paddingHorizontal: Layout.spacing.md,
  },
  searchIcon: {
    marginRight: Layout.spacing.sm,
  },
  input: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 0,
    height: '100%',
  },
  clearButton: {
    marginLeft: Layout.spacing.sm,
    // Цель касания 44px: 20px иконки + padding 12.
    padding: 12,
  },
});
