import React from 'react';
import { RefreshControl, SafeAreaView, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';

import { getClinicReferrals, getDoctorDashboard } from '../../src/api';
import { DashboardTopBar } from '../../src/features/DashboardTopBar';
import { ClinicSwitcher, useStaffClinics } from '../../src/features/clinicContext';
import { errorMessage } from '../../src/lib/errors';
import { auditActionLabel, formatDateTime } from '../../src/lib/format';
import { titleLabel } from '../../src/lib/permissions';
import {
  ActionCard,
  AppText,
  Banner,
  Card,
  ErrorState,
  LoadingState,
  Section,
  CONTENT_MAX_WIDTH,
  palette,
  radius,
  spacing,
} from '../../src/ui';

type Stats = {
  needs_action: number;
  child_pending: number;
  adult_pending: number;
  completed_reviews: number;
  active_referrals: number;
  follow_up_cases: number;
};

type Activity = {
  id: number;
  actor_name: string | null;
  action: string;
  created_at: string | null;
};

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'warning' }) {
  return (
    <View
      style={[styles.stat, tone === 'warning' && value > 0 && styles.statWarn]}
      accessible
      accessibilityLabel={`${label}: ${value}`}
    >
      <AppText variant="title" tone={tone === 'warning' && value > 0 ? 'warning' : 'primary'}>
        {value}
      </AppText>
      <AppText variant="caption" tone="muted">
        {label}
      </AppText>
    </View>
  );
}

/**
 * Home for every clinic staff member. What appears depends on their
 * permissions in the clinic they are working in: front-desk and
 * administrative staff never see the clinical review sections.
 */
