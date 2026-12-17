import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { getReferralTracking } from '../../src/api';
import { errorMessage } from '../../src/lib/errors';
import { formatDate } from '../../src/lib/format';
import {
  AppText,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  Page,
  ScreenHeader,
  StatusBadge,
  spacing,
} from '../../src/ui';

type Referral = {
  id: number;
  specialty: string;
  reason: string;
  status: string;
  created_at?: string;
};

export default function ReferralTrackingScreen() {
  const [items, setItems] = useState<Referral[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const response = await getReferralTracking();
      setItems(response.data?.referrals || []);
    } catch (e) {
      setError(errorMessage(e, 'Unable to load referrals.'));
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
    <Page header={<ScreenHeader title="Referrals" subtitle="Status of recorded referrals" fallbackHref="/" />}>
      <AppText tone="muted">
        Follow the progress of referrals created after professional review.
      </AppText>

      {loading && items.length === 0 ? <LoadingState label="Loading referrals…" /> : null}
      {error ? <ErrorState message={error} onRetry={load} /> : null}

      {!loading && !error && items.length === 0 ? (
        <EmptyState
          icon="clipboard-check-outline"
          title="No referrals yet"
          message="Any referrals made by the clinician will appear here."
        />
      ) : null}

      {items.map((item) => (
        <Card key={item.id}>
          <View style={{ gap: spacing.xs }}>
            <AppText variant="heading">{item.specialty}</AppText>
            <StatusBadge status={item.status} />
          </View>
          <AppText>{item.reason}</AppText>
          {item.created_at ? (
            <AppText variant="caption" tone="muted">
              Created {formatDate(item.created_at)}
            </AppText>
          ) : null}
        </Card>
      ))}

      {items.length > 0 || !error ? (
        <Button
          label="Refresh referral status"
          icon="refresh"
          variant="secondary"
          loading={loading && items.length > 0}
          onPress={load}
        />
      ) : null}
      <AppText variant="caption" tone="muted">
        Referral status is an administrative progress update and does not replace communication
        with the healthcare provider.
      </AppText>
    </Page>
  );
}
