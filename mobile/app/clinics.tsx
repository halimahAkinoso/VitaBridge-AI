import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  ClinicLink,
  MyClinicsOverview,
  acceptClinicRequest,
  allowFullHistory,
  declineClinicRequest,
  endClinicLink,
  getMyClinics,
  redeemClinicCode,
} from '../src/api';
import { useAuth } from '../src/auth/AuthContext';
import { homeFor } from '../src/auth/routes';
import { GuardianStatus, useSelectedChildStore } from '../src/features/children';
import { errorMessage } from '../src/lib/errors';
import { formatClinicCode, formatDate, linkSourceLabel } from '../src/lib/format';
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
  Section,
  StatusBadge,
  TextField,
  palette,
  spacing,
} from '../src/ui';

const NEW_CHILD = 'new';

type Profile = MyClinicsOverview['profiles'][number];

function ConsentBox({
  checked,
  onChange,
  error,
  guardian,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  error?: string;
  guardian: boolean;
}) {
  return (
    <ChoiceGroup
      label="Your agreement"
      multiple
      value={checked ? ['yes'] : []}
      onChange={(value) => onChange((value as string[]).includes('yes'))}
      error={error}
      choices={[
        {
          value: 'yes',
          label: guardian
            ? "I am this child's parent or legal guardian and I agree that this clinic's healthcare professionals can see the child's VitaBridge records."
            : "I agree that this clinic's healthcare professionals can see my VitaBridge records.",
          description: 'You can end this at any time on this screen.',
        },
      ]}
    />
  );
}

function ChildPicker({
  profiles,
  value,
  onChange,
  allowNew,
  error,
}: {
  profiles: Profile[];
  value: string;
  onChange: (value: string) => void;
  allowNew: boolean;
  error?: string;
}) {
  const choices = profiles.map((p) => ({ value: String(p.id), label: p.name }));
  if (allowNew) {
    choices.push({
      value: NEW_CHILD,
      label: 'A child not listed here',
      description: 'Choose this if the clinic registered your child and gave you a code.',
    } as (typeof choices)[number]);
  }
  return (
    <ChoiceGroup
      label="Which child is this for?"
      value={value}
      onChange={(next) => onChange(next as string)}
      choices={choices}
      error={error}
    />
  );
}

function RedeemCard({ overview, guardian }: { overview: MyClinicsOverview; guardian: boolean }) {
  const queryClient = useQueryClient();
  const { user, refreshProfileStatus } = useAuth();
  const selectChild = useSelectedChildStore((state) => state.select);
  const [code, setCode] = useState('');
  const [childChoice, setChildChoice] = useState(
    overview.profiles[0] ? String(overview.profiles[0].id) : NEW_CHILD
  );
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState('');

  const mutation = useMutation({
    mutationFn: () =>
      redeemClinicCode({
        code,
        consent: true,
        ...(guardian && childChoice !== NEW_CHILD ? { person_id: Number(childChoice) } : {}),
      }),
    onSuccess: async ({ data }) => {
      setDone(
        data.status === 'CLAIMED'
          ? `${data.person_name}'s profile from ${data.clinic_name} is now on your account.`
          : `${data.person_name} is now connected to ${data.clinic_name}.`
      );
      setCode('');
      setConsent(false);
      if (guardian) selectChild(data.person_id);
      await refreshProfileStatus();
      queryClient.invalidateQueries({ queryKey: ['my-clinics'] });
      queryClient.invalidateQueries({ queryKey: ['children', user?.id] });
    },
  });

  const submit = () => {
    const next: Record<string, string> = {};
    if (formatClinicCode(code).replace('-', '').length !== 10) {
      next.code = 'Enter the 10-character code, for example ABCDE-23456.';
    }
    if (!consent) next.consent = 'Please confirm to continue.';
    setErrors(next);
    setDone('');
    if (Object.keys(next).length === 0) mutation.mutate();
  };

  return (
    <Card>
      <AppText variant="heading">Enter a clinic code</AppText>
      <AppText tone="muted">
        A clinic gives you a code when it registers you{guardian ? ' or your child' : ''}, or
        when it invites you to connect.
      </AppText>
      <TextField
        label="Clinic code"
        value={code}
        onChangeText={(text) => setCode(formatClinicCode(text))}
        autoCapitalize="characters"
        autoCorrect={false}
        placeholder="ABCDE-23456"
        error={errors.code}
      />
      {guardian ? (
        <ChildPicker
          profiles={overview.profiles}
          value={childChoice}
          onChange={setChildChoice}
          allowNew
        />
      ) : null}
      <ConsentBox checked={consent} onChange={setConsent} error={errors.consent} guardian={guardian} />
      {mutation.isError ? <Banner tone="danger">{errorMessage(mutation.error)}</Banner> : null}
      {done ? <Banner tone="success">{done}</Banner> : null}
      <Button
        label="Use code"
        icon="ticket-confirmation-outline"
        onPress={submit}
        loading={mutation.isPending}
        loadingLabel="Checking code…"
      />
    </Card>
  );
}

