import React, { useEffect, useState } from 'react';
import { router } from 'expo-router';

import { getPreventionOverview, saveDailyCheckIn } from '../../src/api';
import { errorMessage } from '../../src/lib/errors';
import {
  AppText,
  Banner,
  Button,
  Card,
  ChoiceGroup,
  LoadingState,
  Page,
  ScreenHeader,
  TextField,
} from '../../src/ui';

const MOOD_CHOICES = [
  { score: 1, en: 'Very low', ar: 'منخفض جداً' },
  { score: 2, en: 'Low', ar: 'منخفض' },
  { score: 3, en: 'Okay', ar: 'مقبول' },
  { score: 4, en: 'Good', ar: 'جيد' },
  { score: 5, en: 'Very good', ar: 'جيد جداً' },
];

export default function AdultCheckInScreen() {
  const [isArabic, setIsArabic] = useState(false);
  const [sleepHours, setSleepHours] = useState('');
  const [moodScore, setMoodScore] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadWarning, setLoadWarning] = useState('');
  const [sleepError, setSleepError] = useState('');
  const [formError, setFormError] = useState('');

  const t = (en: string, ar: string) => (isArabic ? ar : en);
  const rtl = isArabic ? ({ textAlign: 'right', writingDirection: 'rtl' } as const) : undefined;

  useEffect(() => {
    getPreventionOverview()
      .then(({ data }) => {
        setIsArabic(data.language === 'ar');
        const saved = data.today_check_in?.sleep_hours;
        setSleepHours(saved === null || saved === undefined ? '' : String(saved));
        setMoodScore(data.today_check_in?.mood_score ?? null);
      })
      .catch(() => {
        setLoadWarning(
          'Unable to load today’s saved check-in. You can still enter and save your answers.'
        );
      })
      .finally(() => setLoading(false));
  }, []);

  const save = async () => {
    if (saving) return;
    const hasSleep = sleepHours.trim().length > 0;
    const parsedSleep = hasSleep ? Number(sleepHours) : undefined;
    setSleepError('');
    setFormError('');
    if (
      hasSleep &&
      (parsedSleep === undefined || !Number.isFinite(parsedSleep) || parsedSleep < 0 || parsedSleep > 24)
    ) {
      setSleepError(
        t(
          'Enter sleep duration between 0 and 24 hours, or leave it blank.',
          'أدخل مدة النوم بين 0 و24 ساعة، أو اترك الحقل فارغاً.'
        )
      );
      return;
    }
    if (parsedSleep === undefined && moodScore === null) {
      setFormError(
        t(
          'Choose sleep duration, mood, or both to save your check-in.',
          'اختر مدة النوم أو الحالة المزاجية أو كليهما لحفظ تسجيلك.'
        )
      );
      return;
    }

    try {
      setSaving(true);
      await saveDailyCheckIn({
        ...(parsedSleep !== undefined ? { sleep_hours: parsedSleep } : {}),
        ...(moodScore !== null ? { mood_score: moodScore } : {}),
      });
      // Only leave the screen once the server has saved the check-in.
      router.replace('/adult/dashboard');
    } catch (error) {
      setFormError(
        errorMessage(
          error,
          t('Unable to save your check-in. Please try again.', 'تعذر حفظ تسجيلك. يرجى المحاولة مرة أخرى.')
        )
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Page
      header={
        <ScreenHeader
          title={t('How are you today?', 'كيف حالك اليوم؟')}
          subtitle={t('A private 30-second check-in', 'تسجيل شخصي سريع')}
          fallbackHref="/adult/dashboard"
        />
      }
    >
      <AppText tone="muted" style={rtl}>
        {t(
          'A quick way to notice your own sleep and mood over time. Both questions are optional, and your answers do not produce a risk score or diagnosis.',
          'تسجيل سريع لملاحظة نومك ومزاجك بمرور الوقت. السؤالان اختياريان، ولا ينتج عن إجاباتك درجة مخاطر أو تشخيص.'
        )}
      </AppText>

      {loading ? (
        <LoadingState label="Loading today’s check-in…" />
      ) : (
        <>
          {loadWarning ? <Banner tone="warning">{loadWarning}</Banner> : null}

          <Card>
            <TextField
              label={t('How long did you sleep last night?', 'كم ساعة نمت الليلة الماضية؟')}
              hint={t('Hours, from 0 to 24. Optional.', 'الساعات (0–24). اختياري.')}
              value={sleepHours}
              onChangeText={setSleepHours}
              keyboardType="decimal-pad"
              style={rtl}
              error={sleepError}
            />
            {sleepHours ? (
              <Button
                label={t('Skip sleep question', 'تخطي سؤال النوم')}
                variant="ghost"
                onPress={() => setSleepHours('')}
              />
            ) : null}
          </Card>

          <Card>
            <ChoiceGroup
              label={t('How is your mood today?', 'كيف تشعر اليوم؟')}
              choices={MOOD_CHOICES.map(({ score, en, ar }) => ({
                value: String(score),
                label: isArabic ? ar : en,
              }))}
              value={moodScore === null ? undefined : String(moodScore)}
              onChange={(value) => setMoodScore(Number(value))}
            />
            {moodScore !== null ? (
              <Button
                label={t('Skip mood question', 'تخطي سؤال المزاج')}
                variant="ghost"
                onPress={() => setMoodScore(null)}
              />
            ) : null}
          </Card>

          {formError ? <Banner tone="danger">{formError}</Banner> : null}

          <Button
            label={t('Save check-in', 'حفظ التسجيل')}
            icon="content-save-outline"
            loading={saving}
            loadingLabel={t('Saving…', 'جارٍ الحفظ…')}
            onPress={save}
          />

          <AppText variant="caption" tone="muted" align="center">
            {t(
              'Your check-in is visible only in your signed-in account. Nura does not send it to an external AI service.',
              'يظهر تسجيلك في حسابك فقط. لا ترسله نورة إلى خدمة ذكاء اصطناعي خارجية.'
            )}
          </AppText>
        </>
      )}
    </Page>
  );
}
