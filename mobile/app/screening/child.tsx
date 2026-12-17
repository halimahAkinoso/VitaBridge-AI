import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { getProfile, childScreen } from '../../src/api';
import { useChildren } from '../../src/features/children';
import { useAuth } from '../../src/auth/AuthContext';
import { draftKey, useDraft } from '../../src/lib/drafts';
import { errorMessage } from '../../src/lib/errors';
import { formatDateTime } from '../../src/lib/format';
import { ageInMonths, formatAge, parseDateInput } from '../../src/lib/validation';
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
  ProgressSteps,
  ScreenHeader,
  TextField,
  palette,
  radius,
  spacing,
  TOUCH_TARGET,
} from '../../src/ui';

type ChildDraft = {
  answers: Record<string, Answer>;
  observations: string;
  currentDomain: number;
  reviewMode: boolean;
  ageMonths: number | null;
  submissionId: string | null;
};

type ChildProfile = {
  id?: number;
  name?: string;
  date_of_birth?: string;
  profile_type?: string;
};

type Answer = 'Yes' | 'Sometimes' | 'Not yet' | 'Not sure';

type Question = {
  id: string;
  domain: string;
  prompt: string;
};

const OPTIONS: Answer[] = [
  'Yes',
  'Sometimes',
  'Not yet',
  'Not sure',
];

const QUESTIONS: Question[] = [
  {
    id: 'social_1',
    domain: 'Social Language and Self-help',
    prompt: 'Does your child show interest in interacting with familiar people?',
  },
  {
    id: 'social_2',
    domain: 'Social Language and Self-help',
    prompt: 'Does your child communicate needs or preferences in a way you can recognise?',
  },
  {
    id: 'social_3',
    domain: 'Social Language and Self-help',
    prompt: 'Does your child participate in everyday activities appropriate to their current abilities?',
  },
  {
    id: 'language_1',
    domain: 'Expressive and Receptive Language',
    prompt: 'Does your child respond to familiar voices, sounds or communication?',
  },
  {
    id: 'language_2',
    domain: 'Expressive and Receptive Language',
    prompt: 'Does your child use sounds, gestures or words to communicate?',
  },
  {
    id: 'language_3',
    domain: 'Expressive and Receptive Language',
    prompt: 'Does your child appear to understand familiar words or simple communication?',
  },
  {
    id: 'gross_1',
    domain: 'Gross Motor',
    prompt: 'Does your child move their body in ways that support their everyday activities?',
  },
  {
    id: 'gross_2',
    domain: 'Gross Motor',
    prompt: 'Does your child show progress in the larger movements they are learning?',
  },
  {
    id: 'gross_3',
    domain: 'Gross Motor',
    prompt: 'Can your child participate in age-appropriate movement and play activities?',
  },
  {
    id: 'fine_1',
    domain: 'Fine Motor',
    prompt: 'Does your child use their hands to explore objects and their surroundings?',
  },
  {
    id: 'fine_2',
    domain: 'Fine Motor',
    prompt: 'Does your child show progress in handling or manipulating everyday objects?',
  },
  {
    id: 'fine_3',
    domain: 'Fine Motor',
    prompt: 'Does your child use hand movements during play or everyday activities?',
  },
];

const DOMAINS = [
  'Social Language and Self-help',
  'Expressive and Receptive Language',
  'Gross Motor',
  'Fine Motor',
];

/** Completed months from a saved ISO birth date, or null if it is not a real date. */
function childAge(value?: string): number | null {
  const iso = value ? parseDateInput(value) : null;
  return iso ? ageInMonths(iso) : null;
}

const ANSWER_CHOICES = OPTIONS.map((option) => ({ value: option, label: option }));

