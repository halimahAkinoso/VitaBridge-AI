import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import {
  getAdultProfile,
  getCurrentUser,
  getPreventionOverview,
} from '../../src/api';
import { useAuth } from '../../src/auth/AuthContext';
import { DashboardTopBar } from '../../src/features/DashboardTopBar';
import { errorMessage } from '../../src/lib/errors';
import {
  ActionCard,
  AppText,
  Banner,
  Button,
  Card,
  ErrorState,
  LoadingState,
  Page,
  Section,
  StatusBadge,
  spacing,
} from '../../src/ui';

type Profile = {
  name?: string;
  dob?: string;
  sex?: string;
  nationality?: string;
};

type PreventionOverview = {
  next_best_action: {
    title: string;
    detail: string;
    route: string;
  };
  today_check_in: {
    sleep_hours?: number | null;
    mood_score?: number | null;
  } | null;
  prevention_plan: {
    domain: string;
    action: string;
    basis: string;
    status: string;
  }[];
  self_reported_change_observations: {
    measure: string;
    previous_period_average: number;
    recent_period_average: number;
    interpretation: string;
  }[];
  cognitive_screening: {
    available: boolean;
    message: string;
  };
  assessment_status?: {
    baseline: 'completed' | 'not_started';
    hearing_vision: 'completed' | 'not_started';
  };
  latest_clinician_review?: {
    decision: string;
    risk: string;
    recommendation: string;
  } | null;
};

type AnyRecord = Record<string, any>;

/** The backend has returned the profile and user in a few shapes over time. */
function pickName(profile: AnyRecord, currentUser: AnyRecord, fallback: string): string {
  const fromParts = (r: AnyRecord) => [r?.first_name, r?.last_name].filter(Boolean).join(' ');
  const name =
    profile?.full_name || profile?.name || fromParts(profile) ||
    currentUser?.full_name || currentUser?.name || fromParts(currentUser) ||
    fallback;
  // Never use an email address as the person's display name.
  return name && !name.includes('@') ? name.trim() : '';
}

