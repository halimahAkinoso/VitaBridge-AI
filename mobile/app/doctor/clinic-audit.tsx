import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';

import { getClinicAuditLog } from '../../src/api';
import { errorMessage } from '../../src/lib/errors';
import { auditActionLabel, formatDateTime } from '../../src/lib/format';
import { AppText, Card, EmptyState, ErrorState, LoadingState, Page, ScreenHeader, palette, spacing } from '../../src/ui';

/** The clinic's audit trail (audit.view). Actions and identifiers only, never clinical note text. */
export default function ClinicAudit() {
  const params = useLocalSearchParams<{ clinicId?: string }>();
  const clinicId = Number(params.clinicId);
  const log = useQuery({
    queryKey: ['clinic-audit', clinicId],
    queryFn: async () => (await getClinicAuditLog(clinicId)).data.entries,
    enabled: Number.isFinite(clinicId) && clinicId > 0,
  });
  const header = <ScreenHeader title="Clinic audit trail" subtitle="Latest 100 entries" fallbackHref="/doctor/clinics" />;
  return (
    <Page header={header}>
      {log.isLoading ? (
        <LoadingState label="Loading audit trail…" />
      ) : log.isError ? (
        <ErrorState message={errorMessage(log.error)} onRetry={() => log.refetch()} />
      ) : !log.data?.length ? (
        <EmptyState icon="clipboard-text-clock-outline" title="Nothing recorded yet" message="Actions taken in this clinic will appear here." />
      ) : (
        <Card>
          {log.data.map((entry, index) => (
            <View key={entry.id} style={[styles.row, index > 0 && styles.divider]}>
              <AppText variant="bodyStrong">{auditActionLabel(entry.action)}</AppText>
              <AppText variant="caption" tone="muted">
                {`${entry.actor_name ?? 'Unknown'} · ${formatDateTime(entry.created_at)}${
                  entry.person_id ? ` · patient #${entry.person_id}` : ''
                }`}
              </AppText>
            </View>
          ))}
        </Card>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: spacing.sm, gap: 2 },
  divider: { borderTopWidth: 1, borderTopColor: palette.border },
});
