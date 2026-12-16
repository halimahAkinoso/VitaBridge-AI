import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { useAuth } from '../auth/AuthContext';
import { AppText, BrandMark, palette, radius, spacing, TOUCH_TARGET } from '../ui';

/**
 * Top bar for every home screen: brand, greeting and an always-visible
 * Settings button (which holds text size, notifications and sign out).
 */
export function DashboardTopBar({ subtitle }: { subtitle?: string }) {
  const { user } = useAuth();
  // "Dr Amal Khan" -> "Dr Khan"; "Mariam Example" -> "Mariam".
  const parts = (user?.name ?? '').trim().split(/\s+/).filter(Boolean);
  const isTitle = /^(dr|prof|mr|mrs|ms|miss)\.?$/i.test(parts[0] ?? '');
  const firstName = isTitle && parts.length > 1
    ? `${parts[0]} ${parts[parts.length - 1]}`
    : parts[0];

  return (
    <View style={styles.bar}>
      <BrandMark size="sm" />
      <View style={styles.text}>
        <AppText variant="heading" numberOfLines={1}>
          {firstName ? `Hello, ${firstName}` : 'VitaBridge'}
        </AppText>
        {subtitle ? (
          <AppText variant="caption" tone="muted" numberOfLines={1}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      <Pressable
        onPress={() => router.push('/settings')}
        accessibilityRole="button"
        accessibilityLabel="Settings and sign out"
        style={({ pressed }) => [styles.settings, pressed && styles.pressed]}
        testID="open-settings"
      >
        <MaterialCommunityIcons name="cog-outline" size={24} color={palette.primary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  text: { flex: 1 },
  settings: {
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
  },
  pressed: { backgroundColor: palette.primarySoft },
});
