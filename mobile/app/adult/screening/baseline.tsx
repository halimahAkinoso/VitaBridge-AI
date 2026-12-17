import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';

import { saveAdultBaseline } from '../../../src/api';
import { useAuth } from '../../../src/auth/AuthContext';
import { draftKey, useDraft } from '../../../src/lib/drafts';
import { errorMessage } from '../../../src/lib/errors';
import { formatDateTime } from '../../../src/lib/format';
import {
  AppText,
  Banner,
  Button,
  Card,
  ChoiceGroup,
  Page,
  ProgressSteps,
  ScreenHeader,
  TextField,
  palette,
  spacing,
} from '../../../src/ui';

type BaselineForm = {
  health_conditions: string[];
  blood_pressure_history: string;
  systolic_bp_mmhg: string;
  diastolic_bp_mmhg: string;
  blood_glucose_mmol_l: string;
  cholesterol_mmol_l: string;
  weight_kg: string;
  sleep_quality: string;
  sleep_hours: string;
  snoring: string;
  physical_activity: string;
  social_engagement: string;
  everyday_function: string;
  mood: string;
  memory_concerns: string;
  family_history: string;
  additional_notes: string;
};

const INITIAL_FORM: BaselineForm = {
  health_conditions: [],
  blood_pressure_history: '',
  systolic_bp_mmhg: '',
  diastolic_bp_mmhg: '',
  blood_glucose_mmol_l: '',
  cholesterol_mmol_l: '',
  weight_kg: '',
  sleep_quality: '',
  sleep_hours: '',
  snoring: '',
  physical_activity: '',
  social_engagement: '',
  everyday_function: '',
  mood: '',
  memory_concerns: '',
  family_history: '',
  additional_notes: '',
};

const HEALTH_CONDITIONS = [
  'Hypertension',
  'Diabetes',
  'High cholesterol',
  'Heart disease',
  'Previous stroke',
  'None of the above',
  'Prefer not to say',
];

const BLOOD_PRESSURE_OPTIONS = [
  'Normal',
  'Sometimes high',
  'Frequently high',
  'Under treatment',
  'Not sure',
  'Prefer not to say',
];

const SLEEP_OPTIONS = [
  'Very good',
  'Good',
  'Fair',
  'Poor',
  'Very poor',
];

const ACTIVITY_OPTIONS = [
  'Very active',
  'Moderately active',
  'Lightly active',
  'Not physically active',
];

const SOCIAL_OPTIONS = [
  'Very often',
  'Often',
  'Sometimes',
  'Rarely',
];

const MOOD_OPTIONS = [
  'Very good',
  'Good',
  'Fair',
  'Low',
  'Prefer not to say',
];

const MEMORY_OPTIONS = [
  'No concerns',
  'Occasional forgetfulness',
  'Frequent forgetfulness',
  'Memory concerns affecting daily activities',
  'Prefer not to say',
];

const SNORING_OPTIONS = [
  'No',
  'Sometimes',
  'Often',
  'Not sure',
  'Prefer not to say',
];

const FUNCTION_OPTIONS = [
  'No change',
  'A little harder',
  'Much harder',
  'Not sure',
  'Prefer not to say',
];

const FAMILY_HISTORY_OPTIONS = [
  'Yes',
  'No',
  'Not sure',
  'Prefer not to say',
];

const choices = (options: string[]) => options.map((option) => ({ value: option, label: option }));

type Field = keyof BaselineForm;
type Errors = Partial<Record<Field, string>>;

/** Required single-choice questions, by step. */
const REQUIRED: { key: Field; label: string; step: number }[] = [
  { key: 'blood_pressure_history', label: 'Blood pressure history', step: 0 },
  { key: 'sleep_quality', label: 'Sleep quality', step: 2 },
  { key: 'physical_activity', label: 'Physical activity', step: 2 },
  { key: 'social_engagement', label: 'Social engagement', step: 2 },
  { key: 'mood', label: 'Mood', step: 3 },
  { key: 'memory_concerns', label: 'Memory concerns', step: 3 },
];

/** Optional numbers: blank is fine, otherwise they must be in range. */
const NUMBERS: { key: Field; label: string; min: number; max: number; step: number }[] = [
  { key: 'systolic_bp_mmhg', label: 'Systolic blood pressure', min: 50, max: 300, step: 1 },
  { key: 'diastolic_bp_mmhg', label: 'Diastolic blood pressure', min: 30, max: 200, step: 1 },
  { key: 'blood_glucose_mmol_l', label: 'Blood glucose', min: 0, max: 60, step: 1 },
  { key: 'cholesterol_mmol_l', label: 'Cholesterol', min: 0, max: 60, step: 1 },
  { key: 'weight_kg', label: 'Weight', min: 1, max: 500, step: 1 },
  { key: 'sleep_hours', label: 'Sleep duration', min: 0, max: 24, step: 2 },
];