function RequestCard({
  request,
  profiles,
  guardian,
}: {
  request: MyClinicsOverview['requests'][number];
  profiles: Profile[];
  guardian: boolean;
}) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [childChoice, setChildChoice] = useState(profiles[0] ? String(profiles[0].id) : '');
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState('');
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['my-clinics'] });
    queryClient.invalidateQueries({ queryKey: ['children', user?.id] });
  };
  const accept = useMutation({
    mutationFn: () =>
      acceptClinicRequest(request.id, {
        consent: true,
        ...(guardian ? { person_id: Number(childChoice) } : {}),
      }),
    onSuccess: refresh,
  });
  const decline = useMutation({ mutationFn: () => declineClinicRequest(request.id), onSuccess: refresh });

  const onAccept = () => {
    if (!consent) {
      setError('Please confirm to continue.');
      return;
    }
    setError('');
    accept.mutate();
  };

  return (
    <Card>
      <AppText variant="heading">{request.clinic_name}</AppText>
      {request.clinic_location ? <AppText tone="muted">{request.clinic_location}</AppText> : null}
      <AppText>
        This clinic asked to connect {guardian ? "to one of your children's profiles" : 'to your profile'}.
        Its healthcare professionals will see the saved records only if you accept.
      </AppText>
      {guardian ? (
        profiles.length ? (
          <ChildPicker profiles={profiles} value={childChoice} onChange={setChildChoice} allowNew={false} />
        ) : (
          <Banner tone="warning">Add your child's profile first, then come back to accept.</Banner>
        )
      ) : null}
      <ConsentBox checked={consent} onChange={setConsent} error={error} guardian={guardian} />
      {accept.isError ? <Banner tone="danger">{errorMessage(accept.error)}</Banner> : null}
      {decline.isError ? <Banner tone="danger">{errorMessage(decline.error)}</Banner> : null}
      <View style={styles.row}>
        <Button
          label="Accept"
          icon="check"
          onPress={onAccept}
          loading={accept.isPending}
          disabled={guardian && !profiles.length}
        />
        <Button
          label="Decline"
          variant="secondary"
          onPress={() => decline.mutate()}
          loading={decline.isPending}
        />
      </View>
      {request.expires_at ? (
        <AppText variant="caption" tone="muted">
          Expires {formatDate(request.expires_at)}
        </AppText>
      ) : null}
    </Card>
  );
}

function LinkRow({
  link,
  onEnd,
  onAllowFull,
}: {
  link: ClinicLink;
  onEnd: (link: ClinicLink) => void;
  onAllowFull: (link: ClinicLink) => void;
}) {
  const active = link.status === 'ACTIVE';
  const referralOnly = active && link.access_scope === 'REFERRAL';
  return (
    <View style={[styles.link, !active && styles.linkEnded, referralOnly && styles.linkStacked]}>
      <View style={styles.linkText}>
        <AppText variant="bodyStrong">{link.clinic_name}</AppText>
        <AppText variant="caption" tone="muted">
          {linkSourceLabel(link.source)} · {active ? `since ${formatDate(link.since)}` : `ended ${formatDate(link.ended_at)}`}
        </AppText>
        {referralOnly ? (
          <>
            <StatusBadge status="REFERRAL" />
            <AppText variant="caption" tone="muted">
              This clinic sees only what was shared with the referral and anything recorded since,
              not the earlier history.
            </AppText>
          </>
        ) : null}
      </View>
      {active ? (
        <View style={styles.linkActions}>
          {referralOnly ? (
            <Button label="Allow full history" variant="ghost" icon="folder-account-outline" onPress={() => onAllowFull(link)} />
          ) : null}
          <Button label="End" variant="ghost" icon="link-variant-off" onPress={() => onEnd(link)} />
        </View>
      ) : (
        <StatusBadge status="ENDED" />
      )}
    </View>
  );
}

