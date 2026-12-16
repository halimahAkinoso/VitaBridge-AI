import React, { useEffect, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  getNotificationPreferences,
  NotificationPreferences,
  saveNotificationPreferences,
} from '../api';
import { errorMessage } from '../lib/errors';
import { AppText, Banner, Button, Card, LoadingState, palette, spacing } from '../ui';

const KEY = ['notification-preferences'];

/**
 * Notifications are opt-in. Messages never contain health details; they only
 * say that something is ready in the app.
 */
export function NotificationPreferencesCard() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: KEY,
    queryFn: async () => (await getNotificationPreferences()).data,
  });
  const [draft, setDraft] = useState<NotificationPreferences | null>(null);

  useEffect(() => {
    if (query.data) setDraft(query.data);
  }, [query.data]);

  const save = useMutation({
    mutationFn: async (value: NotificationPreferences) =>
      (
        await saveNotificationPreferences({
          reminders_opt_in: value.reminders_opt_in,
          review_updates_opt_in: value.review_updates_opt_in,
        })
      ).data,
    onSuccess: (data) => queryClient.setQueryData(KEY, data),
  });

  if (query.isLoading || !draft) {
    if (query.isError) {
      return (
        <Banner tone="danger" title="Could not load notification settings">
          {errorMessage(query.error)}
        </Banner>
      );
    }
    return <LoadingState label="Loading notification settings…" />;
  }

  const dirty =
    query.data?.reminders_opt_in !== draft.reminders_opt_in ||
    query.data?.review_updates_opt_in !== draft.review_updates_opt_in;

  const row = (
    key: 'reminders_opt_in' | 'review_updates_opt_in',
    title: string,
    description: string
  ) => (
    <View style={styles.row}>
      <View style={styles.text}>
        <AppText variant="bodyStrong">{title}</AppText>
        <AppText variant="caption" tone="muted">
          {description}
        </AppText>
      </View>
      <Switch
        value={draft[key]}
        onValueChange={(value) => setDraft({ ...draft, [key]: value })}
        trackColor={{ true: palette.primary, false: palette.borderStrong }}
        accessibilityLabel={title}
      />
    </View>
  );

  return (
    <Card>
      {row(
        'reminders_opt_in',
        'Follow-up reminders',
        'Reminders to complete a check-in or a recommended next step.'
      )}
      {row(
        'review_updates_opt_in',
        'Review updates',
        'Tells you when a healthcare professional has reviewed a submission.'
      )}
      <AppText variant="caption" tone="muted" style={styles.note}>
        Messages never include health details. They only ask you to open
        VitaBridge.
      </AppText>
      {save.isError ? (
        <Banner tone="danger">{errorMessage(save.error)}</Banner>
      ) : null}
      {save.isSuccess && !dirty ? (
        <Banner tone="success">Notification settings saved.</Banner>
      ) : null}
      {dirty ? (
        <Button
          label="Save notification settings"
          loading={save.isPending}
          loadingLabel="Saving…"
          onPress={() => save.mutate(draft)}
        />
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  text: { flex: 1 },
  note: { marginVertical: spacing.sm },
});
