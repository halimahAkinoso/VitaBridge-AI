import React, { ReactNode } from 'react';
import { Pressable, StyleSheet, View, ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { AppText } from './AppText';
import { palette, radius, shadow, spacing, TOUCH_TARGET } from './tokens';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

export function Card({
  children,
  style,
  tone = 'surface',
}: {
  children: ReactNode;
  style?: ViewStyle;
  tone?: 'surface' | 'tinted';
}) {
  return (
    <View
      style={[
        styles.card,
        tone === 'tinted' && styles.tinted,
        style,
      ]}
    >
      {children}
    </View>
  );
}

/**
 * A full-width tappable row card: icon, title, description, chevron.
 * Used for dashboards and menus so every entry point looks the same.
 */
export function ActionCard({
  icon,
  title,
  description,
  onPress,
  meta,
  accessibilityHint,
  testID,
}: {
  icon: IconName;
  title: string;
  description?: string;
  onPress: () => void;
  meta?: ReactNode;
  accessibilityHint?: string;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={description ? `${title}. ${description}` : title}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [
        styles.card,
        styles.action,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.iconWrap}>
        <MaterialCommunityIcons name={icon} size={26} color={palette.primary} />
      </View>
      <View style={styles.actionText}>
        <AppText variant="bodyStrong">{title}</AppText>
        {description ? (
          <AppText variant="caption" tone="muted">
            {description}
          </AppText>
        ) : null}
        {meta}
      </View>
      <MaterialCommunityIcons
        name="chevron-right"
        size={26}
        color={palette.textMuted}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: palette.border,
    padding: spacing.lg,
    // Children are spaced evenly; a card holding one wrapper View is unaffected.
    gap: spacing.md,
    ...shadow.card,
  },
  tinted: {
    backgroundColor: palette.primarySoft,
    borderColor: palette.mint,
    shadowOpacity: 0,
    elevation: 0,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: TOUCH_TARGET + 20,
  },
  pressed: {
    backgroundColor: palette.primarySoft,
  },
  iconWrap: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: palette.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: {
    flex: 1,
    gap: 2,
  },
});
