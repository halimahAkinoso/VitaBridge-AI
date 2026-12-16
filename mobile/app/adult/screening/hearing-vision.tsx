import React, { useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';

import { saveAdultHearingVision } from '../../../src/api';
import { useAuth } from '../../../src/auth/AuthContext';
import { draftKey, useDraft } from '../../../src/lib/drafts';
import { classifyError, errorMessage } from '../../../src/lib/errors';
import { formatDateTime } from '../../../src/lib/format';
import {
  AppText,
  Banner,
  Button,
  Card,
  ChoiceGroup,
  EmptyState,
  Page,
  ProgressSteps,
  ScreenHeader,
  palette,
  spacing,
} from '../../../src/ui';

type Question = { id: string; question: string; options: string[] };

const FREQUENCY = ['Never', 'Sometimes', 'Often', 'Always'];
const SUPPORT = ['Yes', 'No', 'Prefer not to say'];

// Must match HEARING_VISION_QUESTIONS in backend/app/routers/screening.py.
const SECTIONS: { key: string; title: string; intro: string; questions: Question[] }[] = [
  {
    key: 'hearing',
    title: 'Hearing',
    intro: 'Think about the last few weeks, with any hearing aids you normally use.',
    questions: [
      { id: 'hearing_difficulty', question: 'Do you have difficulty hearing conversations?', options: FREQUENCY },
      { id: 'hearing_environment', question: 'Is it hard to hear when there is background noise?', options: FREQUENCY },
      { id: 'hearing_aid', question: 'Do you use a hearing aid or other hearing support?', options: SUPPORT },
    ],
  },
  {
    key: 'vision',
    title: 'Vision',
    intro: 'Think about the last few weeks, with any glasses or lenses you normally use.',
    questions: [
      { id: 'vision_difficulty', question: 'Do you have difficulty seeing things clearly?', options: FREQUENCY },
      { id: 'vision_reading', question: 'Is it difficult to read printed text?', options: FREQUENCY },
      { id: 'vision_support', question: 'Do you use glasses or other vision support?', options: SUPPORT },
    ],
  },
];

const ALL = SECTIONS.flatMap((section) => section.questions);

export default function HearingVisionScreening() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const scrollRef = useRef<ScrollView>(null);

  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [step, setStep] = useState(0); // 0..SECTIONS.length (last = review)
  const [missing, setMissing] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [resumeOffered, setResumeOffered] = useState(true);

  const draftValue = useMemo(() => ({ answers, step }), [answers, step]);
  const draft = useDraft(
    user ? draftKey(user.id, 'hearing-vision') : null,
    draftValue,
    !savedAt
  );

  const reviewStep = SECTIONS.length;
  const section = SECTIONS[step];

  const goTo = (next: number) => {
    setStep(next);
    setMissing([]);
    scrollRef.current?.scrollTo?.({ y: 0, animated: false });
  };

  const next = () => {
    const unanswered = section.questions.filter((q) => !answers[q.id]).map((q) => q.id);
    if (unanswered.length) {
      setMissing(unanswered);
      return;
    }
    goTo(step + 1);
  };

  const submit = async () => {
    if (saving) return; // prevents double submission
    if (ALL.some((q) => !answers[q.id])) {
      setError('Please answer every question before saving.');
      return;
    }
    setSaving(true);
    setError('');
    setNeedsSignIn(false);
    try {
      await saveAdultHearingVision({
        responses: answers,
        completed_at: new Date().toISOString(),
      });
      await draft.discard();
      queryClient.invalidateQueries();
      setSavedAt(new Date().toISOString());
    } catch (err) {
      setNeedsSignIn(classifyError(err) === 'unauthorized');
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const header = (
    <ScreenHeader
      title="Hearing and vision"
      subtitle="About 2 minutes · 6 questions"
      fallbackHref="/adult/screening"
    />
  );

  // ---------- saved confirmation (only after the server confirmed)
  if (savedAt) {
    return (
      <Page header={header}>
        <EmptyState
          icon="check-circle-outline"
          title="Your answers are saved"
          message={`Saved ${formatDateTime(savedAt)}. A healthcare professional can now review them. This is not a hearing or eye test and does not diagnose anything.`}
        />
        <Button label="View my records" onPress={() => router.replace('/adult/history')} />
        <Button
          label="Back to dashboard"
          variant="secondary"
          onPress={() => router.replace('/adult/dashboard')}
        />
      </Page>
    );
  }

  const restorable =
    resumeOffered &&
    draft.ready &&
    draft.restored &&
    Object.keys(draft.restored.value.answers ?? {}).length > 0 &&
    Object.keys(answers).length === 0;

  return (
    <Page
      header={header}
      footer={
        step < reviewStep ? (
          <View style={styles.footerRow}>
            {step > 0 ? (
              <Button label="Back" variant="secondary" fullWidth={false} style={styles.flex} onPress={() => goTo(step - 1)} />
            ) : null}
            <Button
              label={step === reviewStep - 1 ? 'Review answers' : 'Next'}
              icon="arrow-right"
              iconPosition="right"
              fullWidth={false}
              style={styles.flex}
              onPress={next}
            />
          </View>
        ) : (
          <View style={styles.footerRow}>
            <Button label="Back" variant="secondary" fullWidth={false} style={styles.flex} onPress={() => goTo(step - 1)} disabled={saving} />
            <Button
              label="Save answers"
              icon="content-save-outline"
              fullWidth={false}
              style={styles.flex}
              loading={saving}
              loadingLabel="Saving…"
              onPress={submit}
              testID="save-hearing-vision"
            />
          </View>
        )
      }
    >
      <ProgressSteps
        current={step + 1}
        total={SECTIONS.length + 1}
        label={step < reviewStep ? `Step ${step + 1} of ${SECTIONS.length + 1}: ${section.title}` : `Step ${step + 1} of ${SECTIONS.length + 1}: Review`}
      />

      {restorable ? (
        <Banner
          tone="info"
          title="Continue where you left off?"
          action={
            <View style={styles.footerRow}>
              <Button
                label="Continue"
                fullWidth={false}
                onPress={() => {
                  setAnswers(draft.restored!.value.answers);
                  setStep(Math.min(draft.restored!.value.step ?? 0, reviewStep));
                  setResumeOffered(false);
                }}
              />
              <Button
                label="Start again"
                variant="ghost"
                fullWidth={false}
                onPress={() => {
                  draft.discard();
                  setResumeOffered(false);
                }}
              />
            </View>
          }
        >
          {`You have unsaved answers from ${formatDateTime(draft.restored!.savedAt)}.`}
        </Banner>
      ) : null}

      {step < reviewStep ? (
        <>
          <AppText tone="muted">{section.intro}</AppText>
          {missing.length ? (
            <Banner tone="warning">Please answer the questions marked below.</Banner>
          ) : null}
          {section.questions.map((q, index) => (
            <Card key={q.id}>
              <AppText variant="caption" tone="muted">
                Question {index + 1} of {section.questions.length}
              </AppText>
              <ChoiceGroup
                label={q.question}
                horizontal
                value={answers[q.id]}
                onChange={(value) => {
                  setAnswers((prev) => ({ ...prev, [q.id]: value as string }));
                  setMissing((prev) => prev.filter((id) => id !== q.id));
                }}
                choices={q.options.map((o) => ({ value: o, label: o }))}
                error={missing.includes(q.id) ? 'Please choose an answer.' : undefined}
              />
            </Card>
          ))}
          {draft.lastSaved ? (
            <AppText variant="caption" tone="muted" align="center">
              Progress kept on this device. It is sent only when you save.
            </AppText>
          ) : null}
        </>
      ) : (
        <>
          <AppText tone="muted">
            Check your answers. Tap Edit to change a section.
          </AppText>
          {SECTIONS.map((s, sectionIndex) => (
            <Card key={s.key}>
              <View style={styles.reviewHead}>
                <AppText variant="heading">{s.title}</AppText>
                <Button label="Edit" variant="ghost" fullWidth={false} onPress={() => goTo(sectionIndex)} />
              </View>
              {s.questions.map((q) => (
                <View key={q.id} style={styles.reviewRow}>
                  <AppText variant="caption" tone="muted">
                    {q.question}
                  </AppText>
                  <AppText variant="bodyStrong">{answers[q.id] ?? 'Not answered'}</AppText>
                </View>
              ))}
            </Card>
          ))}
          {error ? (
            <Banner
              tone="danger"
              title="Not saved yet"
              action={
                needsSignIn ? (
                  <Button label="Sign in again" variant="secondary" onPress={() => router.replace('/(auth)/login')} />
                ) : undefined
              }
            >
              {`${error} Your answers are still here.`}
            </Banner>
          ) : null}
        </>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  footerRow: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  flex: { flex: 1 },
  reviewHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  reviewRow: {
    paddingVertical: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: palette.border,
    gap: 2,
  },
});
