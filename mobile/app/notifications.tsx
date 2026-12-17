import React, { useCallback } from 'react';
import { View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { isFollowUp, useNotifications } from '../src/features/home';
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
  radius,
  spacing,
  tints,
} from '../src/ui';

/**
 * Reminders and follow-ups for one profile. They are worked out from saved
 * records each time (missing steps, today's check-in, open referrals), so
 * there is nothing to mark as read: finishing the step clears it.
 */
export default function NotificationsScreen() {
  const params = useLocalSearchParams<{ personId?: string }>();
  const personId = Number(params.personId);
  const { data, isLoading, isError, error, refetch } = useNotifications(
    Number.isInteger(personId) && personId > 0 ? personId : null
  );

  useFocusEffect(
    useCallback(() => {
      refetch();
    }, [refetch])
  );

  const items = data ?? [];

  return (
    <Page header={<ScreenHeader title="Notifications" subtitle="Reminders and follow-ups" fallbackHref="/" />}>
      {!personId ? (
        <ErrorState message="Open notifications from your home screen." />
      ) : isLoading ? (
        <LoadingState label="Loading notifications…" />
      ) : isError ? (
        <ErrorState message={errorMessage(error)} onRetry={() => refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon="bell-check-outline"
          title="You're all caught up"
          message="There are no reminders or follow-ups for this profile right now."
        />
      ) : (
        items.map((item) => {
          const followUp = isFollowUp(item);
          const tint = followUp ? tints.peach : tints.mint;
          return (
            <Card key={item.id}>
              <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }}>
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: radius.md,
                    backgroundColor: tint.bg,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <MaterialCommunityIcons
                    name={followUp ? 'calendar-account-outline' : 'bell-ring-outline'}
                    size={22}
                    color={tint.fg}
                  />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText variant="overline" tone="muted">
                    {followUp ? 'FOLLOW-UP' : 'REMINDER'}
                  </AppText>
                  <AppText variant="bodyStrong">{item.title}</AppText>
                  <AppText tone="muted">{item.body}</AppText>
                </View>
              </View>
              {item.action ? (
                <Button
                  label={followUp ? 'View referral' : 'Open'}
                  variant="secondary"
                  icon="arrow-right"
                  iconPosition="right"
                  onPress={() => router.push(item.action as never)}
                />
              ) : null}
            </Card>
          );
        })
      )}
      <AppText variant="caption" tone="muted" align="center">
        These reminders appear in the app only.
      </AppText>
    </Page>
  );
}
