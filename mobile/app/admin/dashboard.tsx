import React from 'react';
import { SafeAreaView, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';

import { getClinicalAuditLog, getNotificationOutbox } from '../../src/api';
import { DashboardTopBar } from '../../src/features/DashboardTopBar';
import { errorMessage } from '../../src/lib/errors';
import { auditActionLabel, formatDateTime } from '../../src/lib/format';
import {
  ActionCard,
  AppText,
  Banner,
  Card,
  CONTENT_MAX_WIDTH,
  LoadingState,
  Section,
  StatusBadge,
  palette,
  spacing,
} from '../../src/ui';

type AuditEntry = {
  id: number;
  actor_name: string | null;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  created_at: string | null;
};

type OutboxEvent = {
  id: number;
  event_type: string;
  status: string;
  attempts: number;
  created_at: string | null;
};

export default function AdminDashboard() {
  const audit = useQuery({
    queryKey: ['audit-log'],
    queryFn: async () => (await getClinicalAuditLog(30)).data,
  });
  const outbox = useQuery({
    queryKey: ['outbox'],
    queryFn: async () => (await getNotificationOutbox()).data,
  });

  const entries: AuditEntry[] = audit.data?.entries ?? [];
  const events: OutboxEvent[] = outbox.data?.events ?? [];

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.column}>
          <DashboardTopBar subtitle="Administration" />

          <Section title="Accounts">
            <ActionCard
              icon="account-plus-outline"
              title="Create a healthcare professional account"
              description="Only administrators can create professional accounts"
              onPress={() => router.push('/admin/create-doctor')}
            />
          </Section>

          <Section
            title="Clinics"
            description="Create clinics and choose which professionals belong to each. Administrators do not see patient records."
          >
            <ActionCard
              icon="hospital-building"
              title="Manage clinics and members"
              description="Professionals see only patients linked to their clinics"
              onPress={() => router.push('/admin/clinics')}
            />
          </Section>

          <Section
            title="Audit trail"
            description="Professional actions on records. Clinical note text is never stored here."
          >
            {audit.isLoading ? (
              <LoadingState label="Loading audit trail…" />
            ) : audit.isError ? (
              <Banner tone="danger">{errorMessage(audit.error)}</Banner>
            ) : entries.length === 0 ? (
              <AppText tone="muted">No actions recorded yet.</AppText>
            ) : (
              <Card>
                {entries.map((entry, index) => (
                  <View key={entry.id} style={[styles.row, index > 0 && styles.divider]}>
                    <AppText variant="bodyStrong">{auditActionLabel(entry.action)}</AppText>
                    <AppText variant="caption" tone="muted">
                      {entry.actor_name ?? 'Unknown'} ({entry.actor_role}) ·{' '}
                      {entry.entity_type} #{entry.entity_id} · {formatDateTime(entry.created_at)}
                    </AppText>
                  </View>
                ))}
              </Card>
            )}
          </Section>

          <Section title="Notification automation (n8n)">
            {outbox.data ? (
              <Banner
                tone={outbox.data.delivery_enabled ? 'success' : 'info'}
                title={outbox.data.delivery_enabled ? 'Delivery is on' : 'Delivery is off'}
              >
                {outbox.data.delivery_enabled
                  ? 'Events are signed and sent to the configured n8n webhook. Messages contain no health information.'
                  : 'Events are recorded but not sent. Delivery needs a configured, approved n8n webhook.'}
              </Banner>
            ) : null}
            {outbox.isError ? (
              <Banner tone="danger">{errorMessage(outbox.error)}</Banner>
            ) : events.length ? (
              <Card>
                {events.slice(0, 15).map((event, index) => (
                  <View key={event.id} style={[styles.row, index > 0 && styles.divider]}>
                    <AppText variant="bodyStrong">{event.event_type}</AppText>
                    <AppText variant="caption" tone="muted">
                      {formatDateTime(event.created_at)} · attempts {event.attempts}
                    </AppText>
                    <StatusBadge status={event.status} />
                  </View>
                ))}
              </Card>
            ) : null}
          </Section>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.background },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxxl },
  column: { width: '100%', maxWidth: CONTENT_MAX_WIDTH, alignSelf: 'center', gap: spacing.lg },
  row: { paddingVertical: spacing.sm, gap: 4 },
  divider: { borderTopWidth: 1, borderTopColor: palette.border },
});
