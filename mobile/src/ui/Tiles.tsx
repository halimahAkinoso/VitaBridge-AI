import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { AppText } from './AppText';
import { palette, radius, shadow, spacing, tints, Tint, TOUCH_TARGET } from './tokens';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

export type TileItem = {
  icon: IconName;
  title: string;
  caption?: string;
  tint?: Tint;
  onPress: () => void;
  /** Small count shown on the tile, e.g. unread items. */
  badge?: number;
  testID?: string;
};

/**
 * "What would you like to do?" grid: large tappable tiles with a tinted
 * icon, a title and a short caption. Wraps to two or three columns.
 */
export function TileGrid({ items }: { items: TileItem[] }) {
  return (
    <View style={styles.grid}>
      {items.map((item) => {
        const tint = tints[item.tint ?? 'mint'];
        return (
          <Pressable
            key={item.title}
            onPress={item.onPress}
            accessibilityRole="button"
            accessibilityLabel={
              [item.title, item.caption, item.badge ? `${item.badge} new` : null].filter(Boolean).join('. ')
            }
            testID={item.testID}
            style={({ pressed }) => [styles.tile, { backgroundColor: tint.bg }, pressed && styles.pressed]}
          >
            <View style={styles.iconWrap}>
              <MaterialCommunityIcons name={item.icon} size={26} color={tint.fg} />
              {item.badge ? (
                <View style={styles.badge}>
                  <AppText variant="caption" tone="inverse" style={styles.badgeText}>
                    {item.badge > 9 ? '9+' : String(item.badge)}
                  </AppText>
                </View>
              ) : null}
            </View>
            <AppText variant="label" numberOfLines={2}>
              {item.title}
            </AppText>
            {item.caption ? (
              <AppText variant="caption" tone="muted" numberOfLines={2}>
                {item.caption}
              </AppText>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Small feature callouts (icon + title + line), used on the welcome screen. */
export function FeatureRow({
  items,
}: {
  items: { icon: IconName; title: string; caption: string; tint?: Tint }[];
}) {
  return (
    <View style={styles.features}>
      {items.map((item) => {
        const tint = tints[item.tint ?? 'mint'];
        return (
          <View key={item.title} style={styles.feature} accessible accessibilityLabel={`${item.title}. ${item.caption}`}>
            <View style={[styles.featureIcon, { backgroundColor: tint.bg }]}>
              <MaterialCommunityIcons name={item.icon} size={22} color={tint.fg} />
            </View>
            <AppText variant="label" align="center">
              {item.title}
            </AppText>
            <AppText variant="caption" tone="muted" align="center">
              {item.caption}
            </AppText>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  tile: {
    flexGrow: 1,
    flexBasis: '30%',
    minWidth: 140,
    minHeight: TOUCH_TARGET * 2,
    padding: spacing.md,
    borderRadius: radius.lg,
    gap: spacing.xxs,
  },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xxs,
  },
  badge: {
    position: 'absolute',
    top: -6,
    right: -8,
    minWidth: 22,
    height: 22,
    paddingHorizontal: 5,
    borderRadius: radius.pill,
    backgroundColor: palette.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontWeight: '800', lineHeight: 16 },
  features: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  feature: {
    flexGrow: 1,
    flexBasis: '28%',
    minWidth: 120,
    alignItems: 'center',
    gap: spacing.xxs,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    ...shadow.card,
  },
  featureIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xxs,
  },
});