export default function DoctorDashboard() {
  const clinics = useStaffClinics();
  const canRecords = clinics.can('records.view');
  const canDecideReferrals = clinics.can('clinic_referrals.decide');
  const canRefer = clinics.can('referrals.create');
  const query = useQuery({
    queryKey: ['doctor-dashboard', clinics.clinicId],
    queryFn: async () => (await getDoctorDashboard()).data,
    enabled: clinics.isSuccess && canRecords,
  });
  const incoming = useQuery({
    queryKey: ['clinic-referrals', 'incoming', 'pending', clinics.clinicId],
    queryFn: async () => (await getClinicReferrals('incoming')).data.count,
    enabled: clinics.isSuccess && (canDecideReferrals || canRecords),
  });
  const stats: Stats | undefined = query.data?.stats;
  const activity: Activity[] = query.data?.recent_activity ?? [];
  const current = clinics.current;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching || clinics.isRefetching}
            onRefresh={() => {
              clinics.refetch();
              if (canRecords) query.refetch();
            }}
          />
        }
      >
        <View style={styles.column}>
          <DashboardTopBar subtitle="Clinic workspace" />

          {clinics.isLoading ? (
            <LoadingState label="Loading your clinics…" />
          ) : clinics.isError ? (
            <ErrorState message={errorMessage(clinics.error)} onRetry={clinics.refetch} />
          ) : clinics.active.length === 0 ? (
            <Banner
              tone={clinics.pending.length ? 'info' : 'warning'}
              title={clinics.pending.length ? 'Waiting for approval' : 'You are not in a clinic yet'}
            >
              {clinics.pending.length
                ? `${clinics.pending.map((c) => c.name).join(', ')} must approve you before you can use the clinic.`
                : 'You can work only through a clinic you belong to. Ask a clinic for a staff code.'}
            </Banner>
          ) : (
            <>
              <ClinicSwitcher />
              {current ? (
                <AppText tone="muted">
                  {current.name}: {titleLabel(current.my_title)}
                  {current.my_specialty ? ` (${current.my_specialty})` : ''}
                </AppText>
              ) : clinics.active.length === 1 ? (
                <AppText tone="muted">
                  {clinics.active[0].name}: {titleLabel(clinics.active[0].my_title)}
                </AppText>
              ) : null}
              {clinics.pending.length ? (
                <Banner tone="info">
                  {`Waiting for approval at ${clinics.pending.map((c) => c.name).join(', ')}.`}
                </Banner>
              ) : null}
            </>
          )}

          {canRecords ? (
            query.isLoading ? (
              <LoadingState label="Loading review overview…" />
            ) : query.isError ? (
              <ErrorState message={errorMessage(query.error)} onRetry={query.refetch} />
            ) : stats ? (
              <>
                <Card>
                  <AppText variant="overline" tone="muted">
                    OVERVIEW
                  </AppText>
                  <View style={styles.stats}>
                    <Stat label="Awaiting review" value={stats.needs_action} tone="warning" />
                    <Stat label="Completed reviews" value={stats.completed_reviews} />
                    <Stat label="Follow-up cases" value={stats.follow_up_cases} />
                    <Stat label="Active referrals" value={stats.active_referrals} />
                  </View>
                </Card>

                <Section title="Review work">
                  <ActionCard
                    icon="clipboard-list-outline"
                    title="Review queue"
                    description={`${stats.child_pending} child and ${stats.adult_pending} adult submissions awaiting review`}
                    onPress={() => router.push('/doctor/queue')}
                    testID="open-queue"
                  />
                  <ActionCard
                    icon="head-heart-outline"
                    title="Adult assessments"
                    description="Review self-reported baseline and hearing & vision"
                    onPress={() => router.push('/doctor/adult-reviews')}
                  />
                  <ActionCard
                    icon="baby-face-outline"
                    title="Child observations"
                    description="Review caregiver developmental observations"
                    onPress={() => router.push('/doctor/child-reviews')}
                  />
                  <ActionCard
                    icon="account-arrow-right-outline"
                    title="Referrals"
                    description="Track and update referral status"
                    onPress={() => router.push('/screening/referrals')}
                  />
                </Section>
              </>
            ) : null
          ) : null}

          {clinics.active.length ? (
            <Section title="Clinic">
              <ActionCard
                icon="hospital-building"
                title="Clinic patients and team"
                description="Patients, codes, guardian checks and staff, as your role allows"
                onPress={() => router.push('/doctor/clinics')}
              />
              {canDecideReferrals || canRefer || canRecords ? (
                <ActionCard
                  icon="swap-horizontal"
                  title="Referrals between clinics"
                  description={
                    incoming.data
                      ? `${incoming.data} incoming referral${incoming.data === 1 ? '' : 's'} waiting for a decision`
                      : 'Referrals sent to and from your clinic'
                  }
                  onPress={() => router.push('/doctor/clinic-referrals')}
                />
              ) : null}
            </Section>
          ) : null}
          <ActionCard
            icon="ticket-outline"
            title="Join a clinic"
            description="Enter a staff code from another clinic. You keep this one account."
            onPress={() => router.push('/doctor/join-clinic')}
          />

          {canRecords && stats ? (
            <>
              <Section title="Recent activity">
                {activity.length === 0 ? (
                  <AppText tone="muted">No review activity recorded yet.</AppText>
                ) : (
                  <Card>
                    {activity.map((item, index) => (
                      <View key={item.id} style={[styles.activity, index > 0 && styles.divider]}>
                        <AppText variant="bodyStrong">{auditActionLabel(item.action)}</AppText>
                        <AppText variant="caption" tone="muted">
                          {item.actor_name ?? 'Unknown'} · {formatDateTime(item.created_at)}
                        </AppText>
                      </View>
                    ))}
                  </Card>
                )}
              </Section>

              <Banner tone="info" title="Professional responsibility">
                VitaBridge does not generate diagnoses, cognitive scores or risk
                classifications. Every review, follow-up and referral is your
                clinical decision and is recorded in the audit trail.
              </Banner>
            </>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.background },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxxl },
  column: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: 'center',
    gap: spacing.lg,
  },
  stats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  stat: {
    flexGrow: 1,
    flexBasis: '45%',
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: palette.primarySoft,
  },
  statWarn: { backgroundColor: palette.warningSoft },
  activity: { paddingVertical: spacing.sm, gap: 2 },
  divider: { borderTopWidth: 1, borderTopColor: palette.border },
});
