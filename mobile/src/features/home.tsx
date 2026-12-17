/**
 * Building blocks shared by the adult and child home screens: reminders and
 * follow-ups from the notifications endpoint, recent activity, screening
 * progress and quick access to Nura. Everything shown comes from saved
 * records; nothing here calculates a score or risk.
 */
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { getNotifications } from '../api';
import { formatDate } from '../lib/format';
import {
  AppText,
  Button,
  Card,
  ProgressSteps,
  StatusBadge,
  palette,
  radius,
  spacing,
  tints,
  Tint,
  TOUCH_TARGET,
} from '../ui';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

export type HomeNotification = {
  id: string;
  title: string;
  body: string;
  action?: string;
};

/** Open referrals come back with ids like "referral-12". */
export const isFollowUp = (item: HomeNotification) => item.id.startsWith('referral-');

export function notificationsQueryKey(personId: number | null | undefined) {
  return ['notifications', personId ?? null] as const;
}

export function useNotifications(personId: number | null | undefined) {
  return useQuery({
    queryKey: notificationsQueryKey(personId),
    queryFn: async () =>
      ((await getNotifications(personId as number)).data?.notifications ?? []) as HomeNotification[],
    enabled: typeof personId === 'number' && personId > 0,
  });
}

export function openNotifications(personId: number | null | undefined) {
  if (!personId) return;
  router.push(`/notifications?personId=${personId}` as never);
}

function SectionHeader({ title, action }: { title: string; action?: { label: string; onPress: () => void } }) {
  return (
    <View style={styles.sectionHeader}>
      <AppText variant="heading" accessibilityRole="header" style={{ flex: 1 }}>
        {title}
      </AppText>
      {action ? (
        <Pressable
          onPress={action.onPress}
          accessibilityRole="link"
          hitSlop={8}
          style={({ pressed }) => [styles.link, pressed && { opacity: 0.6 }]}
        >
          <AppText variant="label" tone="primary">
            {action.label}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

function Row({
  icon,
  tint = 'mint',
  title,
  detail,
  right,
  onPress,
}: {
  icon: IconName;
  tint?: Tint;
  title: string;
  detail?: string;
  right?: React.ReactNode;
  onPress?: () => void;
}) {
  const colors = tints[tint];
  const body = (
    <>
      <View style={[styles.rowIcon, { backgroundColor: colors.bg }]}>
        <MaterialCommunityIcons name={icon} size={22} color={colors.fg} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="bodyStrong">{title}</AppText>
        {detail ? (
          <AppText variant="caption" tone="muted">
            {detail}
          </AppText>
        ) : null}
      </View>
      {right}
      {onPress ? <MaterialCommunityIcons name="chevron-right" size={22} color={palette.textMuted} /> : null}
    </>
  );
  if (!onPress) return <View style={styles.row}>{body}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[title, detail].filter(Boolean).join('. ')}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      {body}
    </Pressable>
  );
}

/** Open referrals and other follow-up, from the notifications endpoint. */
export function UpcomingFollowUps({ items, loading }: { items: HomeNotification[]; loading?: boolean }) {
  const followUps = items.filter(isFollowUp);
  return (
    <View style={styles.section}>
      <SectionHeader
        title="Upcoming follow-ups"
        action={followUps.length ? { label: 'View all', onPress: () => router.push('/screening/referrals') } : undefined}
      />
      <Card style={{ backgroundColor: tints.peach.bg, borderColor: tints.peach.bg }}>
        {loading ? (
          <AppText tone="muted">Checking for follow-ups…</AppText>
        ) : followUps.length ? (
          followUps.slice(0, 3).map((item) => (
            <Row
              key={item.id}
              icon="calendar-account-outline"
              tint="peach"
              title={item.title}
              detail={item.body}
              onPress={() => router.push((item.action || '/screening/referrals') as never)}
            />
          ))
        ) : (
          <Row
            icon="calendar-check-outline"
            tint="peach"
            title="No follow-ups right now"
            detail="If a healthcare professional records a referral, it will appear here."
          />
        )}
      </Card>
    </View>
  );
}

export type Activity = {
  id: string | number;
  title: string;
  date?: string | null;
  status?: string | null;
  icon?: IconName;
};

export function RecentActivity({
  items,
  onViewAll,
  emptyMessage,
}: {
  items: Activity[];
  onViewAll: () => void;
  emptyMessage: string;
}) {
  return (
    <View style={styles.section}>
      <SectionHeader title="Recent activity" action={items.length ? { label: 'View all', onPress: onViewAll } : undefined} />
      <Card>
        {items.length ? (
          items.slice(0, 3).map((item) => (
            <Row
              key={item.id}
              icon={item.icon ?? 'clipboard-check-outline'}
              title={item.title}
              detail={item.date ? formatDate(item.date) : undefined}
              right={item.status ? <StatusBadge status={item.status} /> : undefined}
            />
          ))
        ) : (
          <AppText tone="muted">{emptyMessage}</AppText>
        )}
      </Card>
    </View>
  );
}

export function ScreeningProgress({
  steps,
  title = 'Screening progress',
}: {
  steps: { label: string; done: boolean; onPress?: () => void; note?: string }[];
  title?: string;
}) {
  const done = steps.filter((s) => s.done).length;
  return (
    <Card>
      <AppText variant="heading" accessibilityRole="header">
        {title}
      </AppText>
      <ProgressSteps current={done} total={steps.length} label={`${done} of ${steps.length} steps complete`} />
      {steps.map((step) => (
        <Row
          key={step.label}
          icon={step.done ? 'check-circle' : 'circle-outline'}
          tint={step.done ? 'sage' : 'sand'}
          title={step.label}
          detail={step.note ?? (step.done ? 'Saved' : 'Not started')}
          onPress={step.onPress}
        />
      ))}
    </Card>
  );
}

export function NuraCard({ prompt }: { prompt: string }) {
  return (
    <View style={[styles.nura]}>
      <View style={styles.nuraIcon}>
        <MaterialCommunityIcons name="robot-happy-outline" size={30} color={palette.primary} />
      </View>
      <View style={{ flex: 1, gap: spacing.xxs }}>
        <AppText variant="heading" tone="inverse">
          Ask Nura
        </AppText>
        <AppText tone="inverse">{prompt}</AppText>
        <AppText variant="caption" tone="inverse" style={{ opacity: 0.85 }}>
          Health education only. Nura does not diagnose.
        </AppText>
        <View style={{ marginTop: spacing.xs }}>
          <Button
            label="Start a chat"
            icon="chat-processing-outline"
            variant="secondary"
            fullWidth={false}
            onPress={() => router.push('/ai-assistant')}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  link: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: TOUCH_TARGET,
    borderRadius: radius.md,
  },
  rowPressed: { backgroundColor: 'rgba(15, 94, 87, 0.06)' },
  rowIcon: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nura: {
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: palette.primary,
  },
  nuraIcon: {
    width: 56,
    height: 56,
    borderRadius: radius.pill,
    backgroundColor: palette.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
