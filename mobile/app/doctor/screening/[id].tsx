import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { getDoctorScreening, reviewChildScreening } from '../../../src/api';
import { errorMessage } from '../../../src/lib/errors';
import { formatDate } from '../../../src/lib/format';
import { formatAge } from '../../../src/lib/validation';
import {
  AppText,
  Banner,
  Button,
  Card,
  ChoiceGroup,
  ConfirmDialog,
  ErrorState,
  LoadingState,
  Page,
  ScreenHeader,
  Section,
  StatusBadge,
  TextField,
  palette,
  spacing,
} from '../../../src/ui';

type Decision = 'MONITOR' | 'FOLLOW_UP' | 'REFER';
type Risk = 'NOT_ASSESSED' | 'FOLLOW_UP_RECOMMENDED' | 'URGENT_REVIEW';

function readable(key: string) {
  return key.replace(/[_-]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

function AnswerList({ answers }: { answers: Record<string, unknown> }) {
  const entries = Object.entries(answers ?? {});
  if (!entries.length) return <AppText tone="muted">No answers recorded.</AppText>;
  return (
    <View style={styles.answers}>
      {entries.map(([key, value]) => (
        <View key={key} style={styles.answer}>
          <AppText variant="caption" tone="muted">
            {readable(key)}
          </AppText>
          <AppText variant="bodyStrong">
            {typeof value === 'object' ? JSON.stringify(value) : String(value)}
          </AppText>
        </View>
      ))}
    </View>
  );
}

export default function ScreeningReview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const screeningId = Number(id);
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['doctor-screening', screeningId],
    queryFn: async () => (await getDoctorScreening(screeningId)).data,
    enabled: Number.isFinite(screeningId),
  });

  const [decision, setDecision] = useState<Decision | undefined>();
  const [risk, setRisk] = useState<Risk>('NOT_ASSESSED');
  const [note, setNote] = useState('');
  const [nextAction, setNextAction] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);

  const save = useMutation({
    mutationFn: async () =>
      (
        await reviewChildScreening(screeningId, {
          decision: decision!,
          risk,
          clinician_note: note.trim(),
          next_action: nextAction.trim(),
          referral_specialty: decision === 'REFER' ? specialty.trim() : undefined,
        })
      ).data,
    onSuccess: () => {
      setConfirming(false);
      queryClient.invalidateQueries({ queryKey: ['doctor-screening', screeningId] });
      queryClient.invalidateQueries({ queryKey: ['review-queue'] });
      queryClient.invalidateQueries({ queryKey: ['doctor-dashboard'] });
    },
    onError: () => setConfirming(false),
  });

  const validate = () => {
    const next: Record<string, string> = {};
    if (!decision) next.decision = 'Choose an outcome.';
    if (note.trim().length < 3) next.note = 'Add a short professional note.';
    if (nextAction.trim().length < 3) next.nextAction = 'Describe the next step.';
    if (decision === 'REFER' && specialty.trim().length < 2) {
      next.specialty = 'Enter the referral specialty.';
    }
    setErrors(next);
    if (!Object.keys(next).length) setConfirming(true);
  };

  const header = (
    <ScreenHeader
      title="Review observation"
      subtitle={`Record #${id}`}
      fallbackHref="/doctor/queue"
    />
  );

  if (query.isLoading) {
    return (
      <Page header={header}>
        <LoadingState label="Loading submission…" />
      </Page>
    );
  }
  if (query.isError || !query.data) {
    return (
      <Page header={header}>
        <ErrorState message={errorMessage(query.error)} onRetry={query.refetch} />
      </Page>
    );
  }

  const { person, screening, history = [], referrals = [] } = query.data;
  const raw = screening.raw_answers ?? {};
  const answers = raw.answers ?? raw;

  return (
    <Page header={header}>
      <Card>
        <AppText variant="heading">{person.name}</AppText>
        <AppText tone="muted">
          {screening.visit_no != null ? `Age at submission: ${formatAge(screening.visit_no)}` : ''}
          {person.sex ? ` · ${person.sex}` : ''}
        </AppText>
        <AppText variant="caption" tone="muted">
          Submitted {formatDate(screening.created_at)}
          {raw.instrument_name ? ` · ${raw.instrument_name} ${raw.instrument_version ?? ''}` : ''}
        </AppText>
        <View style={{ marginTop: spacing.sm }}>
          <StatusBadge status={screening.clinician_reviewed ? 'REVIEWED' : 'PENDING_REVIEW'} />
        </View>
      </Card>

      <Section title="Caregiver responses">
        <Card>
          <AnswerList answers={answers} />
          {raw.notes ? (
            <View style={styles.notes}>
              <AppText variant="caption" tone="muted">
                Caregiver notes
              </AppText>
              <AppText>{raw.notes}</AppText>
            </View>
          ) : null}
        </Card>
      </Section>

      <Section title="Previous records">
        {history.length === 0 && referrals.length === 0 ? (
          <AppText tone="muted">No earlier submissions or referrals.</AppText>
        ) : (
          <Card>
            {history.map((item: any) => (
              <View key={`h-${item.id}`} style={styles.historyRow}>
                <AppText variant="caption">
                  {formatDate(item.created_at)}
                  {item.age_months != null ? ` · ${formatAge(item.age_months)}` : ''}
                </AppText>
                <StatusBadge status={item.clinician_reviewed ? item.risk : 'PENDING_REVIEW'} />
              </View>
            ))}
            {referrals.map((item: any) => (
              <View key={`r-${item.id}`} style={styles.historyRow}>
                <AppText variant="caption">
                  Referral: {item.specialty} · {formatDate(item.created_at)}
                </AppText>
                <StatusBadge status={item.status} />
              </View>
            ))}
          </Card>
        )}
        <Button
          label="Refer to another clinic"
          variant="secondary"
          icon="swap-horizontal"
          onPress={() =>
            router.push(
              `/doctor/refer?personId=${person.id}&name=${encodeURIComponent(person.name)}`
            )
          }
        />
      </Section>

      {screening.clinician_reviewed ? (
        <Banner tone="success" title="Review recorded">
          {screening.ai_summary ?? 'This observation has been reviewed.'}
          {'\n'}Next step: {screening.next_action}
        </Banner>
      ) : (
        <Section title="Your review">
          <Card>
            <View style={styles.form}>
              <ChoiceGroup
                label="Outcome"
                value={decision}
                onChange={(v) => setDecision(v as Decision)}
                error={errors.decision}
                choices={[
                  { value: 'MONITOR', label: 'Continue routine monitoring' },
                  { value: 'FOLLOW_UP', label: 'Follow-up recommended' },
                  { value: 'REFER', label: 'Refer to a specialist' },
                ]}
              />
              <ChoiceGroup
                label="Professional concern level"
                value={risk}
                onChange={(v) => setRisk(v as Risk)}
                choices={[
                  { value: 'NOT_ASSESSED', label: 'Not assessed' },
                  { value: 'FOLLOW_UP_RECOMMENDED', label: 'Follow-up recommended' },
                  { value: 'URGENT_REVIEW', label: 'Urgent review' },
                ]}
              />
              {decision === 'REFER' ? (
                <TextField
                  label="Referral specialty"
                  value={specialty}
                  onChangeText={setSpecialty}
                  required
                  error={errors.specialty}
                />
              ) : null}
              <TextField
                label="Professional note"
                hint="Visible to the family as your review summary."
                value={note}
                onChangeText={setNote}
                multiline
                maxLength={2000}
                required
                error={errors.note}
              />
              <TextField
                label="Next step for the family"
                value={nextAction}
                onChangeText={setNextAction}
                maxLength={255}
                required
                error={errors.nextAction}
              />
              {save.isError ? <Banner tone="danger">{errorMessage(save.error)}</Banner> : null}
              <Button label="Save review" onPress={validate} testID="save-review" />
            </View>
          </Card>
        </Section>
      )}

      {save.isSuccess ? (
        <Button
          label="Back to review queue"
          variant="secondary"
          onPress={() => router.replace('/doctor/queue')}
        />
      ) : null}

      <ConfirmDialog
        visible={confirming}
        title="Save this review?"
        message="Reviews cannot be edited after saving. Your name and the time will be recorded in the audit trail."
        confirmLabel="Save review"
        loading={save.isPending}
        onConfirm={() => save.mutate()}
        onCancel={() => setConfirming(false)}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  answers: { gap: spacing.sm },
  answer: {
    paddingBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  notes: { marginTop: spacing.md, gap: 2 },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  form: { gap: spacing.lg },
});