export default function AdultDashboard() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<Profile>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [journey, setJourney] = useState<PreventionOverview | null>(null);
  const [journeyError, setJourneyError] = useState('');

  const load = useCallback(async () => {
    setError('');
    const [profileResult, userResult, journeyResult] = await Promise.all([
      getAdultProfile().catch(() => null),
      getCurrentUser().catch(() => null),
      getPreventionOverview().catch((err) => {
        setJourneyError(errorMessage(err, 'Unable to load your prevention plan.'));
        return null;
      }),
    ]);

    const profileResponse: AnyRecord = profileResult?.data || {};
    const userResponse: AnyRecord = userResult?.data || {};
    setJourney(journeyResult?.data || null);
    if (journeyResult) setJourneyError('');

    const adultProfile =
      profileResponse.profile || profileResponse.data?.profile || profileResponse.data || profileResponse;
    const currentUser =
      userResponse.user || userResponse.profile || userResponse.data?.user ||
      userResponse.data?.profile || userResponse.data || userResponse;

    setProfile({
      name: pickName(adultProfile, currentUser, user?.name || ''),
      dob: adultProfile?.dob || adultProfile?.date_of_birth || '',
      sex: adultProfile?.sex || '',
      nationality: adultProfile?.nationality || '',
    });
    if (!profileResult && !userResult) setError('Unable to load your profile. Please try again.');
    setLoading(false);
  }, [user?.name]);

  // Reload on every visit so statuses are current after finishing a step.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const go = (path: string) => router.push(path as never);
  const baselineDone = journey?.assessment_status?.baseline === 'completed';
  const hearingDone = journey?.assessment_status?.hearing_vision === 'completed';
  const review = journey?.latest_clinician_review;

  if (loading) {
    return (
      <Page header={<DashboardTopBar subtitle="Adult brain health" />}>
        <LoadingState label="Preparing your dashboard…" />
      </Page>
    );
  }

  return (
    <Page header={<DashboardTopBar subtitle="Adult brain health" />}>
      {error ? <ErrorState message={error} onRetry={load} /> : null}

      <Card tone="tinted">
        <AppText variant="overline" tone="primary">
          ADULT BRAIN HEALTH
        </AppText>
        <AppText variant="title" accessibilityRole="header">
          {profile.name ? `Welcome, ${profile.name.split(' ')[0]}` : 'Welcome'}
        </AppText>
        <AppText>
          Take an active step towards understanding and protecting your brain health through early
          awareness and preventive care.
        </AppText>
      </Card>

      <ActionCard
        icon="account-circle-outline"
        title={profile.name || 'Complete your profile'}
        description={[profile.sex || 'Personal profile', profile.nationality].filter(Boolean).join(' · ')}
        accessibilityHint="Opens your profile to view or edit it"
        onPress={() => go('/adult/profile')}
      />

      <Card>
        <AppText variant="overline" tone="primary">
          YOUR NEXT BEST ACTION
        </AppText>
        {journey ? (
          <>
            <AppText variant="heading">{journey.next_best_action.title}</AppText>
            <AppText>{journey.next_best_action.detail}</AppText>
            {review ? (
              <View style={{ gap: spacing.xs }}>
                <StatusBadge status={review.decision} />
                <AppText variant="caption" tone="muted">
                  {review.risk !== 'NOT_ASSESSED'
                    ? `Clinician-recorded level: ${review.risk.replace(/_/g, ' ')}`
                    : 'No risk level was recorded.'}
                </AppText>
              </View>
            ) : null}
            <Button
              label="Take this step"
              icon="arrow-right"
              iconPosition="right"
              onPress={() => go(journey.next_best_action.route)}
            />
          </>
        ) : (
          <>
            <AppText tone="muted">{journeyError || 'Your saved prevention steps are not available.'}</AppText>
            <Button label="Try again" icon="refresh" variant="secondary" onPress={load} />
          </>
        )}
      </Card>

      <ActionCard
        icon="weather-sunset-up"
        title="30-second morning check-in"
        description={
          journey?.today_check_in
            ? 'Today is recorded. You can update your sleep and mood.'
            : 'How did you sleep, and how is your mood today?'
        }
        meta={journey?.today_check_in ? <StatusBadge status="RECORDED" label="Recorded today" /> : undefined}
        onPress={() => go('/adult/check-in')}
      />

      <Section title="Your brain health journey" description="Complete the screening steps at your own pace.">
        <ActionCard
          icon="clipboard-text-outline"
          title="Baseline brain health assessment"
          description={
            baselineDone
              ? 'Saved. You can update it at any time; each update is kept in your history.'
              : 'Begin your baseline health information and preventive assessment.'
          }
          meta={<StatusBadge status={baselineDone ? 'COMPLETED' : 'NOT_STARTED'} />}
          onPress={() => go('/adult/screening')}
        />
        <ActionCard
          icon="ear-hearing"
          title="Hearing and vision screening"
          description={
            hearingDone
              ? 'Saved. You can record it again if anything changes.'
              : 'Complete the hearing and vision checks that help provide context for cognitive screening.'
          }
          meta={<StatusBadge status={hearingDone ? 'COMPLETED' : 'NOT_STARTED'} />}
          onPress={() => go('/adult/screening/hearing-vision')}
        />
        <Card>
          <AppText variant="bodyStrong">Cognitive screening</AppText>
          <AppText tone="muted">
            {journey?.cognitive_screening.message ||
              'An approved instrument, permissions, and clinical authorisation are required before cognitive screening can be enabled.'}
          </AppText>
          <StatusBadge label="Approval pending" tone="neutral" icon="lock-outline" />
        </Card>
        <ActionCard
          icon="file-document-outline"
          title="Results"
          description="See clinician-entered status, risk level, and recommendation when available."
          onPress={() => go('/adult/results')}
        />
        <ActionCard
          icon="target"
          title="One-step plan"
          description="Focus on one next action based on your saved information and clinician review."
          onPress={() => go('/adult/plan')}
        />
      </Section>

      {journey ? (
        <Section
          title="Your prevention plan"
          description="Practical steps across six health domains, based on the information you have chosen to share."
        >
          {journey.prevention_plan.map((item) => (
            <Card key={item.domain}>
              <AppText variant="label" tone="primary">
                {item.domain}
              </AppText>
              <AppText variant="bodyStrong">{item.action}</AppText>
              <AppText variant="caption" tone="muted">
                {item.basis}
              </AppText>
            </Card>
          ))}

          {journey.self_reported_change_observations.length > 0 ? (
            <Card>
              <AppText variant="heading">Your check-in trends</AppText>
              {journey.self_reported_change_observations.map((observation) => (
                <AppText key={observation.measure}>
                  {`${observation.measure}: ${observation.previous_period_average} → ${observation.recent_period_average}`}
                </AppText>
              ))}
              <AppText variant="caption" tone="muted">
                These are descriptive self-reports, not clinical change or risk scores.
              </AppText>
            </Card>
          ) : null}
        </Section>
      ) : null}

      <Section title="Your records and support">
        <ActionCard
          icon="hospital-building"
          title="Clinics"
          description="See which clinics can view your records, accept a clinic's request or enter a clinic code."
          onPress={() => go('/clinics')}
        />
        <ActionCard
          icon="card-account-details-outline"
          title="Family health passport"
          description="See recorded care, available next steps, and follow-up for profiles linked to your account."
          onPress={() => go('/passport')}
        />
        <ActionCard
          icon="history"
          title="Screening history"
          description="Review your previous screening records and follow-up information."
          onPress={() => go('/adult/history')}
        />
        <ActionCard
          icon="account-arrow-right-outline"
          title="Referrals and follow-up"
          description="View referrals and monitor the progress of your recommended follow-up care."
          onPress={() => go('/screening/referrals')}
        />
        <ActionCard
          icon="chat-processing-outline"
          title="Nura prevention guide"
          description="Ask Nura to explain your clinician-entered result or next step."
          onPress={() => go('/ai-assistant')}
        />
      </Section>

      <Banner tone="info" title="Important health information">
        VitaBridge supports preventive awareness and screening. It does not diagnose Alzheimer's
        disease or replace professional medical assessment. Discuss health concerns with a
        qualified healthcare professional.
      </Banner>

      <AppText variant="caption" tone="muted" align="center">
        VitaBridge AI · Protecting Brain Health Earlier
      </AppText>
    </Page>
  );
}