const STEPS = ['Health history', 'Recent measurements', 'Lifestyle and wellbeing', 'Mood and memory', 'Review'];
const REVIEW_STEP = STEPS.length - 1;

/** Labels for the review step, in the order the questions are asked. */
const REVIEW_LABELS: [Field, string][] = [
  ['health_conditions', 'Diagnosed conditions'],
  ['blood_pressure_history', 'Blood pressure history'],
  ['systolic_bp_mmhg', 'Systolic blood pressure (mmHg)'],
  ['diastolic_bp_mmhg', 'Diastolic blood pressure (mmHg)'],
  ['blood_glucose_mmol_l', 'Blood glucose (mmol/L)'],
  ['cholesterol_mmol_l', 'Total cholesterol (mmol/L)'],
  ['weight_kg', 'Weight (kg)'],
  ['sleep_quality', 'Sleep quality'],
  ['sleep_hours', 'Usual sleep (hours)'],
  ['snoring', 'Snoring or breathing pauses'],
  ['physical_activity', 'Physical activity'],
  ['social_engagement', 'Social engagement'],
  ['everyday_function', 'Everyday activities'],
  ['mood', 'Mood'],
  ['memory_concerns', 'Memory concerns'],
  ['family_history', 'Family history'],
  ['additional_notes', 'Additional information'],
];

function validateStep(form: BaselineForm, step: number): Errors {
  const errors: Errors = {};
  const steps = step === REVIEW_STEP ? [0, 1, 2, 3] : [step];
  if (steps.includes(0) && form.health_conditions.length === 0) {
    errors.health_conditions = 'Select a health history option or Prefer not to say.';
  }
  for (const field of REQUIRED) {
    if (steps.includes(field.step) && !String(form[field.key]).trim()) {
      errors[field.key] = `Please answer: ${field.label.toLowerCase()}.`;
    }
  }
  for (const field of NUMBERS) {
    if (!steps.includes(field.step)) continue;
    const value = String(form[field.key]).trim();
    if (!value) continue;
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < field.min || parsed > field.max) {
      errors[field.key] = `Enter a ${field.label.toLowerCase()} between ${field.min} and ${field.max}, or leave it blank.`;
    }
  }
  return errors;
}

/** Earliest step holding an error, so the user is taken straight to it. */
function firstStepWithError(errors: Errors): number {
  const steps = Object.keys(errors).map((key) => {
    if (key === 'health_conditions') return 0;
    return (REQUIRED.find((f) => f.key === key) ?? NUMBERS.find((f) => f.key === key))?.step ?? 0;
  });
  return Math.min(...steps);
}

type BaselineDraft = { form: BaselineForm; step: number };

