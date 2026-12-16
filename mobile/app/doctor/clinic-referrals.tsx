import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { ClinicReferralSummary, decideClinicReferral, getClinicReferrals } from '../../src/api';
import { errorMessage } from '../../src/lib/errors';
import { formatDate } from '../../src/lib/format';
import {
  AppText,
  Banner,
  Button,
  Card,
  ChoiceGroup,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  Page,
  ScreenHeader,
  StatusBadge,
  spacing,
} from '../../src/ui';

type Direction = 'incoming' | 'outgoing';

export default function ClinicReferrals() {
  const queryClient = useQueryClient();
  const [direction, setDirection] = useState<Direction>('incoming');
  const [status, setStatus] = useState<'pending' | 'all'>('pending');
  const [deciding, setDeciding] = useState<{ ref: ClinicReferralSummary; accept: boolean } | null>(null);

  const list = useQuery({
    queryKey: ['clinic-referrals', direction, status],
    queryFn: async () => (await getClinicReferrals(direction, status)).data.referrals,
  });
  const decide = useMutation({
    mutationFn: (args: { id: number; accept: boolean }) => decideClinicReferral(args.id, args.accept),
    onSuccess: () => {
      setDeciding(null);
      queryClient.invalidateQueries({ queryKey: ['clinic-referrals'] });
      queryClient.invalidateQueries({ queryKey: ['clinic-patients'] });
      queryClient.invalidateQueries({ queryKey: ['doctor-dashboard'] });
    },
  });

  return (
    <Page
      header={
        <ScreenHeader
          title="Referrals between clinics"
          subtitle="Access starts only when the receiving clinic accepts"
          fallbackHref="/doctor/dashboard"
        />
      }
    >
      <ChoiceGroup
        label="Show"
        horizontal
        value={direction}
        onChange={(value) => setDirection(value as Direction)}
        choices={[
          { value: 'incoming', label: 'To my clinics' },
          { value: 'outgoing', label: 'From my clinics' },
        ]}
      />
      <ChoiceGroup
        label="Status"
        horizontal
        value={status}
        onChange={(value) => setStatus(value as 'pending' | 'all')}
        choices={[
          { value: 'pending', label: 'Waiting for a decision' },
          { value: 'all', label: 'All' },
        ]}
      />

      {list.isLoading ? (
        <LoadingState label="Loading referrals…" />
      ) : list.isError ? (
        <ErrorState message={errorMessage(list.error)} onRetry={() => list.refetch()} />
      ) : !list.data?.length ? (
        <EmptyState icon="swap-horizontal" title="No referrals" message="Nothing matches these filters." />
      ) : (
        list.data.map((ref) => (
          <Card key={ref.id}>
            <AppText variant="heading">{ref.person_name}</AppText>
            <AppText tone="muted">
              {ref.profile_type === 'child' ? 'Child' : 'Adult'}
              {ref.age ? ` · ${ref.age}` : ''} · {formatDate(ref.created_at)}
            </AppText>
            <AppText>
              {ref.from_clinic_name} → {ref.to_clinic_name}
              {ref.specialty ? ` · ${ref.specialty}` : ''}
            </AppText>
            {ref.reason ? (
              <AppText tone="muted" style={styles.reason}>
                {ref.reason}
              </AppText>
            ) : null}
            {typeof ref.shared_screening_count === 'number' ? (
              <AppText variant="caption" tone="muted">
                {`Shares ${ref.shared_screening_count} screening${ref.shared_screening_count === 1 ? '' : 's'} and later records, not the full history.`}
              </AppText>
            ) : null}
            {ref.status === 'PENDING' ? (
              <StatusBadge status="PENDING" label="Waiting for a decision" />
            ) : (
              <StatusBadge status={ref.status} />
            )}
            {direction === 'incoming' && ref.status === 'PENDING' ? (
              <View style={styles.actions}>
                <Button label="Accept" icon="check" onPress={() => setDeciding({ ref, accept: true })} />
                <Button label="Decline" variant="secondary" onPress={() => setDeciding({ ref, accept: false })} />
              </View>
            ) : null}
          </Card>
        ))
      )}

      <ConfirmDialog
        visible={deciding !== null}
        title={deciding?.accept ? 'Accept this referral?' : 'Decline this referral?'}
        message={
          deciding?.accept
            ? `${deciding.ref.to_clinic_name} will be linked to ${deciding.ref.person_name}, and its members will see their VitaBridge records. This is recorded in the audit trail.`
            : `${deciding?.ref.to_clinic_name ?? 'Your clinic'} will not be linked to ${deciding?.ref.person_name ?? 'this patient'}. The referring clinic will see that it was declined.`
        }
        confirmLabel={deciding?.accept ? 'Accept' : 'Decline'}
        destructive={deciding ? !deciding.accept : false}
        loading={decide.isPending}
        onConfirm={() => deciding && decide.mutate({ id: deciding.ref.id, accept: deciding.accept })}
        onCancel={() => setDeciding(null)}
      />
      {decide.isError ? <Banner tone="danger">{errorMessage(decide.error)}</Banner> : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  reason: { marginTop: spacing.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
});
