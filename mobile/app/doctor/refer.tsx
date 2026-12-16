import React, { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { createClinicReferral, getClinicDirectory, getClinics } from '../../src/api';
import { errorMessage } from '../../src/lib/errors';
import {
  AppText,
  Banner,
  Button,
  Card,
  ChoiceGroup,
  ErrorState,
  LoadingState,
  Page,
  ScreenHeader,
  TextField,
} from '../../src/ui';

/**
 * Refer a patient from one of my clinics to another clinic. The receiving
 * clinic sees the patient's records only after one of its members accepts.
 */
export default function ReferToClinic() {
  const params = useLocalSearchParams<{ clinicId?: string; personId?: string; name?: string }>();
  const personId = Number(params.personId);
  const queryClient = useQueryClient();
  const mine = useQuery({ queryKey: ['clinics'], queryFn: async () => (await getClinics()).data.clinics });
  const directory = useQuery({
    queryKey: ['clinic-directory'],
    queryFn: async () => (await getClinicDirectory()).data.clinics,
  });

  const [fromId, setFromId] = useState(params.clinicId ?? '');
  const [toId, setToId] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [reason, setReason] = useState('');
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const from = fromId || (mine.data?.length === 1 ? String(mine.data[0].id) : '');
  const mutation = useMutation({
    mutationFn: () =>
      createClinicReferral(Number(from), {
        person_id: personId,
        to_clinic_id: Number(toId),
        reason: reason.trim(),
        specialty: specialty.trim() || undefined,
        consent_attested: true,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['clinic-referrals'] }),
  });

  const header = (
    <ScreenHeader
      title="Refer to another clinic"
      subtitle={params.name ? decodeURIComponent(params.name) : undefined}
      fallbackHref="/doctor/clinics"
    />
  );

  if (mine.isLoading || directory.isLoading) {
    return (
      <Page header={header}>
        <LoadingState label="Loading clinics…" />
      </Page>
    );
  }
  if (mine.isError || directory.isError) {
    return (
      <Page header={header}>
        <ErrorState message={errorMessage(mine.error ?? directory.error)} onRetry={() => { mine.refetch(); directory.refetch(); }} />
      </Page>
    );
  }

  if (mutation.data) {
    const ref = mutation.data.data;
    return (
      <Page header={header}>
        <Banner tone="success" title="Referral sent">
          {ref.to_clinic_name} can now see that {ref.person_name} has been referred, with your
          reason. If they accept, they see only the latest screening you can see and anything recorded
          afterwards, not the full history, unless the patient or guardian allows it.
        </Banner>
        <Button label="Back to clinic patients" onPress={() => router.replace('/doctor/clinics')} />
      </Page>
    );
  }

  const targets = (directory.data ?? []).filter((c) => String(c.id) !== from);

  const submit = () => {
    const next: Record<string, string> = {};
    if (!from) next.from = 'Choose your clinic.';
    if (!toId) next.to = 'Choose the receiving clinic.';
    if (reason.trim().length < 3) next.reason = 'Give a short reason for the receiving clinic.';
    if (!consent) next.consent = 'The patient or guardian must agree first.';
    setErrors(next);
    if (Object.keys(next).length === 0) mutation.mutate();
  };

  return (
    <Page
      header={header}
      footer={<Button label="Send referral" onPress={submit} loading={mutation.isPending} fullWidth />}
    >
      {(mine.data?.length ?? 0) > 1 ? (
        <ChoiceGroup
          label="Referring from"
          value={from}
          onChange={(value) => setFromId(value as string)}
          error={errors.from}
          choices={(mine.data ?? []).map((c) => ({ value: String(c.id), label: c.name }))}
        />
      ) : null}
      <Card>
        {targets.length ? (
          <ChoiceGroup
            label="Receiving clinic"
            value={toId}
            onChange={(value) => setToId(value as string)}
            error={errors.to}
            choices={targets.map((c) => ({
              value: String(c.id),
              label: c.name,
              description: c.location ?? undefined,
            }))}
          />
        ) : (
          <AppText tone="muted">There are no other active clinics to refer to.</AppText>
        )}
      </Card>
      <TextField label="Specialty (optional)" value={specialty} onChangeText={setSpecialty} />
      <TextField
        label="Reason for referral"
        hint="The receiving clinic sees this before deciding. Keep it to what they need."
        value={reason}
        onChangeText={setReason}
        multiline
        error={errors.reason}
        required
      />
      <ChoiceGroup
        label="Consent"
        multiple
        value={consent ? ['yes'] : []}
        onChange={(value) => setConsent((value as string[]).includes('yes'))}
        error={errors.consent}
        choices={[
          {
            value: 'yes',
            label:
              'The patient, or for a child the parent or legal guardian, agreed to this referral and to the receiving clinic seeing their VitaBridge records.',
          },
        ]}
      />
      {mutation.isError ? <Banner tone="danger">{errorMessage(mutation.error)}</Banner> : null}
    </Page>
  );
}
