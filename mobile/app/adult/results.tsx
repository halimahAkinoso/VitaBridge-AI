import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import { getAdultResults } from '../../src/api';
import { errorMessage } from '../../src/lib/errors';
import {
  AppText,
  Button,
  Card,
  ErrorState,
  LoadingState,
  Page,
  ScreenHeader,
  StatusBadge,
  palette,
  radius,
  spacing,
} from '../../src/ui';

type AdultResult = {
  available: boolean;
  status: string;
  risk: string;
  recommendation: string | null;
  reviewed_at: string | null;
  source: string | null;
  message: string;
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View
      style={{
        flex: 1,
        minWidth: 140,
        gap: spacing.xxs,
        borderRadius: radius.md,
        backgroundColor: palette.background,
        padding: spacing.md,
      }}
    >
      <AppText variant="caption" tone="muted">
        {label}
      </AppText>
      {children}
    </View>
  );
}

export default function AdultResultsScreen() {
  const [result, setResult] = useState<AdultResult | null>(null);
  const [reportedContext, setReportedContext] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const { data } = await getAdultResults();
      setResult(data.result);
      setReportedContext(data.reported_context || []);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to load your results. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  return (
    <Page
      header={
        <ScreenHeader
          title="Your results"
          subtitle="Recorded by a clinician"
          fallbackHref="/adult/dashboard"
        />
      }
    >
      {loading ? (
        <LoadingState label="Loading your results…" />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : result?.available ? (
        <Card>
          <AppText variant="overline" tone="primary">
            CLINICIAN-RECORDED RESULT
          </AppText>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            <Field label="Status">
              <StatusBadge status={result.status} />
            </Field>
            <Field label="Risk">
              <AppText variant="bodyStrong">{result.risk.replace(/_/g, ' ')}</AppText>
            </Field>
          </View>
          {result.recommendation ? (
            <View style={{ gap: spacing.xxs }}>
              <AppText variant="label" tone="muted">
                Recommended next step
              </AppText>
              <AppText variant="bodyStrong">{result.recommendation}</AppText>
            </View>
          ) : null}
          {reportedContext.length > 0 ? (
            <View style={{ gap: spacing.xxs }}>
              <AppText variant="label" tone="muted">
                Context you reported
              </AppText>
              <AppText>
                {reportedContext.join(', ')}. These reports may help your clinician interpret the
                result, but they do not establish a cause.
              </AppText>
            </View>
          ) : null}
          <AppText variant="caption" tone="muted">
            {result.message}
          </AppText>
        </Card>
      ) : (
        <Card>
          <StatusBadge status="PENDING_REVIEW" />
          <AppText variant="heading" accessibilityRole="header">
            Awaiting clinician review
          </AppText>
          <AppText>
            {result?.message || 'Your saved responses are waiting for clinician review.'}
          </AppText>
          <AppText variant="caption" tone="muted">
            VitaBridge does not generate WATCH or risk labels from self-reported answers.
          </AppText>
        </Card>
      )}

      <Button
        label="Ask Nura to explain"
        icon="chat-processing-outline"
        onPress={() => router.push('/ai-assistant')}
      />
      <Button
        label="View my one-step plan"
        icon="map-marker-path"
        variant="secondary"
        onPress={() => router.push('/adult/plan')}
      />
      {!loading && !error ? (
        <Button label="Refresh results" icon="refresh" variant="ghost" onPress={load} />
      ) : null}

      <AppText variant="caption" tone="muted" align="center">
        Results and risk labels are entered by a clinician. They are not an AI diagnosis.
      </AppText>
    </Page>
  );
}
