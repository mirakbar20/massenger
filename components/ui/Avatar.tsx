// ============================================================
// Avatar — Reusable avatar component with online indicator
// ============================================================

import React, { useState } from 'react';
import { View, Image, Text, StyleSheet } from 'react-native';
import { Video, ResizeMode } from 'expo-av';
import { Colors } from '@/constants/Colors';
import { Layout } from '@/constants/Layout';
import { useAppTheme } from '@/hooks/useAppTheme';
import { getInitials } from '@/utils';

interface AvatarProps {
  uri?: string;
  name: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showOnline?: boolean;
  isOnline?: boolean;
  isVideo?: boolean;
}

export function Avatar({
  uri,
  name,
  size = 'md',
  showOnline = false,
  isOnline = false,
  isVideo = false,
}: AvatarProps) {
  const { colors } = useAppTheme();
  const [hasError, setHasError] = useState(false);
  const dimension = Layout.avatar[size];
  const fontSize =
    size === 'sm'
      ? Layout.fontSize.xs
      : size === 'md'
        ? Layout.fontSize.md
        : size === 'lg'
          ? Layout.fontSize.xl
          : Layout.fontSize['3xl'];

  const onlineDotSize = size === 'sm' ? 8 : size === 'md' ? 12 : 14;
  const showImage = uri && !hasError;

  return (
    <View style={[styles.container, { width: dimension, height: dimension }]}>
      {showImage ? (
        isVideo || uri.endsWith('.mp4') ? (
          <Video
            source={{ uri }}
            style={[styles.image, { width: dimension, height: dimension, borderRadius: dimension / 2 }]}
            resizeMode={ResizeMode.COVER}
            shouldPlay
            isLooping
            isMuted
          />
        ) : (
          <Image
            source={{ uri }}
            style={[
              styles.image,
              {
                width: dimension,
                height: dimension,
                borderRadius: dimension / 2,
              },
            ]}
            onError={() => setHasError(true)}
          />
        )
      ) : (
        <View
          style={[
            styles.fallback,
            {
              width: dimension,
              height: dimension,
              borderRadius: dimension / 2,
              backgroundColor: Colors.palette.primaryLight,
            },
          ]}
        >
          <Text style={[styles.initials, { fontSize, color: Colors.palette.white }]}>
            {getInitials(name)}
          </Text>
        </View>
      )}

      {showOnline && isOnline && (
        <View
          style={[
            styles.onlineDot,
            {
              width: onlineDotSize,
              height: onlineDotSize,
              borderRadius: onlineDotSize / 2,
              borderColor: colors.surface,
              backgroundColor: colors.online,
            },
          ]}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
  },
  image: {
  },
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: {
    fontWeight: '600',
  },
  onlineDot: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    borderWidth: 2,
  },
});
