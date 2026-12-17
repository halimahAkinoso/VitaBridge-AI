import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';

import { getAdultClinicianQueue, submitAdultClinicalReview } from '../../src/api';
import { errorMessage } from '../../src/lib/errors';
import { formatDate } from '../../src/lib/format';
import {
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
  radius,
  spacing,
} from '../../src/ui';

type AdultCase = {
  pending_review?: boolean;
  person_id: number;
  name: string;
  dob?: string | null;
  language?: string | null;
  baseline: Record<string, unknown>;
  hearing_vision: {
    responses?: Record<string, string>;
  };
  latest_review?: {
    decision: string;
    risk: string;
    next_action: string;
    created_at?: string | null;
  } | null;
};

const DECISIONS = [
  { value: 'WATCH', label: 'Watch', description: 'Continue monitoring.' },
  { value: 'ACT', label: 'Act', description: 'A specific preventive action is recommended.' },
  { value: 'REFER', label: 'Refer', description: 'Record a referral to a specialty.' },
];
const RISK_LEVELS = [
  { value: 'NOT_ASSESSED', label: 'Not assessed' },
  { value: 'LOW', label: 'Low' },
  { value: 'MODERATE', label: 'Moderate' },
  { value: 'ELEVATED', label: 'Elevated' },
];

type Decision = 'WATCH' | 'ACT' | 'REFER';
type Risk = 'NOT_ASSESSED' | 'LOW' | 'MODERATE' | 'ELEVATED';

function responseSummary(value: unknown): string {
  if (value === undefined || value === null || value === '') return 'Not recorded';
  return Array.isArray(value) ? value.join(', ') : String(value);
}

function readable(key: string): string {
  return key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: spacing.xs,
        paddingBottom: spacing.xs,
        borderBottomWidth: 1,
        borderBottomColor: palette.border,
      }}
    >
      <AppText tone="muted" style={{ flex: 1, minWidth: 150 }}>
        {label}
      </AppText>
      <AppText variant="bodyStrong" style={{ flexShrink: 1 }}>
        {value}
      </AppText>
    </View>
  );
}

