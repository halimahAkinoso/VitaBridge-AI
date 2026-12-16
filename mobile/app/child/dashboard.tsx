import React, { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';

import {
  ActionCard,
  AppText,
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  Page,
  Section,
  spacing,
} from '../../src/ui';
import { DashboardTopBar } from '../../src/features/DashboardTopBar';
import {
  ChildSwitcher,
  GuardianStatus,
  childAgeLabel,
  useChildren,
} from '../../src/features/children';
import { errorMessage } from '../../src/lib/errors';

export default function ParentDashboard() {
  const { children, selected, select, isLoading, isError, error, refetch } =
    useChildren();

  useFocusEffect(
    useCallback(() => {
      refetch();
    }, [refetch])
  );

  const childQuery = selected ? `?childId=${selected.id}` : '';

  let body: React.ReactNode;
  if (isLoading) {
    body = <LoadingState label="Loading your children's profiles…" />;
  } else if (isError) {
    body = <ErrorState message={errorMessage(error)} onRetry={() => refetch()} />;
  } else if (!selected) {
    body = (
      <EmptyState
        icon="baby-face-outline"
        title="Add your child's profile"
        message="Create a profile to start recording development observations."
        action={
          <Button label="Add a child" icon="plus" onPress={() => router.push('/child/profile')} />
        }
      />
    );
  } else {
    const age = childAgeLabel(selected);
    body = (
      <>
        <Section
          title={children.length > 1 ? 'Your children' : 'Your child'}
          description={
            children.length > 1 ? 'Choose a child. Everything below is for that child.' : undefined
          }
        >
          <ChildSwitcher children={children} selectedId={selected.id} onSelect={select} />
          <Card>
            <AppText variant="heading">{selected.name}</AppText>
            {age ? <AppText tone="muted">{age}</AppText> : null}
            <View style={styles.meta}>
              <GuardianStatus child={selected} />
              <AppText variant="caption" tone="muted">
                {selected.active_clinic_count === 0
                  ? 'Not linked to a clinic'
                  : selected.active_clinic_count === 1
                    ? 'Linked to 1 clinic'
                    : `Linked to ${selected.active_clinic_count} clinics`}
              </AppText>
            </View>
            <View style={styles.row}>
              <Button
                label="Edit profile"
                variant="secondary"
                icon="pencil-outline"
                onPress={() => router.push(`/child/profile${childQuery}`)}
              />
              <Button
                label="Add another child"
                variant="ghost"
                icon="plus"
                onPress={() => router.push('/child/profile?mode=add')}
              />
            </View>
          </Card>
        </Section>

        <Section title={`For ${selected.name}`}>
          <ActionCard
            icon="clipboard-edit-outline"
            title="Record a development observation"
            description="Answer age-appropriate questions. Your answers are saved as you go."
            onPress={() => router.push('/screening/instruments')}
          />
          <ActionCard
            icon="clipboard-text-clock-outline"
            title="Observation history"
            description="Saved observations and whether a professional has reviewed them."
            onPress={() => router.push(`/screening/history${childQuery}`)}
          />
          <ActionCard
            icon="chat-processing-outline"
            title="Ask Nura"
            description="Questions about saved records and what to discuss with your care team."
            onPress={() => router.push('/ai-assistant')}
          />
        </Section>

        <Section title="Family and care">
          <ActionCard
            icon="hospital-building"
            title="Clinics"
            description="See which clinics can view each child's records, accept requests or enter a clinic code."
            onPress={() => router.push('/clinics')}
          />
          <ActionCard
            icon="passport"
            title="Family health passport"
            description="Preventive care and follow-up for every profile on your account."
            onPress={() => router.push('/passport')}
          />
        </Section>
      </>
    );
  }

  return (
    <Page>
      <DashboardTopBar subtitle="Child development" />
      {body}
    </Page>
  );
}

const styles = StyleSheet.create({
  meta: { gap: spacing.xs, marginTop: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
});
