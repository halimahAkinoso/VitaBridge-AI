import React, { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { getScreeningHistory } from '../../src/api';
import { useChildren } from '../../src/features/children';
import { errorMessage } from '../../src/lib/errors';
import { formatDateTime } from '../../src/lib/format';
import { formatAge } from '../../src/lib/validation';
import {
  AppText,
  Banner,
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

type ScreeningRecord = {
  id: number;
  person_id: number;
  kind: string;
  visit_no: number | null;
  age_months: number | null;
  raw_answers?: {
    answers?: Record<string, string>;
    notes?: string | null;
    instrument_name?: string | null;
    instrument_version?: string | null;
  };
  status?: string;
  risk?: string;
  clinician_reviewed?: boolean;
  created_at?: string | null;
};

type HistoryResponse = {
  person_id: number;
  person_name: string;
  screening_count: number;
  history: ScreeningRecord[];
};

const QUESTION_LABELS: Record<string, string> = {
  social_1: 'Does your child show interest in interacting with familiar people?',
  social_2: 'Does your child communicate needs or preferences in a way you can recognise?',
  social_3: 'Does your child participate in everyday activities appropriate to their current abilities?',
  language_1: 'Does your child respond to familiar voices, sounds or communication?',
  language_2: 'Does your child use sounds, gestures or words to communicate?',
  language_3: 'Does your child appear to understand familiar words or simple communication?',
  gross_1: 'Does your child move their body in ways that support their everyday activities?',
  gross_2: 'Does your child show progress in the larger movements they are learning?',
  gross_3: 'Can your child participate in age-appropriate movement and play activities?',
  fine_1: 'Does your child use their hands to explore objects and their surroundings?',
  fine_2: 'Does your child show progress in handling or manipulating everyday objects?',
  fine_3: 'Does your child use hand movements during play or everyday activities?',
};

function ageLabel(months?: number | null): string {
  return months === null || months === undefined ? 'Age not recorded' : formatAge(months);
}

function RecordCard({ record }: { record: ScreeningRecord }) {
  const [expanded, setExpanded] = useState(false);
  const answers = Object.entries(record.raw_answers?.answers || {});

  return (
    <Card>
      <Pressable
        onPress={() => setExpanded((value) => !value)}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityHint={expanded ? 'Hides the recorded responses' : 'Shows the recorded responses'}
        style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, minHeight: 52 }}
      >
        <MaterialCommunityIcons name="clipboard-check-outline" size={26} color={palette.primary} />
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="bodyStrong">Developmental observations</AppText>
          <AppText variant="caption" tone="muted">
            {formatDateTime(record.created_at)}
          </AppText>
          <AppText variant="caption" tone="muted">
            {`Age at submission: ${ageLabel(record.age_months ?? record.visit_no)}`}
          </AppText>
        </View>
        <MaterialCommunityIcons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={26}
          color={palette.textMuted}
        />
      </Pressable>

      <StatusBadge status={record.clinician_reviewed ? 'REVIEWED' : record.status || 'PENDING_REVIEW'} />

      {expanded ? (
        <View style={{ gap: spacing.sm }}>
          <AppText variant="label" tone="primary" accessibilityRole="header">
            Recorded responses
          </AppText>
          {answers.length === 0 ? (
            <AppText tone="muted">No individual responses were included in this record.</AppText>
          ) : (
            answers.map(([key, answer]) => (
              <View
                key={key}
                style={{ gap: 2, paddingBottom: spacing.xs, borderBottomWidth: 1, borderBottomColor: palette.border }}
              >
                <AppText>{QUESTION_LABELS[key] || key.replace(/_/g, ' ')}</AppText>
                <AppText variant="bodyStrong" tone="primary">
                  {answer}
                </AppText>
              </View>
            ))
          )}

          {record.raw_answers?.notes?.trim() ? (
            <View style={{ gap: 2 }}>
              <AppText variant="label" tone="primary">
                Additional observations
              </AppText>
              <AppText>{record.raw_answers.notes}</AppText>
            </View>
          ) : null}

          <Banner tone="info">
            {record.clinician_reviewed
              ? 'This record has been marked as reviewed by a clinician.'
              : 'This record is awaiting review by an authorised healthcare professional.'}
          </Banner>
        </View>
      ) : null}
    </Card>
  );
}

export default function ChildScreeningHistory() {
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // Guardians: the child in the URL, else the child chosen on the dashboard.
  const params = useLocalSearchParams<{ childId?: string }>();
  const { selected } = useChildren();
  const childId = params.childId ? Number(params.childId) : selected?.id ?? null;

  const loadHistory = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const response = await getScreeningHistory(childId);
      setData(response.data);
    } catch (err) {
      setError(errorMessage(err, 'Unable to load screening history. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, [childId]);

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
          subtitle="Child development records"
          fallbackHref="/child/dashboard"
        />
      }
    >
      <Card tone="tinted">
        <AppText variant="heading">Developmental observations</AppText>
        <AppText>
          Review previously submitted caregiver observations. These records are not diagnostic
          assessments and remain subject to professional review.
        </AppText>
        {data ? (
          <AppText variant="bodyStrong" tone="primary">
            {`${data.screening_count} submission${data.screening_count === 1 ? '' : 's'} recorded`}
          </AppText>
        ) : null}
      </Card>

      {loading && !data ? (
        <LoadingState label="Loading screening history…" />
      ) : error ? (
        <ErrorState title="Unable to load history" message={error} onRetry={loadHistory} />
      ) : !data || data.history.length === 0 ? (
        <EmptyState
          icon="clipboard-text-outline"
          title="No submissions yet"
          message="Completed child developmental observation submissions will appear here."
          action={<Button label="Start an observation" onPress={() => router.push('/screening/child')} />}
        />
      ) : (
        <>
          <AppText variant="heading" accessibilityRole="header">
            {data.person_name ? `${data.person_name}'s records` : 'Previous submissions'}
          </AppText>
          {data.history.map((record) => (
            <RecordCard key={record.id} record={record} />
          ))}
        </>
      )}

      {!error && data ? (
        <Button label="Refresh" icon="refresh" variant="ghost" loading={loading} onPress={loadHistory} />
      ) : null}
      <Button
        label="Return to dashboard"
        variant="secondary"
        onPress={() => router.replace('/child/dashboard')}
      />
    </Page>
  );
}