export default function AdultClinicalReviewsScreen() {
  const { person: personParam } = useLocalSearchParams<{ person?: string }>();
  const [cases, setCases] = useState<AdultCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [decision, setDecision] = useState<Decision>('WATCH');
  const [risk, setRisk] = useState<Risk>('NOT_ASSESSED');
  const [note, setNote] = useState('');
  const [nextAction, setNextAction] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState('');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');
      const { data } = await getAdultClinicianQueue();
      setCases(data.adults || []);
      const requested = Number(personParam);
      if (requested && (data.adults || []).some((c: AdultCase) => c.person_id === requested)) {
        setExpandedId(requested);
      }
    } catch (requestError) {
      setLoadError(
        errorMessage(requestError, 'Unable to load adult reviews. Check clinician access and try again.')
      );
    } finally {
      setLoading(false);
    }
  }, [personParam]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const openReview = (personId: number) => {
    setExpandedId(expandedId === personId ? null : personId);
    setDecision('WATCH');
    setRisk('NOT_ASSESSED');
    setNote('');
    setNextAction('');
    setSpecialty('');
    setErrors({});
    setSaveError('');
    setSaved('');
  };

  const submitReview = async (item: AdultCase) => {
    if (saving) return;
    const next: Record<string, string> = {};
    if (note.trim().length < 3) next.note = 'Enter a review note (at least 3 characters).';
    if (nextAction.trim().length < 3) next.nextAction = 'Enter a clear next action.';
    if (decision === 'REFER' && specialty.trim().length < 2) {
      next.specialty = 'Enter the specialty for this clinician-directed referral.';
    }
    setErrors(next);
    setSaveError('');
    if (Object.keys(next).length) return;

    try {
      setSaving(true);
      await submitAdultClinicalReview(item.person_id, {
        decision,
        risk,
        note: note.trim(),
        next_action: nextAction.trim(),
        ...(decision === 'REFER' ? { referral_specialty: specialty.trim() } : {}),
      });
      setSaved(`Review saved for ${item.name}.${decision === 'REFER' ? ' A referral was recorded from your decision.' : ''}`);
      setExpandedId(null);
      await load();
    } catch (requestError) {
      setSaveError(errorMessage(requestError, 'Unable to save this review. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  const pending = cases.filter((c) => c.pending_review !== false).length;

  return (
    <Page
      header={
        <ScreenHeader
          title="Adult assessments"
          subtitle="Self-reported baseline and hearing & vision"
          fallbackHref="/doctor/dashboard"
        />
      }
    >
      <AppText tone="muted">
        Review self-reported context and document a clinician-directed next step. VitaBridge does
        not calculate cognitive scores or risk levels.
      </AppText>

      {saved ? <Banner tone="success">{saved}</Banner> : null}

      {loading && cases.length === 0 ? (
        <LoadingState label="Loading adult assessments…" />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={load} />
      ) : cases.length === 0 ? (
        <EmptyState
          icon="clipboard-check-outline"
          title="No adult assessments to review"
          message="Submitted adult baseline and hearing and vision responses will appear here."
        />
      ) : (
        <>
          <AppText variant="heading" accessibilityRole="header">
            {pending ? `${pending} waiting for review` : 'All assessments reviewed'}
          </AppText>
          {cases.map((item) => {
            const baseline = item.baseline || {};
            const sensory = item.hearing_vision?.responses || {};
            const expanded = expandedId === item.person_id;
            return (
              <Card key={item.person_id}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  <View
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: radius.pill,
                      backgroundColor: palette.primarySoft,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <AppText variant="bodyStrong" tone="primary">
                      {item.name.trim()[0]?.toUpperCase() ?? '?'}
                    </AppText>
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <AppText variant="heading">{item.name}</AppText>
                    <AppText variant="caption" tone="muted">
                      {`Preferred language: ${item.language === 'ar' ? 'Arabic' : 'English'}`}
                    </AppText>
                  </View>
                </View>
                <StatusBadge status={item.pending_review === false ? 'REVIEWED' : 'PENDING_REVIEW'} />

                <AppText variant="label" tone="primary" accessibilityRole="header">
                  Health and wellbeing baseline
                </AppText>
                <Detail label="Conditions" value={responseSummary(baseline.health_conditions)} />
                <Detail label="Blood pressure history" value={responseSummary(baseline.blood_pressure_history)} />
                <Detail
                  label="Sleep"
                  value={`${responseSummary(baseline.sleep_quality)}${baseline.sleep_hours ? `, ${baseline.sleep_hours} hours` : ''}`}
                />
                <Detail label="Mood" value={responseSummary(baseline.mood)} />
                <Detail label="Memory concerns" value={responseSummary(baseline.memory_concerns)} />
                <Detail label="Everyday activities" value={responseSummary(baseline.everyday_function)} />

                <AppText variant="label" tone="primary" accessibilityRole="header">
                  Hearing and vision responses
                </AppText>
                {Object.keys(sensory).length ? (
                  Object.entries(sensory).map(([key, value]) => (
                    <Detail key={key} label={readable(key)} value={String(value)} />
                  ))
                ) : (
                  <AppText tone="muted">Not recorded</AppText>
                )}

                {item.latest_review ? (
                  <Card tone="tinted">
                    <AppText variant="label" tone="primary">
                      {`Latest clinician review${item.latest_review.created_at ? ` · ${formatDate(item.latest_review.created_at)}` : ''}`}
                    </AppText>
                    <Detail label="Decision" value={readable(item.latest_review.decision.toLowerCase())} />
                    <Detail label="Clinician-assigned level" value={readable(item.latest_review.risk.toLowerCase())} />
                    <AppText>{item.latest_review.next_action}</AppText>
                  </Card>
                ) : null}

                <Button
                  label={expanded ? 'Close review form' : 'Record clinician review'}
                  icon={expanded ? 'close' : 'clipboard-edit-outline'}
                  variant={expanded ? 'ghost' : 'primary'}
                  onPress={() => openReview(item.person_id)}
                />

                {expanded ? (
                  <View style={{ gap: spacing.md }}>
                    <ChoiceGroup
                      label="Clinician-entered result status"
                      choices={DECISIONS}
                      value={decision}
                      onChange={(value) => setDecision(value as Decision)}
                    />
                    <ChoiceGroup
                      label="Clinician-assigned risk level"
                      choices={RISK_LEVELS}
                      value={risk}
                      onChange={(value) => setRisk(value as Risk)}
                      horizontal
                    />
                    {decision === 'REFER' ? (
                      <TextField
                        label="Referral specialty"
                        required
                        value={specialty}
                        onChangeText={setSpecialty}
                        error={errors.specialty}
                      />
                    ) : null}
                    <TextField
                      label="Clinician review note"
                      required
                      multiline
                      maxLength={2000}
                      value={note}
                      onChangeText={setNote}
                      error={errors.note}
                    />
                    <TextField
                      label="Recommended next action"
                      required
                      multiline
                      maxLength={255}
                      value={nextAction}
                      onChangeText={setNextAction}
                      error={errors.nextAction}
                    />
                    <AppText variant="caption" tone="muted">
                      These decisions and risk labels are clinician-entered, not AI-generated.
                    </AppText>
                    {saveError ? <Banner tone="danger">{saveError}</Banner> : null}
                    <Button
                      label="Save review"
                      icon="content-save-check-outline"
                      loading={saving}
                      loadingLabel="Saving review…"
                      onPress={() => submitReview(item)}
                    />
                  </View>
                ) : null}
              </Card>
            );
          })}
        </>
      )}
    </Page>
  );
}
