import React, { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { getFamilyHealthPassport } from '../src/api';
import { errorMessage } from '../src/lib/errors';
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
  spacing,
} from '../src/ui';

type FamilyMember = {
  person_id: number;
  name: string;
  type: 'adult' | 'child';
  completed: string[];
  due: string[];
  care_gaps: string[];
  screening_record_count: number;
  referrals: {
    id: number;
    specialty?: string;
    status: string;
    created_at?: string | null;
  }[];
};

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

function ItemList({
  title,
  items,
  icon,
  color,
  empty,
}: {
  title: string;
  items: string[];
  icon: IconName;
  color: string;
  empty?: string;
}) {
  if (!items.length && !empty) return null;
  return (
    <View style={{ gap: spacing.xs }}>
      <AppText variant="label" tone="primary" accessibilityRole="header">
        {title}
      </AppText>
      {items.length ? (
        items.map((item) => (
          <View key={item} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.xs }}>
            <MaterialCommunityIcons name={icon} size={20} color={color} style={{ marginTop: 2 }} />
            <AppText style={{ flex: 1 }}>{item}</AppText>
          </View>
        ))
      ) : (
        <AppText tone="muted">{empty}</AppText>
      )}
    </View>
  );
}

export default function FamilyPassportScreen() {
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      const { data } = await getFamilyHealthPassport();
      setMembers(data.family || []);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to load your health passport. Please try again.'));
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
          title="Family health passport"
          subtitle="Your connected prevention journey"
          fallbackHref="/"
        />
      }
    >
      <Card tone="tinted">
        <AppText variant="heading">One view of recorded care</AppText>
        <AppText>
          Review saved assessments, follow-up, and known next steps for profiles linked to your
          account. Only connected records are shown; missing data does not prove a visit was
          missed.
        </AppText>
      </Card>

      {loading ? (
        <LoadingState label="Loading your passport…" />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : members.length === 0 ? (
        <EmptyState
          icon="card-account-details-outline"
          title="No profile linked yet"
          message="Complete an adult or child profile to start your passport."
        />
      ) : (
        members.map((member) => (
          <Card key={member.person_id}>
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
                <MaterialCommunityIcons
                  name={member.type === 'adult' ? 'account-heart-outline' : 'human-baby-changing-table'}
                  size={26}
                  color={palette.primary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <AppText variant="heading" accessibilityRole="header">
                  {member.name}
                </AppText>
                <AppText variant="caption" tone="muted">
                  {member.type === 'adult' ? 'Adult health journey' : 'Child development journey'}
                </AppText>
              </View>
            </View>

            <ItemList
              title="Completed and recorded"
              items={member.completed}
              icon="check-circle-outline"
              color={palette.success}
              empty="No completed screening records are connected yet."
            />
            <ItemList
              title="Available next steps"
              items={member.due}
              icon="circle-outline"
              color={palette.primary}
            />
            <ItemList
              title="Follow-up to close"
              items={member.care_gaps}
              icon="arrow-right-circle-outline"
              color={palette.warning}
            />

            <AppText variant="caption" tone="muted">
              {member.screening_record_count} screening record
              {member.screening_record_count === 1 ? '' : 's'} linked
            </AppText>
          </Card>
        ))
      )}

      {!loading && !error ? (
        <Button label="Refresh passport" icon="refresh" variant="ghost" onPress={load} />
      ) : null}

      <AppText variant="caption" tone="muted" align="center">
        This passport summarises recorded preventive care. It does not diagnose disease, calculate
        a family risk score, or replace clinician review. Cognitive screening remains unavailable
        until an approved instrument and authorisation are in place.
      </AppText>
    </Page>
  );
}
