import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { useAuth } from '../auth/AuthContext';
import { AppText, BrandMark, CONTENT_MAX_WIDTH, palette, radius, spacing, TOUCH_TARGET } from '../ui';

export function greetingFor(date: Date = new Date()): string {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

/** "Dr Amal Khan" -> "Dr Khan"; "Mariam Example" -> "Mariam". */
export function shortName(name: string | undefined | null): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  const isTitle = /^(dr|prof|mr|mrs|ms|miss)\.?$/i.test(parts[0] ?? '');
  return isTitle && parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1]}` : parts[0] ?? '';
}

function IconButton({
  icon,
  label,
  onPress,
  count,
  testID,
}: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  label: string;
  onPress: () => void;
  count?: number;
  testID?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={count ? `${label}, ${count} new` : label}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
      testID={testID}
    >
      <MaterialCommunityIcons name={icon} size={24} color={palette.primary} />
      {count ? (
        <View style={styles.badge}>
          <AppText variant="caption" tone="inverse" style={styles.badgeText}>
            {count > 9 ? '9+' : String(count)}
          </AppText>
        </View>
      ) : null}
    </Pressable>
  );
}

/**
 * Top bar for every home screen: brand, a time-of-day greeting, an optional
 * notifications bell and an always-visible Settings button (text size,
 * notification preferences and sign out).
 */
export function DashboardTopBar({
  subtitle,
  notificationCount,
  onNotifications,
  asHeader = false,
}: {
  subtitle?: string;
  notificationCount?: number;
  onNotifications?: () => void;
  /** Pinned above the scroll area via Page's `header`: adds the page's side padding. */
  asHeader?: boolean;
}) {
  const { user } = useAuth();
  const firstName = shortName(user?.name);

  const bar = (
    <View style={[styles.bar, asHeader && styles.barInHeader]}>
      <BrandMark size="sm" />
      <View style={styles.text}>
        {firstName ? (
          <AppText variant="caption" tone="muted" numberOfLines={1}>
            {greetingFor()}
          </AppText>
        ) : null}
        <AppText variant="heading" numberOfLines={1} accessibilityLabel={firstName ? `${greetingFor()}, ${firstName}` : undefined}>
          {firstName || 'VitaBridge'}
        </AppText>
        {subtitle ? (
          <AppText variant="caption" tone="muted" numberOfLines={1}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {onNotifications ? (
        <IconButton
          icon="bell-outline"
          label="Notifications"
          count={notificationCount}
          onPress={onNotifications}
          testID="open-notifications"
        />
      ) : null}
      <IconButton
        icon="cog-outline"
        label="Settings and sign out"
        onPress={() => router.push('/settings')}
        testID="open-settings"
      />
    </View>
  );
  return asHeader ? <View style={styles.header}>{bar}</View> : bar;
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  barInHeader: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: 'center',
  },
  header: {
    backgroundColor: palette.background,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  text: { flex: 1 },
  iconButton: {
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
  badge: {
    position: 'absolute',
    top: 2,
    right: 2,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 4,
    borderRadius: radius.pill,
    backgroundColor: palette.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: 12, lineHeight: 16, fontWeight: '800' },
});
