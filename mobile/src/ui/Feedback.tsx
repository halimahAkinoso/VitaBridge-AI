import React, { ReactNode } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { AppText } from './AppText';
import { Button } from './Button';
import { palette, radius, shadow, spacing } from './tokens';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];
type BannerTone = 'info' | 'success' | 'warning' | 'danger';

const BANNER: Record<BannerTone, { fg: string; bg: string; icon: IconName }> = {
  info: { fg: palette.info, bg: palette.infoSoft, icon: 'information-outline' },
  success: { fg: palette.success, bg: palette.successSoft, icon: 'check-circle-outline' },
  warning: { fg: palette.warning, bg: palette.warningSoft, icon: 'alert-outline' },
  danger: { fg: palette.danger, bg: palette.dangerSoft, icon: 'alert-circle-outline' },
};

/** Inline message: info, success, warning or error. Announced politely. */
/**
 * True for text-only children, including interpolated JSX text such as
 * {`Hello ${name}`} siblings, which React passes as an array. Text must be
 * wrapped in a Text component on native or the screen crashes.
 */
function isPlainText(children: ReactNode): boolean {
  const parts = React.Children.toArray(children);
  return (
    parts.length > 0 &&
    parts.every((part) => typeof part === 'string' || typeof part === 'number')
  );
}

export function Banner({
  tone = 'info',
  title,
  children,
  action,
}: {
  tone?: BannerTone;
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const def = BANNER[tone];
  return (
    <View
      style={[styles.banner, { backgroundColor: def.bg, borderColor: def.fg }]}
      accessibilityRole={tone === 'danger' ? 'alert' : undefined}
      accessibilityLiveRegion="polite"
    >
      <MaterialCommunityIcons name={def.icon} size={22} color={def.fg} />
      <View style={styles.bannerBody}>
        {title ? (
          <AppText variant="bodyStrong" style={{ color: def.fg }}>
            {title}
          </AppText>
        ) : null}
        {isPlainText(children) ? (
          <AppText variant="caption" style={{ color: palette.text }}>
            {children}
          </AppText>
        ) : (
          children
        )}
        {action}
      </View>
    </View>
  );
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <View
      style={styles.center}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
    >
      <ActivityIndicator size="large" color={palette.primary} />
      <AppText tone="muted">{label}</AppText>
    </View>
  );
}

export function EmptyState({
  icon = 'folder-outline',
  title,
  message,
  action,
}: {
  icon?: IconName;
  title: string;
  message?: string;
  action?: ReactNode;
}) {
  return (
    <View style={styles.center}>
      <View style={styles.emptyIcon}>
        <MaterialCommunityIcons name={icon} size={36} color={palette.primary} />
      </View>
      <AppText variant="heading" align="center">
        {title}
      </AppText>
      {message ? (
        <AppText tone="muted" align="center">
          {message}
        </AppText>
      ) : null}
      {action}
    </View>
  );
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <View style={styles.center} accessibilityRole="alert">
      <View style={[styles.emptyIcon, { backgroundColor: palette.dangerSoft }]}>
        <MaterialCommunityIcons
          name="cloud-alert"
          size={36}
          color={palette.danger}
        />
      </View>
      <AppText variant="heading" align="center">
        {title}
      </AppText>
      <AppText tone="muted" align="center">
        {message}
      </AppText>
      {onRetry ? (
        <Button
          label="Try again"
          icon="refresh"
          onPress={onRetry}
          fullWidth={false}
          variant="secondary"
        />
      ) : null}
    </View>
  );
}

/** Accessible confirmation dialog with explicit confirm and cancel actions. */
export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <View style={styles.overlay}>
        <View style={styles.dialog} accessibilityViewIsModal>
          <AppText variant="heading">{title}</AppText>
          <AppText tone="muted">{message}</AppText>
          <View style={styles.dialogActions}>
            <Button
              label={confirmLabel}
              variant={destructive ? 'danger' : 'primary'}
              loading={loading}
              onPress={onConfirm}
            />
            <Button label={cancelLabel} variant="ghost" onPress={onCancel} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderLeftWidth: 4,
  },
  bannerBody: {
    flex: 1,
    gap: spacing.xxs,
  },
  center: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xxxl,
    paddingHorizontal: spacing.lg,
  },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: palette.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  overlay: {
    flex: 1,
    backgroundColor: palette.overlay,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  dialog: {
    backgroundColor: palette.surface,
    borderRadius: radius.lg,
    padding: spacing.xl,
    gap: spacing.sm,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
    ...shadow.raised,
  },
  dialogActions: {
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
});
