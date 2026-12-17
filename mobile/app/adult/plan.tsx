import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { getAdultActionPlan } from '../../src/api';
import { errorMessage } from '../../src/lib/errors';
import {
  AppText,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  Page,
  ScreenHeader,
  palette,
  radius,
} from '../../src/ui';

type PlanAction = {
  title: string;
  detail: string;
  source: string;
};

export default function AdultPlanScreen() {
  const [action, setAction] = useState<PlanAction | null>(null);
  const [disclaimer, setDisclaimer] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const { data } = await getAdultActionPlan();
      setAction(data.actions?.[0] || null);
      setDisclaimer(data.disclaimer || '');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to load your next step. Please try again.'));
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
          title="Your plan"
          subtitle="One clear next step"
          fallbackHref="/adult/dashboard"
        />
      }
    >
      <AppText tone="muted">
        One clear next step, based on your saved information and clinician review.
      </AppText>

      {loading ? (
        <LoadingState label="Loading your plan…" />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : action ? (
        <Card>
          <View
            style={{
              width: 52,
              height: 52,
              borderRadius: radius.md,
              backgroundColor: palette.primarySoft,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <MaterialCommunityIcons name="arrow-right-circle" size={28} color={palette.primary} />
          </View>
          <AppText variant="overline" tone="primary">
            YOUR ONE NEXT ACTION
          </AppText>
          <AppText variant="heading" accessibilityRole="header">
            {action.title}
          </AppText>
          <AppText>{action.detail}</AppText>
        </Card>
      ) : (
        <EmptyState
          icon="clipboard-text-outline"
          title="No next step is available yet"
          message="Complete your baseline questions, or wait for clinician review."
        />
      )}

      <Button
        label="Ask Nura about this action"
        icon="chat-processing-outline"
        variant="secondary"
        onPress={() => router.push('/ai-assistant')}
      />
      {!loading && !error ? (
        <Button label="Refresh plan" icon="refresh" variant="ghost" onPress={load} />
      ) : null}

      {disclaimer ? (
        <AppText variant="caption" tone="muted" align="center">
          {disclaimer}
        </AppText>
      ) : null}
    </Page>
  );
}
