import React, { useCallback } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { getScreeningHistory } from '../../src/api';
import { DashboardTopBar } from '../../src/features/DashboardTopBar';
import {
  ChildSwitcher,
  GuardianStatus,
  childAgeLabel,
  useChildren,
} from '../../src/features/children';
import {
  NuraCard,
  RecentActivity,
  ScreeningProgress,
  UpcomingFollowUps,
  openNotifications,
  useNotifications,
} from '../../src/features/home';
import { errorMessage } from '../../src/lib/errors';
import {
  AppText,
  Banner,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  Page,
  Section,
  TileGrid,
  palette,
  radius,
  spacing,
  tints,
} from '../../src/ui';

type HistoryRecord = {
  id: number;
  status?: string;
  clinician_reviewed?: boolean;
  created_at?: string | null;
};

export default function ParentDashboard() {
  const { children, selected, select, isLoading, isError, error, refetch } = useChildren();
  const notifications = useNotifications(selected?.id);
  const history = useQuery({
    queryKey: ['child-history', selected?.id ?? null],
    queryFn: async () => (await getScreeningHistory(selected!.id)).data?.history as HistoryRecord[],
    enabled: Boolean(selected),
  });

  useFocusEffect(
    useCallback(() => {
      refetch();
      if (selected) {
        notifications.refetch();
        history.refetch();
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [refetch, selected?.id])
  );

  const go = (path: string) => router.push(path as never);
  const childQuery = selected ? `?childId=${selected.id}` : '';
  const records = history.data ?? [];
  const reviewed = records.some((r) => r.clinician_reviewed);

  const header = (
    <DashboardTopBar
      asHeader
      subtitle="Child development"
      notificationCount={notifications.data?.length}
      onNotifications={selected ? () => openNotifications(selected.id) : undefined}
    />
  );

  if (isLoading) {
    return (
      <Page header={header}>
        <LoadingState label="Loading your children's profiles…" />
      </Page>
    );
  }
  if (isError) {
    return (
      <Page header={header}>
        <ErrorState message={errorMessage(error)} onRetry={() => refetch()} />
      </Page>
    );
  }
  if (!selected) {
    return (
      <Page header={header}>
        <EmptyState
          icon="baby-face-outline"
          title="Add your child's profile"
          message="Create a profile to start recording development observations."
          action={<Button label="Add a child" icon="plus" onPress={() => go('/child/profile')} />}
        />
      </Page>
    );
  }

  const age = childAgeLabel(selected);

  return (
    <Page header={header}>
      {children.length > 1 ? (
        <Section title="Your children" description="Choose a child. Everything below is for that child.">
          <ChildSwitcher children={children} selectedId={selected.id} onSelect={select} />
        </Section>
      ) : null}

      {/* Child profile */}
      <Card style={{ backgroundColor: tints.mint.bg, borderColor: palette.mint }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <View
            style={{
              width: 64,
              height: 64,
              borderRadius: radius.pill,
              backgroundColor: palette.surface,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <MaterialCommunityIcons name="baby-face-outline" size={36} color={palette.primary} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="overline" tone="primary">
              CHILD PROFILE
            </AppText>
            <AppText variant="title" accessibilityRole="header">
              {selected.name}
            </AppText>
            {age ? <AppText tone="muted">{age}</AppText> : null}
          </View>
        </View>
        <View style={{ gap: spacing.xs }}>
          <GuardianStatus child={selected} />
          <AppText variant="caption" tone="muted">
            {selected.active_clinic_count === 0
              ? 'Not linked to a clinic'
              : selected.active_clinic_count === 1
                ? 'Linked to 1 clinic'
                : `Linked to ${selected.active_clinic_count} clinics`}
          </AppText>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          <Button
            label="Edit profile"
            variant="secondary"
            icon="pencil-outline"
            fullWidth={false}
            onPress={() => go(`/child/profile${childQuery}`)}
          />
          <Button
            label="Add another child"
            variant="ghost"
            icon="plus"
            fullWidth={false}
            onPress={() => go('/child/profile?mode=add')}
          />
        </View>
      </Card>

      <ScreeningProgress
        title={`${selected.name}'s screening progress`}
        steps={[
          { label: 'Child profile', done: true, note: 'Saved' },
          {
            label: 'Development observation',
            done: records.length > 0,
            note: records.length
              ? `${records.length} saved`
              : 'About 5 minutes · answers are kept as you go',
            onPress: () => go('/screening/instruments'),
          },
          {
            label: 'Professional review',
            done: reviewed,
            note: reviewed
              ? 'Reviewed by a healthcare professional'
              : records.length
                ? 'Waiting for review'
                : 'After your first observation',
          },
        ]}
      />

      <Section title="What would you like to do?">
        <TileGrid
          items={[
            { icon: 'clipboard-edit-outline', title: 'New observation', caption: 'Age-appropriate questions', tint: 'mint', onPress: () => go('/screening/instruments') },
            { icon: 'clipboard-text-clock-outline', title: 'History', caption: 'Saved observations', tint: 'sand', onPress: () => go(`/screening/history${childQuery}`) },
            { icon: 'account-arrow-right-outline', title: 'Referrals', caption: 'Follow-up progress', tint: 'rose', onPress: () => go('/screening/referrals') },
            { icon: 'hospital-building', title: 'Clinics', caption: 'Who can see records', tint: 'sky', onPress: () => go('/clinics') },
            { icon: 'card-account-details-outline', title: 'Health passport', caption: 'Whole family', tint: 'peach', onPress: () => go('/passport') },
            { icon: 'cog-outline', title: 'Settings', caption: 'Text size, reminders', tint: 'sage', onPress: () => go('/settings') },
          ]}
        />
      </Section>

      <UpcomingFollowUps items={notifications.data ?? []} loading={notifications.isLoading} />

      <RecentActivity
        items={records.map((r) => ({
          id: r.id,
          title: 'Development observation',
          date: r.created_at,
          status: r.clinician_reviewed ? 'REVIEWED' : r.status || 'PENDING_REVIEW',
        }))}
        onViewAll={() => go(`/screening/history${childQuery}`)}
        emptyMessage={`Observations you save for ${selected.name} will appear here.`}
      />

      <NuraCard prompt="Questions about development milestones or what to ask your care team? Nura can explain in plain language." />

      <Banner tone="info">
        Observations are shared with healthcare professionals for review. VitaBridge does not
        diagnose any condition.
      </Banner>
    </Page>
  );
}
