import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { getScreeningInstruments } from '../../src/api';
import { errorMessage } from '../../src/lib/errors';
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
  radius,
  spacing,
} from '../../src/ui';

type Instrument = {
  code: string;
  name: string;
  version: string;
  status: string;
  age_min_months: number | null;
  age_max_months: number | null;
  description: string;
  scoring_enabled: boolean;
  clinical_interpretation: boolean;
};

export default function InstrumentSelectionScreen() {
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadInstruments = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const response = await getScreeningInstruments();
      setInstruments(response.data?.instruments || []);
    } catch (err) {
      setError(
        errorMessage(err, 'Unable to load screening instruments. Check your connection and try again.')
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInstruments();
  }, [loadInstruments]);

  return (
    <Page
      header={
        <ScreenHeader
          title="Screening instruments"
          subtitle="Child development screening"
          fallbackHref="/child/dashboard"
        />
      }
    >
      <AppText tone="muted">
        Choose an available instrument for caregiver developmental observations.
      </AppText>

      {loading ? (
        <LoadingState label="Loading instruments…" />
      ) : error ? (
        <ErrorState message={error} onRetry={loadInstruments} />
      ) : instruments.length === 0 ? (
        <EmptyState
          icon="clipboard-text-off-outline"
          title="No instruments available"
          message="No screening instrument is available to you yet."
        />
      ) : (
        instruments.map((instrument) => {
          // Only the VitaBridge prototype questionnaire can be started; the
          // others need permission and approved materials first.
          const active = instrument.status === 'active_prototype';
          return (
            <Card key={instrument.code}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <View
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: radius.md,
                    backgroundColor: palette.primarySoft,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <MaterialCommunityIcons name="clipboard-text-outline" size={26} color={palette.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <AppText variant="heading" accessibilityRole="header">
                    {instrument.name}
                  </AppText>
                  <AppText variant="caption" tone="muted">
                    {`Version ${instrument.version}`}
                  </AppText>
                </View>
              </View>

              <AppText>{instrument.description}</AppText>

              <StatusBadge
                label={active ? 'Available for prototype use' : 'Approval required'}
                tone={active ? 'success' : 'warning'}
                icon={active ? 'check-circle-outline' : 'lock-outline'}
              />

              {active ? (
                <Button
                  label="Start screening"
                  icon="arrow-right"
                  iconPosition="right"
                  onPress={() => router.push('/screening/child')}
                />
              ) : (
                <Button
                  label="Not yet available"
                  variant="secondary"
                  disabled
                  accessibilityHint="This instrument requires permission and approved materials before it can be used."
                  onPress={() => undefined}
                />
              )}
            </Card>
          );
        })
      )}

      <Banner tone="info">
        The active VitaBridge questionnaire records caregiver observations. It is not a validated
        diagnostic instrument. Pending instruments will become available only after appropriate
        permissions and approvals.
      </Banner>
    </Page>
  );
}