export default function ClinicsScreen() {
  const { user, profileComplete } = useAuth();
  const guardian = user?.role === 'parent';
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['my-clinics'], queryFn: async () => (await getMyClinics()).data });
  const [ending, setEnding] = useState<ClinicLink | null>(null);
  const [widening, setWidening] = useState<ClinicLink | null>(null);
  const fullMutation = useMutation({
    mutationFn: (link: ClinicLink) => allowFullHistory(link.link_id),
    onSuccess: () => {
      setWidening(null);
      queryClient.invalidateQueries({ queryKey: ['my-clinics'] });
    },
  });
  const endMutation = useMutation({
    mutationFn: (link: ClinicLink) => endClinicLink(link.link_id),
    onSuccess: () => {
      setEnding(null);
      queryClient.invalidateQueries({ queryKey: ['my-clinics'] });
      queryClient.invalidateQueries({ queryKey: ['children', user?.id] });
    },
  });

  const header = (
    <ScreenHeader
      title="Clinics"
      subtitle={guardian ? "Who can see your children's records" : 'Who can see your records'}
      fallbackHref={homeFor(user?.role, profileComplete ?? true)}
    />
  );

  if (query.isLoading) {
    return (
      <Page header={header}>
        <LoadingState label="Loading clinic connections…" />
      </Page>
    );
  }
  if (query.isError || !query.data) {
    return (
      <Page header={header}>
        <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} />
      </Page>
    );
  }
  const overview = query.data;

  return (
    <Page header={header}>
      <Banner tone="info">
        Only clinics listed here as active can see {guardian ? "a child's" : 'your'} saved records.
        Ending a connection stops that clinic's access straight away.
      </Banner>

      {overview.requests.length ? (
        <Section title="Requests waiting for you">
          {overview.requests.map((request) => (
            <RequestCard key={request.id} request={request} profiles={overview.profiles} guardian={guardian} />
          ))}
        </Section>
      ) : null}

      <Section title={guardian ? 'Your children' : 'Your profile'}>
        {overview.profiles.length === 0 ? (
          <EmptyState
            icon="account-outline"
            title="No profile yet"
            message="Create a profile, or enter a code if a clinic registered you."
            action={
              <Button
                label="Create a profile"
                variant="secondary"
                onPress={() => router.push(guardian ? '/child/profile' : '/adult/profile')}
              />
            }
          />
        ) : (
          overview.profiles.map((profile) => (
            <Card key={profile.id}>
              <AppText variant="heading">{profile.name}</AppText>
              {guardian ? <GuardianStatus child={profile} /> : null}
              {profile.clinics.length === 0 ? (
                <AppText tone="muted">Not connected to any clinic.</AppText>
              ) : (
                profile.clinics.map((link) => (
                  <LinkRow key={link.link_id} link={link} onEnd={setEnding} onAllowFull={setWidening} />
                ))
              )}
            </Card>
          ))
        )}
      </Section>

      {overview.referrals.length ? (
        <Section
          title="Referrals between clinics"
          description="The receiving clinic sees records only after it accepts, and then only what was shared with the referral unless you allow the full history."
        >
          {overview.referrals.map((ref) => (
            <Card key={ref.id}>
              <AppText variant="bodyStrong">{ref.person_name}</AppText>
              <AppText tone="muted">
                {ref.from_clinic_name} → {ref.to_clinic_name}
                {ref.specialty ? ` · ${ref.specialty}` : ''}
              </AppText>
              {ref.status === 'PENDING' ? (
                <StatusBadge status="PENDING" label="Waiting for the receiving clinic" />
              ) : (
                <StatusBadge status={ref.status} />
              )}
            </Card>
          ))}
        </Section>
      ) : null}

      <Section title="Add a clinic">
        <RedeemCard overview={overview} guardian={guardian} />
      </Section>

      <ConfirmDialog
        visible={ending !== null}
        title="End this clinic connection?"
        message={
          ending
            ? `${ending.clinic_name} will no longer be able to see these records. Records the clinic already holds outside VitaBridge are not affected. To reconnect later, ask the clinic for a new code.`
            : ''
        }
        confirmLabel="End connection"
        destructive
        loading={endMutation.isPending}
        onConfirm={() => ending && endMutation.mutate(ending)}
        onCancel={() => setEnding(null)}
      />
      {endMutation.isError ? <Banner tone="danger">{errorMessage(endMutation.error)}</Banner> : null}
      <ConfirmDialog
        visible={widening !== null}
        title="Share the full history?"
        message={
          widening
            ? `${widening.clinic_name} will be able to see all saved screenings and reviews for this profile, including those from before the referral. You can end the connection at any time.`
            : ''
        }
        confirmLabel="Share full history"
        loading={fullMutation.isPending}
        onConfirm={() => widening && fullMutation.mutate(widening)}
        onCancel={() => setWidening(null)}
      />
      {fullMutation.isError ? <Banner tone="danger">{errorMessage(fullMutation.error)}</Banner> : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: palette.border,
  },
  linkEnded: { opacity: 0.7 },
  linkText: { flex: 1, gap: 2 },
  // Referral-only links have two actions and an explanation: stack them.
  linkStacked: { flexDirection: 'column', alignItems: 'stretch' },
  linkActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
});