export default function AdultBaselineScreen() {
  const [form, setForm] = useState<BaselineForm>(INITIAL_FORM);
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [resumeHandled, setResumeHandled] = useState(false);
  const savingRef = useRef(false);

  // Save and resume: unfinished answers stay on this device (secure storage)
  // and are sent only when the user saves.
  const { user } = useAuth();
  const draftValue = useMemo<BaselineDraft>(() => ({ form, step }), [form, step]);
  const touched = JSON.stringify(form) !== JSON.stringify(INITIAL_FORM);
  const draft = useDraft<BaselineDraft>(
    user ? draftKey(user.id, 'adult-baseline') : null,
    draftValue,
    !completed && touched
  );
  const canResume = !resumeHandled && !completed && !touched && draft.ready && !!draft.restored;

  const clearFeedback = (field?: Field) => {
    setSaveError('');
    if (field) setErrors(({ [field]: _removed, ...rest }) => rest);
  };

  const updateField = (field: Field, value: string) => {
    clearFeedback(field);
    setForm((previous) => ({ ...previous, [field]: value }));
  };

  const toggleCondition = (condition: string) => {
    clearFeedback('health_conditions');
    setForm((previous) => {
      let updated = [...previous.health_conditions];

      if (
        condition === 'None of the above' ||
        condition === 'Prefer not to say'
      ) {
        updated = updated.includes(condition) ? [] : [condition];
      } else {
        updated = updated.filter(
          (item) =>
            item !== 'None of the above' &&
            item !== 'Prefer not to say'
        );

        updated = updated.includes(condition)
          ? updated.filter((item) => item !== condition)
          : [...updated, condition];
      }

      return {
        ...previous,
        health_conditions: updated,
      };
    });
  };

  const goTo = (next: number) => {
    setStep(next);
    setSaveError('');
  };

  const next = () => {
    const found = validateStep(form, step);
    setErrors(found);
    if (Object.keys(found).length) return;
    goTo(step + 1);
  };

  const handleSave = async () => {
    if (savingRef.current || completed) return;
    const found = validateStep(form, REVIEW_STEP);
    setErrors(found);
    if (Object.keys(found).length) {
      goTo(firstStepWithError(found));
      return;
    }

    const optionalNumber = (value: string) => (value.trim() ? Number(value) : undefined);
    const trimmed = Object.fromEntries(
      Object.entries(form).map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value])
    ) as BaselineForm;

    try {
      savingRef.current = true;
      setSaving(true);
      setSaveError('');
      // Field names match the FastAPI AdultBaselineRequest exactly.
      await saveAdultBaseline({
        ...trimmed,
        systolic_bp_mmhg: optionalNumber(trimmed.systolic_bp_mmhg),
        diastolic_bp_mmhg: optionalNumber(trimmed.diastolic_bp_mmhg),
        blood_glucose_mmol_l: optionalNumber(trimmed.blood_glucose_mmol_l),
        cholesterol_mmol_l: optionalNumber(trimmed.cholesterol_mmol_l),
        weight_kg: optionalNumber(trimmed.weight_kg),
        sleep_hours: optionalNumber(trimmed.sleep_hours),
      });
      setCompleted(true);
      await draft.discard();
      // Move on only after the server has saved the assessment.
      router.replace('/adult/screening/hearing-vision');
    } catch (error) {
      setSaveError(
        errorMessage(error, 'Unable to save your assessment. Please check your connection and try again.')
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const numberField = (key: Field, label: string, hint?: string) => (
    <TextField
      label={label}
      hint={hint ?? 'Optional.'}
      value={form[key] as string}
      onChangeText={(value) => updateField(key, value)}
      keyboardType="decimal-pad"
      error={errors[key]}
    />
  );

  const choice = (key: Field, label: string, options: string[]) => (
    <ChoiceGroup
      label={label}
      choices={choices(options)}
      value={form[key] as string}
      onChange={(value) => updateField(key, value as string)}
      error={errors[key]}
    />
  );

  const errorCount = Object.keys(errors).length;

  return (
    <Page
      header={
        <ScreenHeader
          title="Health baseline assessment"
          subtitle="Adult brain health screening"
          fallbackHref="/adult/dashboard"
          onBack={step > 0 ? () => goTo(step - 1) : undefined}
        />
      }
    >
      <ProgressSteps current={step + 1} total={STEPS.length} label={`Step ${step + 1} of ${STEPS.length}: ${STEPS[step]}`} />

      {step === 0 ? (
        <AppText tone="muted">
          Tell us about your general health, lifestyle and wellbeing. This information helps
          establish your baseline for preventive brain health awareness. It takes about five minutes.
        </AppText>
      ) : null}

      {canResume ? (
        <Banner
          tone="info"
          title="Continue where you left off?"
          action={
            <View style={{ flexDirection: 'row', gap: spacing.xs, flexWrap: 'wrap' }}>
              <Button
                label="Continue"
                fullWidth={false}
                onPress={() => {
                  setForm({ ...INITIAL_FORM, ...draft.restored!.value.form });
                  setStep(draft.restored!.value.step ?? 0);
                  setResumeHandled(true);
                }}
              />
              <Button
                label="Start again"
                variant="ghost"
                fullWidth={false}
                onPress={() => {
                  draft.discard();
                  setResumeHandled(true);
                }}
              />
            </View>
          }
        >
          {`You have unsaved answers from ${formatDateTime(draft.restored!.savedAt)}. They are stored only on this device.`}
        </Banner>
      ) : null}

      {step === 0 ? (
        <Card>
          <AppText variant="heading" accessibilityRole="header">Health history</AppText>
          <ChoiceGroup
            label="Have you been diagnosed with any of these conditions?"
            choices={choices(HEALTH_CONDITIONS)}
            value={form.health_conditions}
            onChange={(value) => {
              // ChoiceGroup reports the whole set; apply the one item that changed
              // so "None" and "Prefer not to say" stay exclusive.
              const nextSet = value as string[];
              const changed =
                nextSet.find((item) => !form.health_conditions.includes(item)) ??
                form.health_conditions.find((item) => !nextSet.includes(item));
              if (changed) toggleCondition(changed);
            }}
            multiple
            error={errors.health_conditions}
          />
          <AppText variant="caption" tone="muted">
            Select all that apply, or choose None of the above or Prefer not to say.
          </AppText>
          {choice('blood_pressure_history', 'How would you describe your blood pressure history?', BLOOD_PRESSURE_OPTIONS)}
        </Card>
      ) : null}

      {step === 1 ? (
        <Card>
          <AppText variant="heading" accessibilityRole="header">Recent measurements (optional)</AppText>
          <AppText tone="muted">
            Enter a value only if you know it. These are stored as self-reported measurements and
            are not interpreted as a result. You can skip this step.
          </AppText>
          {numberField('systolic_bp_mmhg', 'Systolic blood pressure (mmHg)', 'The top number, for example 120. Optional.')}
          {numberField('diastolic_bp_mmhg', 'Diastolic blood pressure (mmHg)', 'The bottom number, for example 80. Optional.')}
          {numberField('blood_glucose_mmol_l', 'Blood glucose (mmol/L)')}
          {numberField('cholesterol_mmol_l', 'Total cholesterol (mmol/L)')}
          {numberField('weight_kg', 'Weight (kg)')}
        </Card>
      ) : null}

      {step === 2 ? (
        <Card>
          <AppText variant="heading" accessibilityRole="header">Lifestyle and wellbeing</AppText>
          {choice('sleep_quality', 'How would you describe your sleep quality?', SLEEP_OPTIONS)}
          {numberField('sleep_hours', 'About how many hours do you usually sleep?')}
          {choice('snoring', 'Do you snore, or has anyone mentioned pauses in your breathing during sleep? (optional)', SNORING_OPTIONS)}
          {choice('physical_activity', 'How would you describe your physical activity?', ACTIVITY_OPTIONS)}
          {choice('social_engagement', 'How often do you engage socially with family, friends or your community?', SOCIAL_OPTIONS)}
          {choice('everyday_function', 'Have everyday activities become more difficult than usual? (optional)', FUNCTION_OPTIONS)}
        </Card>
      ) : null}

      {step === 3 ? (
        <Card>
          <AppText variant="heading" accessibilityRole="header">Mood and memory</AppText>
          {choice('mood', 'How would you describe your general mood recently?', MOOD_OPTIONS)}
          {choice('memory_concerns', 'Have you noticed any changes or concerns about your memory?', MEMORY_OPTIONS)}
          {choice('family_history', 'Is there a known family history of memory or brain health conditions? (optional)', FAMILY_HISTORY_OPTIONS)}
          <TextField
            label="Anything else you would like us to know?"
            hint="Optional. Up to 1,000 characters."
            value={form.additional_notes}
            onChangeText={(value) => updateField('additional_notes', value)}
            multiline
            maxLength={1000}
          />
        </Card>
      ) : null}

      {step === REVIEW_STEP ? (
        <Card>
          <AppText variant="heading" accessibilityRole="header">Check your answers</AppText>
          {REVIEW_LABELS.map(([key, label]) => {
            const raw = form[key];
            const value = Array.isArray(raw) ? raw.join(', ') : raw.trim();
            return (
              <View
                key={key}
                style={{ gap: 2, paddingBottom: spacing.xs, borderBottomWidth: 1, borderBottomColor: palette.border }}
              >
                <AppText tone="muted">{label}</AppText>
                <AppText variant="bodyStrong">{value || 'Not provided'}</AppText>
              </View>
            );
          })}
          <Button label="Change answers" icon="pencil-outline" variant="ghost" onPress={() => goTo(0)} />
        </Card>
      ) : null}

      {step === REVIEW_STEP ? (
        <Banner tone="info" title="Important information">
          This assessment collects self-reported health and lifestyle information. It does not
          diagnose a medical condition or determine cognitive ability. Your responses should be
          discussed with a qualified healthcare professional where appropriate.
        </Banner>
      ) : null}

      {errorCount ? (
        <Banner tone="danger">
          {errorCount === 1 ? 'One answer needs attention above.' : `${errorCount} answers need attention above.`}
        </Banner>
      ) : null}
      {saveError ? <Banner tone="danger">{saveError}</Banner> : null}

      <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
        {step > 0 ? (
          <View style={{ flex: 1, minWidth: 140 }}>
            <Button label="Previous" icon="arrow-left" variant="secondary" disabled={saving} onPress={() => goTo(step - 1)} />
          </View>
        ) : null}
        <View style={{ flex: 1, minWidth: 140 }}>
          {step < REVIEW_STEP ? (
            <Button
              label={step === 1 && !NUMBERS.some((f) => f.step === 1 && String(form[f.key]).trim()) ? 'Skip' : 'Continue'}
              icon="arrow-right"
              iconPosition="right"
              onPress={next}
            />
          ) : (
            <Button
              label="Save and continue"
              icon="content-save-check-outline"
              loading={saving}
              loadingLabel="Saving…"
              onPress={handleSave}
            />
          )}
        </View>
      </View>

      {draft.lastSaved && touched && !completed ? (
        <AppText variant="caption" tone="muted" align="center">
          {`Progress kept on this device · ${formatDateTime(draft.lastSaved)}`}
        </AppText>
      ) : null}
    </Page>
  );
}
