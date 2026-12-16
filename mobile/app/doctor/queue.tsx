import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { getReviewQueue, ReviewQueueItem } from '../../src/api';
import { errorMessage } from '../../src/lib/errors';
import { formatDate } from '../../src/lib/format';
import { formatAge } from '../../src/lib/validation';
import {
  AppText,
  Card,
  ChoiceGroup,
  EmptyState,
  ErrorState,
  LoadingState,
  Page,
  ScreenHeader,
  StatusBadge,
  TextField,
  palette,
  spacing,
} from '../../src/ui';

type Category = 'all' | 'child' | 'adult';
type Status = 'all' | 'pending' | 'reviewed';

function useDebounced<T>(value: T, ms = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

function QueueRow({ item }: { item: ReviewQueueItem }) {
  const open = () => {
    if (item.category === 'child' && item.screening_id) {
      router.push(`/doctor/screening/${item.screening_id}`);
    } else {
      router.push({ pathname: '/doctor/adult-reviews', params: { person: String(item.person_id) } });
    }
  };
  const age =
    item.category === 'child'
      ? item.age_months != null
        ? formatAge(item.age_months)
        : null
      : item.age != null
        ? `${item.age} years`
        : null;

  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={`${item.person_name}, ${item.title}, ${item.pending_review ? 'awaiting review' : 'reviewed'}`}
      style={({ pressed }) => [pressed && { opacity: 0.85 }]}
    >
      <Card style={styles.row}>
        <MaterialCommunityIcons
          name={item.category === 'child' ? 'baby-face-outline' : 'head-heart-outline'}
          size={28}
          color={palette.primary}
        />
        <View style={styles.rowText}>
          <AppText variant="bodyStrong">{item.person_name}</AppText>
          <AppText variant="caption" tone="muted">
            {item.title}
            {age ? ` · ${age}` : ''}
          </AppText>
          <AppText variant="caption" tone="muted">
            Submitted {formatDate(item.submitted_at)}
          </AppText>
          <StatusBadge status={item.pending_review ? 'PENDING_REVIEW' : 'REVIEWED'} />
        </View>
        <MaterialCommunityIcons name="chevron-right" size={24} color={palette.textMuted} />
      </Card>
    </Pressable>
  );
}

export default function ReviewQueue() {
  const [category, setCategory] = useState<Category>('all');
  const [status, setStatus] = useState<Status>('pending');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());

  const query = useQuery({
    queryKey: ['review-queue', category, status, q],
    queryFn: async () =>
      (await getReviewQueue({ category, status, q: q || undefined })).data,
  });

  return (
    <Page
      header={
        <ScreenHeader
          title="Review queue"
          subtitle="Oldest submissions first"
          fallbackHref="/doctor/dashboard"
        />
      }
    >
      <TextField
        label="Search by name or record number"
        value={search}
        onChangeText={setSearch}
        autoCapitalize="none"
        returnKeyType="search"
      />
      <ChoiceGroup
        label="Pathway"
        horizontal
        value={category}
        onChange={(v) => setCategory(v as Category)}
        choices={[
          { value: 'all', label: 'All' },
          { value: 'child', label: 'Child' },
          { value: 'adult', label: 'Adult' },
        ]}
      />
      <ChoiceGroup
        label="Review status"
        horizontal
        value={status}
        onChange={(v) => setStatus(v as Status)}
        choices={[
          { value: 'pending', label: 'Awaiting review' },
          { value: 'reviewed', label: 'Reviewed' },
          { value: 'all', label: 'All' },
        ]}
      />

      {query.isLoading ? (
        <LoadingState label="Loading submissions…" />
      ) : query.isError ? (
        <ErrorState message={errorMessage(query.error)} onRetry={query.refetch} />
      ) : query.data && query.data.items.length ? (
        <View style={styles.list}>
          <AppText variant="caption" tone="muted" accessibilityLiveRegion="polite">
            {query.data.count} result{query.data.count === 1 ? '' : 's'}
          </AppText>
          {query.data.items.map((item) => (
            <QueueRow key={item.queue_id} item={item} />
          ))}
        </View>
      ) : (
        <EmptyState
          icon="check-all"
          title={status === 'pending' ? 'Nothing awaiting review' : 'No matching submissions'}
          message="Try a different filter or search."
        />
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowText: { flex: 1, gap: 4 },
});
