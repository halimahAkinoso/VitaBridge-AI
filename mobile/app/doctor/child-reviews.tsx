import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { getChildClinicianQueue, reviewChildScreening } from '../../src/api';
import { errorMessage } from '../../src/lib/errors';
import { formatDate } from '../../src/lib/format';
import {
  ActionCard,
  AppText,
  Banner,
  Button,
  Card,
  ChoiceGroup,
  EmptyState,
  ErrorState,
  LoadingState,
  Page,
  ScreenHeader,
  StatusBadge,
  TextField,
  palette,
  spacing,
} from '../../src/ui';

type RecordItem = {
  id: number;
  person_name: string;
  age_months: number;
  status: string;
  risk: string;
  raw_answers?: {
    answers?: Record<string, string>;
    notes?: string;
    instrument_name?: string;
  };
  clinician_reviewed: boolean;
  created_at?: string;
};

type Decision = 'MONITOR' | 'FOLLOW_UP' | 'REFER';
type Risk = 'NOT_ASSESSED' | 'FOLLOW_UP_RECOMMENDED' | 'URGENT_REVIEW';

const DEFAULT_NEXT_ACTION = 'Continue routine developmental monitoring.';

const DECISIONS = [
  { value: 'MONITOR', label: 'Monitor', description: 'Continue routine developmental monitoring.' },
  { value: 'FOLLOW_UP', label: 'Follow up', description: 'Arrange a follow-up check.' },
  { value: 'REFER', label: 'Refer', description: 'Record a referral to a specialty.' },
];

const RISKS = [
  { value: 'NOT_ASSESSED', label: 'Not assessed' },
  { value: 'FOLLOW_UP_RECOMMENDED', label: 'Follow-up recommended' },
  { value: 'URGENT_REVIEW', label: 'Urgent review' },
];

