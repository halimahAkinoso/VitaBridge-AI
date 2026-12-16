import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';

import { getClinicReferrals, getClinics, getDoctorDashboard } from '../../src/api';
import { DashboardTopBar } from '../../src/features/DashboardTopBar';
import { errorMessage } from '../../src/lib/errors';
import { auditActionLabel, formatDateTime } from '../../src/lib/format';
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
import { SafeAreaView } from 'react-native';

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

export default function DoctorDashboard() {
  const query = useQuery({
    queryKey: ['doctor-dashboard'],
    queryFn: async () => (await getDoctorDashboard()).data,
  });
  const clinics = useQuery({
    queryKey: ['clinics'],
    queryFn: async () => (await getClinics()).data.clinics,
  });
  const incoming = useQuery({
    queryKey: ['clinic-referrals', 'incoming', 'pending'],
    queryFn: async () => (await getClinicReferrals('incoming')).data.count,
  });
  const stats: Stats | undefined = query.data?.stats;
  const clinicNames = (clinics.data ?? []).map((c) => c.name).join(', ');
  const activity: Activity[] = query.data?.recent_activity ?? [];

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl refreshing={query.isRefetching} onRefresh={query.refetch} />
        }
      >
        <View style={styles.column}>
          <DashboardTopBar subtitle="Professional review" />

          {clinics.data && clinics.data.length === 0 ? (
            <Banner tone="warning" title="You are not in a clinic yet">
              You can see a patient's records only through a clinic you belong to. Ask your
              clinic administrator or a platform administrator to add you.
            </Banner>
          ) : clinicNames ? (
            <AppText tone="muted">Your clinics: {clinicNames}</AppText>
          ) : null}

          {query.isLoading ? (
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

              <Section title="Clinics">
                <ActionCard
                  icon="hospital-building"
                  title="Clinic patients"
                  description="Register patients, invite existing ones, verify guardians and manage codes"
                  onPress={() => router.push('/doctor/clinics')}
                />
                <ActionCard
                  icon="swap-horizontal"
                  title="Referrals between clinics"
                  description={
                    incoming.data
                      ? `${incoming.data} incoming referral${incoming.data === 1 ? '' : 's'} waiting for a decision`
                      : 'Refer patients to another clinic and respond to referrals'
                  }
                  onPress={() => router.push('/doctor/clinic-referrals')}
                />
              </Section>

              <Section title="Recent activity">
                {activity.length === 0 ? (
                  <AppText tone="muted">No review activity recorded yet.</AppText>
                ) : (
                  <Card>
                    {activity.map((item, index) => (
                      <View
                        key={item.id}
                        style={[styles.activity, index > 0 && styles.divider]}
                      >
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
