import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import {
  getAdultProfile,
  getAdultScreeningHistory,
  getCurrentUser,
  getPreventionOverview,
} from '../../src/api';
import { useAuth } from '../../src/auth/AuthContext';
import { DashboardTopBar } from '../../src/features/DashboardTopBar';
import {
  Activity,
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
  ErrorState,
  LoadingState,
  Page,
  Section,
  StatusBadge,
  TileGrid,
  palette,
  radius,
  spacing,
  tints,
} from '../../src/ui';

type Profile = {
  id?: number;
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

const ACTIVITY_ICONS: Record<string, Activity['icon']> = {
  adult_health_assessment: 'clipboard-check-outline',
  adult_hearing_vision: 'ear-hearing',
  daily_checkin: 'weather-sunset-up',
  adult_clinical_review: 'stethoscope',
};

function initials(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export default function AdultDashboard() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<Profile>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [journey, setJourney] = useState<PreventionOverview | null>(null);
  const [journeyError, setJourneyError] = useState('');
  const [activity, setActivity] = useState<Activity[]>([]);
  const notifications = useNotifications(profile.id);

  const load = useCallback(async () => {
    setError('');
    const [profileResult, userResult, journeyResult, historyResult] = await Promise.all([
      getAdultProfile().catch(() => null),
      getCurrentUser().catch(() => null),
      getPreventionOverview().catch((err) => {
        setJourneyError(errorMessage(err, 'Unable to load your prevention plan.'));
        return null;
      }),
      getAdultScreeningHistory().catch(() => null),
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
      id: typeof adultProfile?.id === 'number' ? adultProfile.id : undefined,
      name: pickName(adultProfile, currentUser, user?.name || ''),
      dob: adultProfile?.dob || adultProfile?.date_of_birth || '',
      sex: adultProfile?.sex || '',
      nationality: adultProfile?.nationality || '',
    });
    const assessments: AnyRecord[] = historyResult?.data?.assessments ?? [];
    setActivity(
      assessments.map((a) => ({
        id: a.id,
        title: a.title,
        date: a.completed_at,
        status: a.status || 'COMPLETED',
        icon: ACTIVITY_ICONS[a.assessment] ?? 'clipboard-check-outline',
      }))
    );
    if (!profileResult && !userResult) setError('Unable to load your profile. Please try again.');
    setLoading(false);
  }, [user?.name]);

  // Reload on every visit so statuses are current after finishing a step.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );
  // refetch() ignores `enabled`, so only refresh once the profile id is known;
  // the first fetch happens on its own when the id arrives.
  const refetchNotifications = notifications.refetch;
  useFocusEffect(
    useCallback(() => {
      if (profile.id) refetchNotifications();
    }, [profile.id, refetchNotifications])
  );

  const go = (path: string) => router.push(path as never);
  const baselineDone = journey?.assessment_status?.baseline === 'completed';
  const hearingDone = journey?.assessment_status?.hearing_vision === 'completed';
  const profileDone = Boolean(profile.name && profile.dob && profile.sex);
  const review = journey?.latest_clinician_review;
  const checkedIn = Boolean(journey?.today_check_in);

  const header = (
    <DashboardTopBar
      asHeader
      subtitle="Adult brain health"
      notificationCount={notifications.data?.length}
      onNotifications={profile.id ? () => openNotifications(profile.id) : undefined}
    />
  );

  if (loading) {
    return (
      <Page header={header}>
        <LoadingState label="Preparing your dashboard…" />
      </Page>
    );
  }

  return (
    <Page header={header}>
      {error ? <ErrorState message={error} onRetry={load} /> : null}

      {/* Daily wellbeing: the friendliest first step of the day. */}
      <Card style={{ backgroundColor: tints.mint.bg, borderColor: palette.mint }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <View style={{ flex: 1, gap: spacing.xxs }}>
            <AppText variant="overline" tone="primary">
              DAILY WELLBEING
            </AppText>
            <AppText variant="title" accessibilityRole="header">
              How are you feeling today?
            </AppText>
            <AppText tone="muted">
              {checkedIn
                ? 'Today is recorded. You can update your sleep and mood.'
                : 'A private 30-second check-in on sleep and mood.'}
            </AppText>
          </View>
          <View
            style={{
              width: 72,
              height: 72,
              borderRadius: radius.pill,
              backgroundColor: palette.surface,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: 6,
              borderColor: palette.mint,
            }}
          >
            <MaterialCommunityIcons
              name={checkedIn ? 'emoticon-happy-outline' : 'weather-sunset-up'}
              size={34}
              color={palette.primary}
            />
          </View>
        </View>
        <Button
          label={checkedIn ? 'Update check-in' : 'Check in'}
          icon={checkedIn ? 'pencil-outline' : 'check'}
          fullWidth={false}
          onPress={() => go('/adult/check-in')}
        />
      </Card>

      {/* Profile */}
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <View
            style={{
              width: 56,
              height: 56,
              borderRadius: radius.pill,
              backgroundColor: palette.primary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {profile.name ? (
              <AppText variant="heading" tone="inverse">
                {initials(profile.name)}
              </AppText>
            ) : (
              <MaterialCommunityIcons name="account" size={30} color={palette.textOnPrimary} />
            )}
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="overline" tone="muted">
              MY PROFILE
            </AppText>
            <AppText variant="heading">{profile.name || 'Complete your profile'}</AppText>
            <AppText variant="caption" tone="muted">
              {[profile.sex || 'Personal profile', profile.nationality].filter(Boolean).join(' · ')}
            </AppText>
          </View>
        </View>
        <Button label="Edit profile" icon="pencil-outline" variant="secondary" fullWidth={false} onPress={() => go('/adult/profile')} />
      </Card>

      {/* Next best action */}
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

      <ScreeningProgress
        steps={[
          { label: 'Your profile', done: profileDone, onPress: () => go('/adult/profile') },
          {
            label: 'Baseline brain health assessment',
            done: baselineDone,
            note: baselineDone ? 'Saved · you can update it any time' : 'About 5 minutes',
            onPress: () => go('/adult/screening'),
          },
          {
            label: 'Hearing and vision',
            done: hearingDone,
            note: hearingDone ? 'Saved' : 'A few short questions',
            onPress: () => go('/adult/screening/hearing-vision'),
          },
        ]}
      />
      <Card tone="tinted">
        <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }}>
          <MaterialCommunityIcons name="lock-outline" size={22} color={palette.primary} />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="bodyStrong">Cognitive screening</AppText>
            <AppText variant="caption" tone="muted">
              {journey?.cognitive_screening.message ||
                'An approved instrument, permissions, and clinical authorisation are required before cognitive screening can be enabled.'}
            </AppText>
          </View>
        </View>
      </Card>

      <Section title="What would you like to do?">
        <TileGrid
          items={[
            { icon: 'file-document-outline', title: 'Results', caption: 'Clinician-recorded', tint: 'sky', onPress: () => go('/adult/results') },
            { icon: 'target', title: 'My plan', caption: 'One next step', tint: 'sage', onPress: () => go('/adult/plan') },
            { icon: 'history', title: 'History', caption: 'Saved assessments', tint: 'sand', onPress: () => go('/adult/history') },
            { icon: 'hospital-building', title: 'Clinics', caption: 'Who can see records', tint: 'mint', onPress: () => go('/clinics') },
            { icon: 'card-account-details-outline', title: 'Health passport', caption: 'Family overview', tint: 'peach', onPress: () => go('/passport') },
            { icon: 'account-arrow-right-outline', title: 'Referrals', caption: 'Follow-up progress', tint: 'rose', onPress: () => go('/screening/referrals') },
          ]}
        />
      </Section>

      <UpcomingFollowUps items={notifications.data ?? []} loading={notifications.isLoading && !!profile.id} />

      <RecentActivity
        items={activity}
        onViewAll={() => go('/adult/history')}
        emptyMessage="Your saved assessments will appear here."
      />

      <NuraCard prompt="Questions about your results, next step or brain-healthy habits? Nura can explain in plain language." />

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