export default function ChildScreening() {
  const [child, setChild] = useState<ChildProfile | null>(null);
  const [ageMonths, setAgeMonths] = useState<number | null>(null);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submitMessage, setSubmitMessage] = useState('');
  const [submitError, setSubmitError] = useState(false);

  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [observations, setObservations] = useState('');
  const [currentDomain, setCurrentDomain] = useState(0);
  const [reviewMode, setReviewMode] = useState(false);
  const submissionIdRef = useRef<string | null>(null);
  const submissionInProgressRef = useRef(false);

  // Save and resume: unfinished answers are kept securely on this device
  // and restored on request. They are sent only when the parent submits.
  const { user } = useAuth();
  const { selected: selectedChild } = useChildren();
  const childId = selectedChild?.id ?? null;
  const [submitted, setSubmitted] = useState(false);
  const [resumeHandled, setResumeHandled] = useState(false);
  const draftValue = useMemo<ChildDraft>(
    () => ({
      answers,
      observations,
      currentDomain,
      reviewMode,
      ageMonths,
      submissionId: submissionIdRef.current,
    }),
    [answers, observations, currentDomain, reviewMode, ageMonths]
  );
  const draft = useDraft<ChildDraft>(
    // One draft per child, so siblings' answers never mix.
    user && childId ? draftKey(user.id, `child-observation-${childId}`) : null,
    draftValue,
    !submitted && Object.keys(answers).length + observations.length > 0
  );
  const canResume =
    !resumeHandled &&
    !submitted &&
    draft.ready &&
    !!draft.restored &&
    Object.keys(draft.restored.value.answers ?? {}).length > 0 &&
    Object.keys(answers).length === 0 &&
    // Questions depend on age; an old draft from a different age is not reused.
    draft.restored.value.ageMonths === ageMonths;
  const resumeDraft = () => {
    const value = draft.restored!.value;
    setAnswers(value.answers);
    setObservations(value.observations ?? '');
    setCurrentDomain(value.currentDomain ?? 0);
    setReviewMode(Boolean(value.reviewMode));
    submissionIdRef.current = value.submissionId ?? null;
    setResumeHandled(true);
  };

  const loadProfile = useCallback(async () => {
    try {
      setLoading(true);
      setError('');

      if (!childId) {
        setError('No completed child profile was found.');
        return;
      }
      const response = await getProfile(childId);
      const profile = response.data;

      if (profile?.profile_type === 'child') {
        setChild(profile);
        setAgeMonths(childAge(profile.date_of_birth));
      } else {
        setError('No completed child profile was found.');
      }
    } catch (err) {
      setError(errorMessage(err, 'Unable to retrieve child information.'));
    } finally {
      setLoading(false);
    }
  }, [childId]);

  useFocusEffect(
    useCallback(() => {
      loadProfile();
    }, [loadProfile])
  );

  const eligible =
    ageMonths !== null &&
    ageMonths >= 1 &&
    ageMonths <= 72;

  const domainQuestions = QUESTIONS.filter(
    (question) => question.domain === DOMAINS[currentDomain]
  );

  const answeredCount = Object.keys(answers).length;
  const totalQuestions = QUESTIONS.length;
  const allAnswered = answeredCount === totalQuestions;

  const selectAnswer = (id: string, answer: Answer) => {
    setSubmitMessage('');
    setSubmitError(false);
    if (answers[id] !== answer) {
      submissionIdRef.current = null;
    }
    setAnswers((previous) => ({
      ...previous,
      [id]: answer,
    }));
  };

  const submitScreening = async () => {
    if (submissionInProgressRef.current) return;

    if (!child || ageMonths === null || !eligible) {
      setSubmitError(true);
      setSubmitMessage(
        'Screening unavailable. The child must be aged 1–72 completed months.'
      );
      return;
    }

    if (!allAnswered) {
      setSubmitError(true);
      setSubmitMessage(
        `Please answer all ${totalQuestions} questions. You have answered ${answeredCount}.`
      );
      return;
    }

    submissionInProgressRef.current = true;
    const submissionId =
      submissionIdRef.current ||
      `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    submissionIdRef.current = submissionId;
    setSubmitting(true);
    setSubmitMessage('');

    try {
      await childScreen({
        child_id: childId,
        age_months: ageMonths,
        milestones: {},
        growth: {},
        answers,
        submission_id: submissionId,
        instrument_name: 'VitaBridge Developmental Surveillance',
        instrument_version: 'Prototype 1.0',
        notes: observations.trim(),
      });

      setSubmitted(true);
      await draft.discard();
      setSubmitError(false);
      setSubmitMessage(
        'Your responses have been saved successfully. You can return to your dashboard.'
      );
    } catch (err) {
      submissionInProgressRef.current = false;
      setSubmitError(true);
      setSubmitMessage(
        `Unable to save responses: ${errorMessage(err, 'Please check your connection and try again.')}`
      );
    } finally {
      setSubmitting(false);
    }
  };

  const header = (
    <ScreenHeader
      title="Child development"
      subtitle="VitaBridge developmental surveillance"
      fallbackHref="/child/dashboard"
      onBack={reviewMode && !submitted ? () => setReviewMode(false) : undefined}
    />
  );

  if (loading) {
    return (
      <Page header={header}>
        <LoadingState label="Loading child information…" />
      </Page>
    );
  }

  if (error || !child || ageMonths === null) {
    return (
      <Page header={header}>
        <ErrorState
          title="Profile unavailable"
          message={error || 'Unable to calculate the child age.'}
          onRetry={loadProfile}
        />
      </Page>
    );
  }

  if (!eligible) {
    return (
      <Page header={header}>
        <EmptyState
          icon="information-outline"
          title="Outside the child pathway"
          message="VitaBridge child developmental surveillance is restricted to children aged 1–72 completed months."
          action={<Button label="Return to dashboard" onPress={() => router.replace('/child/dashboard')} />}
        />
      </Page>
    );
  }

  const unansweredInDomain = (domain: string) =>
    QUESTIONS.filter((q) => q.domain === domain && !answers[q.id]).length;

  const feedback = submitMessage ? (
    <Banner tone={submitError ? 'danger' : 'success'} title={submitError ? undefined : 'Responses saved'}>
      {submitMessage}
    </Banner>
  ) : null;

  return (
    <Page header={header}>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <MaterialCommunityIcons name="baby-face-outline" size={34} color={palette.primary} />
          <View style={{ flex: 1 }}>
            <AppText variant="heading">{child.name}</AppText>
            <AppText tone="muted">{`${formatAge(ageMonths)} old`}</AppText>
          </View>
        </View>
      </Card>

      <View style={{ gap: spacing.xs }}>
        <AppText variant="title" accessibilityRole="header">
          {submitted ? 'Responses submitted' : reviewMode ? 'Review your responses' : 'Developmental observations'}
        </AppText>
        {!submitted ? (
          <AppText tone="muted">
            Share your observations about your child's everyday development. Choose the response
            that best reflects what you have observed.
          </AppText>
        ) : null}
      </View>

      {canResume ? (
        <Banner
          tone="info"
          title="Continue where you left off?"
          action={
            <View style={{ flexDirection: 'row', gap: spacing.xs, flexWrap: 'wrap' }}>
              <Button label="Continue" fullWidth={false} onPress={resumeDraft} />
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

      {!submitted ? (
        <ProgressSteps
          current={answeredCount}
          total={totalQuestions}
          label={`${answeredCount} of ${totalQuestions} questions answered`}
        />
      ) : null}

      {!reviewMode ? (
        <>
          <View
            style={{ flexDirection: 'row', gap: spacing.xs }}
            accessibilityRole="tablist"
            accessibilityLabel="Question sections"
          >
            {DOMAINS.map((domain, index) => {
              const active = currentDomain === index;
              const done = unansweredInDomain(domain) === 0;
              return (
                <View key={domain} style={{ flex: 1 }}>
                  <Button
                    label={`${index + 1}`}
                    icon={done ? 'check' : undefined}
                    variant={active ? 'primary' : 'secondary'}
                    accessibilityHint={`${domain}${done ? ', all answered' : ''}`}
                    onPress={() => setCurrentDomain(index)}
                    style={{ minHeight: TOUCH_TARGET, paddingHorizontal: spacing.xs }}
                  />
                </View>
              );
            })}
          </View>

          <Card>
            <AppText variant="overline" tone="primary">
              {`SECTION ${currentDomain + 1} OF ${DOMAINS.length}`}
            </AppText>
            <AppText variant="heading" accessibilityRole="header">
              {DOMAINS[currentDomain]}
            </AppText>
            {domainQuestions.map((question, index) => (
              <View
                key={question.id}
                style={{
                  gap: spacing.xs,
                  paddingTop: spacing.sm,
                  borderTopWidth: index ? 1 : 0,
                  borderTopColor: palette.border,
                }}
              >
                <AppText variant="caption" tone="muted">
                  {`Question ${currentDomain * 3 + index + 1}`}
                </AppText>
                <ChoiceGroup
                  label={question.prompt}
                  choices={ANSWER_CHOICES}
                  value={answers[question.id]}
                  onChange={(value) => selectAnswer(question.id, value as Answer)}
                />
              </View>
            ))}
          </Card>

          {currentDomain === DOMAINS.length - 1 ? (
            <Card>
              <TextField
                label="Additional observations"
                hint="Is there anything else you would like the healthcare professional to know? Optional."
                value={observations}
                onChangeText={(value) => {
                  setObservations(value);
                  submissionIdRef.current = null;
                }}
                multiline
                maxLength={2000}
              />
            </Card>
          ) : null}

          {feedback}

          <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
            {currentDomain > 0 ? (
              <View style={{ flex: 1, minWidth: 140 }}>
                <Button
                  label="Previous"
                  icon="arrow-left"
                  variant="secondary"
                  onPress={() => setCurrentDomain((value) => value - 1)}
                />
              </View>
            ) : null}
            <View style={{ flex: 1, minWidth: 140 }}>
              {currentDomain < DOMAINS.length - 1 ? (
                <Button
                  label="Continue"
                  icon="arrow-right"
                  iconPosition="right"
                  onPress={() => setCurrentDomain((value) => value + 1)}
                />
              ) : (
                <Button
                  label="Review responses"
                  icon="arrow-right"
                  iconPosition="right"
                  onPress={() => {
                    if (!allAnswered) {
                      const missing = DOMAINS.map((d, i) => (unansweredInDomain(d) ? i + 1 : 0)).filter(Boolean);
                      setSubmitError(true);
                      setSubmitMessage(
                        `Please answer all ${totalQuestions} questions before reviewing. You have answered ${answeredCount}. Sections with unanswered questions: ${missing.join(', ')}.`
                      );
                      return;
                    }
                    setSubmitMessage('');
                    setSubmitError(false);
                    setReviewMode(true);
                  }}
                />
              )}
            </View>
          </View>
        </>
      ) : (
        <>
          {!submitted
            ? DOMAINS.map((domain) => (
                <Card key={domain}>
                  <AppText variant="heading" accessibilityRole="header">
                    {domain}
                  </AppText>
                  {QUESTIONS.filter((q) => q.domain === domain).map((q) => (
                    <View
                      key={q.id}
                      style={{
                        gap: 2,
                        paddingBottom: spacing.xs,
                        borderBottomWidth: 1,
                        borderBottomColor: palette.border,
                      }}
                    >
                      <AppText>{q.prompt}</AppText>
                      <AppText variant="bodyStrong" tone="primary">
                        {answers[q.id]}
                      </AppText>
                    </View>
                  ))}
                </Card>
              ))
            : null}

          {!submitted && observations.trim().length > 0 ? (
            <Card>
              <AppText variant="heading">Additional observations</AppText>
              <AppText>{observations}</AppText>
            </Card>
          ) : null}

          <View
            style={{
              flexDirection: 'row',
              gap: spacing.sm,
              padding: spacing.md,
              borderRadius: radius.md,
              backgroundColor: palette.primarySoft,
            }}
          >
            <MaterialCommunityIcons name="information-outline" size={22} color={palette.primary} />
            <AppText style={{ flex: 1 }}>
              These are caregiver observations, not a validated developmental assessment. Submission
              records the responses for professional review and does not produce a diagnosis.
            </AppText>
          </View>

          {feedback}

          {submitted ? (
            <>
              <Button
                label="View screening history"
                icon="arrow-right"
                iconPosition="right"
                onPress={() => router.replace('/screening/history')}
              />
              <Button
                label="Return to dashboard"
                variant="secondary"
                onPress={() => router.replace('/child/dashboard')}
              />
            </>
          ) : (
            <>
              {/* Stays available after a failed attempt so the parent can retry. */}
              <Button
                label={submitError ? 'Try submitting again' : 'Submit responses'}
                icon="check"
                iconPosition="right"
                loading={submitting}
                loadingLabel="Submitting…"
                onPress={submitScreening}
              />
              <Button
                label="Edit responses"
                variant="secondary"
                disabled={submitting}
                onPress={() => setReviewMode(false)}
              />
            </>
          )}
        </>
      )}
    </Page>
  );
}
