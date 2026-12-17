import React from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { AppText } from './AppText';
import { palette, radius, spacing } from './tokens';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];
type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

const TONES: Record<Tone, { fg: string; bg: string }> = {
  neutral: { fg: palette.text, bg: palette.surfaceMuted },
  info: { fg: palette.info, bg: palette.infoSoft },
  success: { fg: palette.success, bg: palette.successSoft },
  warning: { fg: palette.warning, bg: palette.warningSoft },
  danger: { fg: palette.danger, bg: palette.dangerSoft },
};

type StatusDef = { label: string; tone: Tone; icon: IconName };

/**
 * Every workflow status the backend can return, mapped to wording a parent or
 * older adult understands. Colour is never the only signal: each status also
 * carries an icon and a label.
 */
export const STATUS: Record<string, StatusDef> = {
  DRAFT: { label: 'In progress', tone: 'neutral', icon: 'pencil-outline' },
  SUBMITTED: { label: 'Submitted', tone: 'info', icon: 'send-check-outline' },
  COMPLETED: { label: 'Saved', tone: 'info', icon: 'content-save-check-outline' },
  RECORDED: { label: 'Recorded', tone: 'neutral', icon: 'check' },
  PENDING_REVIEW: {
    label: 'Awaiting review',
    tone: 'warning',
    icon: 'clock-outline',
  },
  PENDING: { label: 'Awaiting review', tone: 'warning', icon: 'clock-outline' },
  REVIEWED: {
    label: 'Reviewed',
    tone: 'success',
    icon: 'check-decagram-outline',
  },
  CLINICIAN_REVIEWED: {
    label: 'Reviewed',
    tone: 'success',
    icon: 'check-decagram-outline',
  },
  FOLLOW_UP: {
    label: 'Follow-up recommended',
    tone: 'warning',
    icon: 'calendar-alert',
  },
  FOLLOW_UP_RECOMMENDED: {
    label: 'Follow-up recommended',
    tone: 'warning',
    icon: 'calendar-alert',
  },
  REFER: { label: 'Referral recorded', tone: 'danger', icon: 'account-arrow-right-outline' },
  URGENT_REVIEW: { label: 'Urgent review', tone: 'danger', icon: 'alert-octagon-outline' },
  OPEN: { label: 'Referral open', tone: 'info', icon: 'folder-open-outline' },
  SCHEDULED: { label: 'Scheduled', tone: 'info', icon: 'calendar-check-outline' },
  IN_PROGRESS: { label: 'In progress', tone: 'info', icon: 'progress-clock' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral', icon: 'close-circle-outline' },
  NOT_ASSESSED: { label: 'Not assessed', tone: 'neutral', icon: 'minus-circle-outline' },
  NOT_STARTED: { label: 'Not started', tone: 'neutral', icon: 'circle-outline' },
  // Clinic connections, codes and referrals between clinics
  ACTIVE: { label: 'Active', tone: 'success', icon: 'link-variant' },
  ENDED: { label: 'Ended', tone: 'neutral', icon: 'link-variant-off' },
  ACCEPTED: { label: 'Accepted', tone: 'success', icon: 'check-circle-outline' },
  DECLINED: { label: 'Declined', tone: 'neutral', icon: 'close-circle-outline' },
  REVOKED: { label: 'Cancelled', tone: 'neutral', icon: 'cancel' },
  EXPIRED: { label: 'Expired', tone: 'neutral', icon: 'timer-sand-complete' },
  VERIFIED_BY_CLINIC: { label: 'Guardian verified', tone: 'success', icon: 'shield-check' },
  SELF_DECLARED: { label: 'Guardian self-declared', tone: 'neutral', icon: 'account-check-outline' },
  // Staff memberships and staff codes
  PENDING_APPROVAL: { label: 'Waiting for approval', tone: 'warning', icon: 'account-clock-outline' },
  SUSPENDED: { label: 'Suspended', tone: 'danger', icon: 'account-cancel-outline' },
  REMOVED: { label: 'Removed', tone: 'neutral', icon: 'account-remove-outline' },
  REJECTED: { label: 'Not approved', tone: 'neutral', icon: 'account-cancel-outline' },
  REDEEMED: { label: 'Used, waiting for approval', tone: 'warning', icon: 'account-clock-outline' },
  APPROVED: { label: 'Approved', tone: 'success', icon: 'account-check-outline' },
  VERIFIED: { label: 'Verified', tone: 'success', icon: 'shield-check' },
  // How much of a record a clinic sees
  FULL: { label: 'Full history', tone: 'info', icon: 'folder-account-outline' },
  REFERRAL: { label: 'Referral only', tone: 'warning', icon: 'folder-key-outline' },
};

export function statusFor(code: string | null | undefined): StatusDef {
  if (!code) return STATUS.NOT_ASSESSED;
  return (
    STATUS[code.toUpperCase()] ?? {
      label: code.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()),
      tone: 'neutral',
      icon: 'information-outline',
    }
  );
}

export function StatusBadge({
  status,
  label,
  tone,
  icon,
}: {
  status?: string | null;
  label?: string;
  tone?: Tone;
  icon?: IconName;
}) {
  const def = statusFor(status);
  const colors = TONES[tone ?? def.tone];
  const text = label ?? def.label;

  return (
    <View
      style={[styles.badge, { backgroundColor: colors.bg }]}
      accessible
      accessibilityLabel={`Status: ${text}`}
    >
      <MaterialCommunityIcons
        name={icon ?? def.icon}
        size={16}
        color={colors.fg}
      />
      <AppText variant="caption" style={{ color: colors.fg, fontWeight: '700' }}>
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xxs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs + 1,
    borderRadius: radius.pill,
  },
});
