import React, { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { AppText } from './AppText';
import { CONTENT_MAX_WIDTH, palette, radius, spacing, TOUCH_TARGET } from './tokens';

/**
 * Standard page: safe area, keyboard avoidance, scroll, and a centred column
 * capped at CONTENT_MAX_WIDTH so tablets and desktop browsers stay readable.
 */
export function Page({
  children,
  header,
  footer,
  scroll = true,
}: {
  children: ReactNode;
  header?: ReactNode;
  /** Pinned below the scroll area (e.g. a primary action). */
  footer?: ReactNode;
  scroll?: boolean;
}) {
  const body = <View style={styles.column}>{children}</View>;
  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {header}
        {scroll ? (
          <ScrollView
            style={styles.flex}
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
          >
            {body}
          </ScrollView>
        ) : (
          <View style={[styles.flex, styles.scroll]}>{body}</View>
        )}
        {footer ? (
          <View style={styles.footer}>
            <View style={styles.footerColumn}>{footer}</View>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/**
 * Screen title bar with a large back button. When there is no history
 * (deep link, refresh on web) "back" goes to `fallbackHref` instead of
 * doing nothing.
 */
export function ScreenHeader({
  title,
  subtitle,
  onBack,
  fallbackHref,
  right,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  fallbackHref?: string;
  right?: ReactNode;
}) {
  const handleBack = () => {
    if (onBack) return onBack();
    if (router.canGoBack()) router.back();
    else if (fallbackHref) router.replace(fallbackHref as never);
  };
  const showBack = Boolean(onBack || fallbackHref || router.canGoBack());

  return (
    <View style={styles.header}>
      <View style={styles.headerRow}>
        {showBack ? (
          <Pressable
            onPress={handleBack}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={6}
            style={({ pressed }) => [styles.back, pressed && styles.backPressed]}
          >
            <MaterialCommunityIcons
              name="arrow-left"
              size={24}
              color={palette.primary}
            />
          </Pressable>
        ) : null}
        <View style={styles.headerText}>
          <AppText variant="heading" numberOfLines={2}>
            {title}
          </AppText>
          {subtitle ? (
            <AppText variant="caption" tone="muted" numberOfLines={2}>
              {subtitle}
            </AppText>
          ) : null}
        </View>
        {right}
      </View>
    </View>
  );
}

/** "Step 2 of 5" with a bar. Announced as a progress indicator. */
export function ProgressSteps({
  current,
  total,
  label,
}: {
  current: number;
  total: number;
  label?: string;
}) {
  const percent = Math.max(0, Math.min(1, total ? current / total : 0));
  const text = label ?? `Step ${current} of ${total}`;
  return (
    <View
      style={styles.progress}
      accessibilityRole="progressbar"
      accessibilityLabel={text}
      accessibilityValue={{ min: 0, max: total, now: current }}
    >
      <AppText variant="caption" tone="muted">
        {text}
      </AppText>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${percent * 100}%` }]} />
      </View>
    </View>
  );
}

/** Brain-and-bridge brand mark used on welcome and auth screens. */
export function BrandMark({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const box = size === 'lg' ? 88 : size === 'md' ? 64 : 44;
  return (
    <View style={styles.brand} accessible accessibilityLabel="VitaBridge AI">
      <View
        style={[
          styles.logo,
          { width: box, height: box, borderRadius: box * 0.3 },
        ]}
      >
        <MaterialCommunityIcons
          name="brain"
          size={box * 0.52}
          color={palette.textOnPrimary}
        />
      </View>
      {size !== 'sm' ? (
        <View style={styles.brandText}>
          <AppText variant={size === 'lg' ? 'display' : 'title'} tone="primary">
            VitaBridge
            <AppText variant={size === 'lg' ? 'display' : 'title'} style={{ color: palette.accent }}>
              {' AI'}
            </AppText>
          </AppText>
          <AppText variant="overline" tone="muted" align="center">
            PROTECTING BRAIN HEALTH EARLIER
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

export function Section({
  title,
  description,
  children,
}: {
  title?: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      {title ? <AppText variant="heading">{title}</AppText> : null}
      {description ? <AppText tone="muted">{description}</AppText> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.background },
  flex: { flex: 1 },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxxl,
  },
  column: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: 'center',
    gap: spacing.lg,
  },
  footer: {
    borderTopWidth: 1,
    borderTopColor: palette.border,
    backgroundColor: palette.surface,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  footerColumn: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: 'center',
    gap: spacing.xs,
  },
  header: {
    backgroundColor: palette.background,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  headerRow: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH + spacing.lg,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  back: {
    width: TOUCH_TARGET - 4,
    height: TOUCH_TARGET - 4,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
  },
  backPressed: { backgroundColor: palette.primarySoft },
  headerText: { flex: 1 },
  progress: { gap: spacing.xxs + 2 },
  track: {
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: palette.mint,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: radius.pill,
    backgroundColor: palette.primary,
  },
  brand: { alignItems: 'center', gap: spacing.sm },
  brandText: { alignItems: 'center', gap: 2 },
  logo: {
    backgroundColor: palette.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: { gap: spacing.sm },
});