export default function ChildReviewsScreen() {
  const [records, setRecords] = useState<RecordItem[]>([]);
  const [selected, setSelected] = useState<RecordItem | null>(null);
  const [decision, setDecision] = useState<Decision>('MONITOR');
  const [risk, setRisk] = useState<Risk>('NOT_ASSESSED');
  const [note, setNote] = useState('');
  const [nextAction, setNextAction] = useState(DEFAULT_NEXT_ACTION);
  const [specialty, setSpecialty] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState('');

  const loadQueue = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const response = await getChildClinicianQueue();
      setRecords(response.data?.queue || []);
    } catch (e) {
      setError(errorMessage(e, 'Unable to load review queue.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadQueue();
    }, [loadQueue])
  );

  const open = (item: RecordItem) => {
    setSelected(item);
    setDecision('MONITOR');
    setRisk('NOT_ASSESSED');
    setNote('');
    setSpecialty('');
    setNextAction(DEFAULT_NEXT_ACTION);
    setErrors({});
    setSaveError('');
    setSaved('');
  };

  const submitReview = async () => {
    if (!selected) return;
    const next: Record<string, string> = {};
    if (note.trim().length < 3) next.note = 'Enter the clinician note (at least 3 characters).';
    if (nextAction.trim().length < 3) next.nextAction = 'Enter the recommended next action.';
    if (decision === 'REFER' && !specialty.trim()) next.specialty = 'Enter the referral specialty.';
    setErrors(next);
    setSaveError('');
    if (Object.keys(next).length) return;

    try {
      setSaving(true);
      await reviewChildScreening(selected.id, {
        decision,
        clinician_note: note.trim(),
        next_action: nextAction.trim(),
        risk,
        ...(decision === 'REFER' ? { referral_specialty: specialty.trim() } : {}),
      });
      setSaved(`Review recorded for ${selected.person_name}.`);
      setSelected(null);
      await loadQueue();
    } catch (e) {
      setSaveError(errorMessage(e, 'Unable to save the review. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  const header = (
    <ScreenHeader
      title="Child screening reviews"
      subtitle="Caregiver observations"
      fallbackHref="/doctor/dashboard"
      onBack={selected ? () => setSelected(null) : undefined}
    />
  );

  if (selected) {
    const answers = Object.entries(selected.raw_answers?.answers || {});
    return (
      <Page header={header}>
        <Card>
          <AppText variant="heading" accessibilityRole="header">
            {selected.person_name}
          </AppText>
          <AppText tone="muted">
            {`Age ${selected.age_months} months`}
            {selected.created_at ? ` · Submitted ${formatDate(selected.created_at)}` : ''}
          </AppText>
          <StatusBadge status={selected.status} />
        </Card>

        <Card>
          <AppText variant="heading" accessibilityRole="header">
            Caregiver responses
          </AppText>
          {selected.raw_answers?.instrument_name ? (
            <AppText variant="caption" tone="muted">
              {selected.raw_answers.instrument_name}
            </AppText>
          ) : null}
          {answers.length === 0 ? <AppText tone="muted">No responses were recorded.</AppText> : null}
          {answers.map(([key, value]) => (
            <View
              key={key}
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                gap: spacing.xs,
                paddingBottom: spacing.xs,
                borderBottomWidth: 1,
                borderBottomColor: palette.border,
              }}
            >
              <AppText tone="muted" style={{ flex: 1, minWidth: 160 }}>
                {key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())}
              </AppText>
              <AppText variant="bodyStrong">{value}</AppText>
            </View>
          ))}
          {selected.raw_answers?.notes ? (
            <View style={{ gap: spacing.xxs }}>
              <AppText variant="label" tone="muted">
                Additional observations
              </AppText>
              <AppText>{selected.raw_answers.notes}</AppText>
            </View>
          ) : null}
        </Card>

        <Card>
          <AppText variant="heading" accessibilityRole="header">
            Clinician decision
          </AppText>
          <ChoiceGroup
            label="Decision"
            choices={DECISIONS}
            value={decision}
            onChange={(value) => setDecision(value as Decision)}
          />
          <ChoiceGroup
            label="Review category"
            choices={RISKS}
            value={risk}
            onChange={(value) => setRisk(value as Risk)}
          />
          {decision === 'REFER' ? (
            <TextField
              label="Referral specialty"
              required
              hint="For example, Paediatrics."
              value={specialty}
              onChangeText={setSpecialty}
              error={errors.specialty}
            />
          ) : null}
          <TextField
            label="Clinician note"
            required
            multiline
            value={note}
            onChangeText={setNote}
            error={errors.note}
          />
          <TextField
            label="Recommended next action"
            required
            multiline
            value={nextAction}
            onChangeText={setNextAction}
            error={errors.nextAction}
          />
          {saveError ? <Banner tone="danger">{saveError}</Banner> : null}
          <Button
            label="Save clinician review"
            icon="content-save-check-outline"
            loading={saving}
            loadingLabel="Saving review…"
            onPress={submitReview}
          />
          <Button label="Back to queue" variant="ghost" onPress={() => setSelected(null)} />
        </Card>
      </Page>
    );
  }

  return (
    <Page header={header}>
      <AppText tone="muted">
        Review caregiver observations and record a professional follow-up.
      </AppText>
      {saved ? <Banner tone="success">{saved}</Banner> : null}

      {loading && records.length === 0 ? (
        <LoadingState label="Loading child review queue…" />
      ) : error ? (
        <ErrorState message={error} onRetry={loadQueue} />
      ) : records.length === 0 ? (
        <EmptyState
          icon="clipboard-check-outline"
          title="No child screenings to review"
          message="Submitted caregiver observations will appear here."
        />
      ) : (
        <>
          <AppText variant="heading" accessibilityRole="header">
            {`Review queue (${records.length})`}
          </AppText>
          {records.map((item) => (
            <ActionCard
              key={item.id}
              icon="human-child"
              title={item.person_name}
              description={`${item.age_months} months${item.created_at ? ` · ${formatDate(item.created_at)}` : ''}`}
              meta={<StatusBadge status={item.status} />}
              accessibilityHint="Opens the screening for review"
              onPress={() => open(item)}
            />
          ))}
        </>
      )}

      {!error ? (
        <Button
          label="Refresh queue"
          icon="refresh"
          variant="ghost"
          loading={loading && records.length > 0}
          onPress={loadQueue}
        />
      ) : null}
    </Page>
  );
}
