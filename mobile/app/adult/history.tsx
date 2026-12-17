import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { getAdultScreeningHistory } from '../../src/api';
import { errorMessage } from '../../src/lib/errors';
import { formatDateTime } from '../../src/lib/format';
import {
  AppText,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  Page,
  ScreenHeader,
  StatusBadge,
  palette,
  spacing,
} from '../../src/ui';

type AdultAssessment = {
  id: string;
  assessment: string;
  title: string;
  completed_at?: string | null;
  responses: Record<string, unknown>;
  status?: string | null;
  clinical_score_generated?: boolean;
};

type HistoryResponse = {
  person_name: string;
  assessment_count: number;
  assessments: AdultAssessment[];
};

const RESPONSE_LABELS: Record<string, string> = {
  health_conditions: 'Health history',
  blood_pressure_history: 'Blood pressure',
  systolic_bp_mmhg: 'Systolic blood pressure (mmHg)',
  diastolic_bp_mmhg: 'Diastolic blood pressure (mmHg)',
  blood_glucose_mmol_l: 'Blood glucose (mmol/L)',
  cholesterol_mmol_l: 'Total cholesterol (mmol/L)',
  weight_kg: 'Weight (kg)',
  sleep_quality: 'Sleep quality',
  sleep_hours: 'Sleep duration (hours)',
  snoring: 'Snoring or breathing pauses',
  physical_activity: 'Physical activity',
  social_engagement: 'Social engagement',
  everyday_function: 'Everyday activities',
  mood: 'Mood',
  memory_concerns: 'Memory concerns',
  family_history: 'Family history',
  additional_notes: 'Additional information',
  hearing_difficulty: 'Difficulty hearing conversations',
  hearing_environment: 'Difficulty hearing in background noise',
  hearing_aid: 'Hearing support',
  vision_difficulty: 'Difficulty seeing clearly',
  vision_reading: 'Difficulty reading',
  vision_support: 'Vision support',
  mood_score: 'Mood check-in (1–5)',
};

function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === '') {
    return 'Not provided';
  }
  if (Array.isArray(value)) {
    return value.length ? value.join(', ') : 'None selected';
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return String(value);
}

export default function AdultScreeningHistory() {
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadHistory = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const response = await getAdultScreeningHistory();
      setData(response.data);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to load your screening history. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadHistory();
    }, [loadHistory])
  );

  return (
    <Page
      header={
        <ScreenHeader
          title="Screening history"
          subtitle="Adult brain health records"
          fallbackHref="/adult/dashboard"
        />
      }
    >
      <Card tone="tinted">
        <AppText variant="heading">
          {data?.person_name ? `${data.person_name}'s records` : 'Your assessments'}
        </AppText>
        <AppText>
          Saved baseline and hearing and vision responses appear here. These records support
          awareness and are not a diagnosis.
        </AppText>
        {data ? (
          <AppText variant="bodyStrong" tone="primary">
            {`${data.assessment_count} assessment${data.assessment_count === 1 ? '' : 's'} recorded`}
          </AppText>
        ) : null}
      </Card>

      {loading && !data ? (
        <LoadingState label="Loading screening history…" />
      ) : error ? (
        <ErrorState title="Unable to load history" message={error} onRetry={loadHistory} />
      ) : !data || data.assessments.length === 0 ? (
        <EmptyState
          icon="clipboard-text-outline"
          title="No saved assessments yet"
          message="Your completed health baseline and hearing and vision responses will appear here."
          action={<Button label="Start an assessment" onPress={() => router.push('/adult/screening')} />}
        />
      ) : (
        data.assessments.map((assessment) => (
          <Card key={assessment.id}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}>
              <MaterialCommunityIcons name="clipboard-check-outline" size={26} color={palette.primary} />
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="bodyStrong" accessibilityRole="header">
                  {assessment.title}
                </AppText>
                <AppText variant="caption" tone="muted">
                  {assessment.completed_at
                    ? formatDateTime(assessment.completed_at)
                    : 'Completion date not recorded'}
                </AppText>
              </View>
            </View>
            <StatusBadge status={assessment.status || 'COMPLETED'} />

            {Object.entries(assessment.responses).map(([key, value]) => (
              <View
                key={key}
                style={{ gap: 2, paddingBottom: spacing.xs, borderBottomWidth: 1, borderBottomColor: palette.border }}
              >
                <AppText tone="muted">{RESPONSE_LABELS[key] || key.replace(/_/g, ' ')}</AppText>
                <AppText variant="bodyStrong">{formatValue(value)}</AppText>
              </View>
            ))}

            <AppText variant="caption" tone="muted">
              This record is informational and does not provide a clinical score or diagnosis.
            </AppText>
          </Card>
        ))
      )}

      {!error && data ? (
        <Button label="Refresh" icon="refresh" variant="ghost" loading={loading} onPress={loadHistory} />
      ) : null}
      <Button
        label="Return to dashboard"
        variant="secondary"
        onPress={() => router.replace('/adult/dashboard')}
      />
    </Page>
  );
}
