import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  Clinic,
  ClinicPatient,
  createClinicInvitation,
  endClinicPatient,
  getClinicInvitations,
  getClinicPatients,
  getClinics,
  reissueClaimCode,
  revokeClinicInvitation,
  verifyGuardian,
} from '../../src/api';
import { ClinicMembersCard, CodeReveal, MEMBER_ROLE_LABEL } from '../../src/features/clinicUi';
import { errorMessage } from '../../src/lib/errors';
import { consentBasisLabel, formatDate, linkSourceLabel } from '../../src/lib/format';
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
  TOUCH_TARGET,
  palette,
  radius,
  spacing,
} from '../../src/ui';

function ClinicChooser({
  clinics,
  selectedId,
  onSelect,
}: {
  clinics: Clinic[];
  selectedId: number;
  onSelect: (id: number) => void;
}) {
  if (clinics.length < 2) return null;
  return (
    <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Choose a clinic">
      {clinics.map((clinic) => {
        const active = clinic.id === selectedId;
        return (
          <Pressable
            key={clinic.id}
            onPress={() => onSelect(clinic.id)}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            style={[styles.chip, active && styles.chipActive]}
          >
            <AppText variant="label" tone={active ? 'inverse' : 'default'}>
              {clinic.name}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

function PatientRow({
  clinicId,
  patient,
  canManage,
  onChanged,
}: {
  clinicId: number;
  patient: ClinicPatient;
  canManage: boolean;
  onChanged: () => void;
}) {
  const [verifying, setVerifying] = useState(false);
  const [method, setMethod] = useState<'IN_PERSON_ID_CHECK' | 'DOCUMENT_REVIEW'>('IN_PERSON_ID_CHECK');
  const [confirmed, setConfirmed] = useState(false);
  const [confirmError, setConfirmError] = useState('');
  const [ending, setEnding] = useState(false);

  const code = useMutation({ mutationFn: () => reissueClaimCode(clinicId, patient.person_id) });
  const verify = useMutation({
    mutationFn: () => verifyGuardian(clinicId, patient.person_id, { method, confirmed: true }),
    onSuccess: () => {
      setVerifying(false);
      onChanged();
    },
  });
  const end = useMutation({
    mutationFn: () => endClinicPatient(clinicId, patient.person_id),
    onSuccess: () => {
      setEnding(false);
      onChanged();
    },
  });

  const isChild = patient.profile_type === 'child';
  const verified = patient.guardian_verification?.status === 'VERIFIED_BY_CLINIC';

  return (
    <Card>
      <AppText variant="heading">{patient.name}</AppText>
      <AppText tone="muted">
        {isChild ? 'Child' : 'Adult'}
        {patient.age ? ` · ${patient.age}` : ''} · linked {formatDate(patient.linked_since)}
      </AppText>
      <AppText variant="caption" tone="muted">
        {linkSourceLabel(patient.source)} · {consentBasisLabel(patient.consent_basis)}
      </AppText>
      <View style={styles.badges}>
        {!patient.claimed ? (
          <StatusBadge status="PENDING" label={isChild ? 'Waiting for guardian to claim' : 'Waiting for patient to claim'} />
        ) : null}
        {isChild && patient.claimed ? (
          <StatusBadge status={verified ? 'VERIFIED_BY_CLINIC' : 'SELF_DECLARED'} />
        ) : null}
      </View>

      {code.data ? (
        <CodeReveal
          code={code.data.data.claim_code}
          expiresAt={code.data.data.claim_code_expires_at}
          forWhom={isChild ? 'the guardian' : 'the patient'}
        />
      ) : null}
      {code.isError ? <Banner tone="danger">{errorMessage(code.error)}</Banner> : null}

      {verifying ? (
        <View style={styles.inlineForm}>
          <ChoiceGroup
            label="How did you check?"
            value={method}
            onChange={(value) => setMethod(value as typeof method)}
            choices={[
              { value: 'IN_PERSON_ID_CHECK', label: 'In person, with identity document' },
              { value: 'DOCUMENT_REVIEW', label: 'Reviewed documents (e.g. birth certificate, guardianship order)' },
            ]}
          />
          <ChoiceGroup
            label="Confirmation"
            multiple
            value={confirmed ? ['yes'] : []}
            onChange={(value) => setConfirmed((value as string[]).includes('yes'))}
            error={confirmError}
            choices={[
              {
                value: 'yes',
                label: "I checked the guardian's identity and their legal relationship to this child.",
              },
            ]}
          />
          {verify.isError ? <Banner tone="danger">{errorMessage(verify.error)}</Banner> : null}
          <View style={styles.actions}>
            <Button
              label="Record verification"
              onPress={() => {
                if (!confirmed) {
                  setConfirmError('Please confirm before recording.');
                  return;
                }
                setConfirmError('');
                verify.mutate();
              }}
              loading={verify.isPending}
            />
            <Button label="Cancel" variant="ghost" onPress={() => setVerifying(false)} />
          </View>
        </View>
      ) : (
        <View style={styles.actions}>
          <Button
            label="Refer to another clinic"
            variant="secondary"
            icon="swap-horizontal"
            onPress={() =>
              router.push(
                `/doctor/refer?clinicId=${clinicId}&personId=${patient.person_id}&name=${encodeURIComponent(patient.name)}`
              )
            }
          />
          {!patient.claimed ? (
            <Button label="New claim code" variant="ghost" icon="ticket-outline" onPress={() => code.mutate()} loading={code.isPending} />
          ) : null}
          {isChild && patient.claimed && !verified ? (
            <Button label="Verify guardian" variant="ghost" icon="shield-check-outline" onPress={() => setVerifying(true)} />
          ) : null}
          {canManage ? (
            <Button label="Discharge" variant="ghost" icon="link-variant-off" onPress={() => setEnding(true)} />
          ) : null}
        </View>
      )}

      <ConfirmDialog
        visible={ending}
        title="Discharge from this clinic?"
        message={`Members of this clinic will no longer see ${patient.name}'s records. Other clinics are not affected.`}
        confirmLabel="Discharge"
        destructive
        loading={end.isPending}
        onConfirm={() => end.mutate()}
        onCancel={() => setEnding(false)}
      />
      {end.isError ? <Banner tone="danger">{errorMessage(end.error)}</Banner> : null}
    </Card>
  );
}

function InviteCard({ clinicId, onCreated }: { clinicId: number; onCreated: () => void }) {
  const [profileType, setProfileType] = useState<'adult' | 'child'>('adult');
  const [email, setEmail] = useState('');
  const invite = useMutation({
    mutationFn: () =>
      createClinicInvitation(clinicId, {
        profile_type: profileType,
        ...(email.trim() ? { email: email.trim() } : {}),
      }),
    onSuccess: () => {
      setEmail('');
      onCreated();
    },
  });
  return (
    <Card>
      <AppText>
        For someone who already uses VitaBridge. They enter the code in the app and agree before
        your clinic can see their records.
      </AppText>
      <ChoiceGroup
        label="Whose profile?"
        horizontal
        value={profileType}
        onChange={(value) => setProfileType(value as 'adult' | 'child')}
        choices={[
          { value: 'adult', label: "An adult's own" },
          { value: 'child', label: "A child's (for the guardian)" },
        ]}
      />
      <TextField
        label="Their account email (optional)"
        hint="If it matches an account, the request also appears in their app. We don't tell you whether it matched."
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
      />
      {invite.isError ? <Banner tone="danger">{errorMessage(invite.error)}</Banner> : null}
      {invite.data ? (
        <CodeReveal
          code={invite.data.data.code}
          expiresAt={invite.data.data.expires_at}
          forWhom={profileType === 'child' ? 'the guardian' : 'the patient'}
        />
      ) : null}
      <Button label="Create invitation code" icon="ticket-confirmation-outline" onPress={() => invite.mutate()} loading={invite.isPending} />
    </Card>
  );
}

function CodesCard({ clinicId }: { clinicId: number }) {
  const queryClient = useQueryClient();
  const key = ['clinic-invitations', clinicId];
  const list = useQuery({
    queryKey: key,
    queryFn: async () => (await getClinicInvitations(clinicId)).data.invitations,
  });
  const revoke = useMutation({
    mutationFn: (id: number) => revokeClinicInvitation(clinicId, id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  if (list.isLoading) return <LoadingState label="Loading codes…" />;
  if (list.isError) return <Banner tone="danger">{errorMessage(list.error)}</Banner>;
  const items = list.data ?? [];
  if (!items.length) return <AppText tone="muted">No codes created yet.</AppText>;
  return (
    <Card>
      {items.slice(0, 20).map((inv, index) => (
        <View key={inv.id} style={[styles.codeRow, index > 0 && styles.divider]}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="bodyStrong">
              {inv.kind === 'CLAIM_PROFILE'
                ? `Claim code${inv.person_name ? ` for ${inv.person_name}` : ''}`
                : `Invitation (${inv.profile_type === 'child' ? 'child' : 'adult'})${inv.addressed ? ' · sent in app' : ''}`}
            </AppText>
            <AppText variant="caption" tone="muted">
              Created {formatDate(inv.created_at)} · expires {formatDate(inv.expires_at)}
            </AppText>
            <StatusBadge status={inv.status} />
          </View>
          {inv.status === 'PENDING' ? (
            <Button label="Cancel" variant="ghost" onPress={() => revoke.mutate(inv.id)} />
          ) : null}
        </View>
      ))}
      {revoke.isError ? <Banner tone="danger">{errorMessage(revoke.error)}</Banner> : null}
    </Card>
  );
}

export default function DoctorClinics() {
  const queryClient = useQueryClient();
  const clinics = useQuery({ queryKey: ['clinics'], queryFn: async () => (await getClinics()).data.clinics });
  const [chosenId, setChosenId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const clinic = clinics.data?.find((c) => c.id === chosenId) ?? clinics.data?.[0] ?? null;
  const patientsKey = ['clinic-patients', clinic?.id, search.trim()];
  const patients = useQuery({
    queryKey: patientsKey,
    queryFn: async () => (await getClinicPatients(clinic!.id, search.trim() || undefined)).data.patients,
    enabled: Boolean(clinic),
  });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['clinic-patients'] });
    queryClient.invalidateQueries({ queryKey: ['clinic-invitations'] });
    queryClient.invalidateQueries({ queryKey: ['doctor-dashboard'] });
  };

  const header = <ScreenHeader title="Clinic patients" subtitle={clinic?.name} fallbackHref="/doctor/dashboard" />;

  if (clinics.isLoading) {
    return (
      <Page header={header}>
        <LoadingState label="Loading your clinics…" />
      </Page>
    );
  }
  if (clinics.isError) {
    return (
      <Page header={header}>
        <ErrorState message={errorMessage(clinics.error)} onRetry={() => clinics.refetch()} />
      </Page>
    );
  }
  if (!clinic) {
    return (
      <Page header={header}>
        <EmptyState
          icon="hospital-building"
          title="You are not in a clinic yet"
          message="Ask your clinic administrator or a platform administrator to add you to a clinic."
        />
      </Page>
    );
  }
  const canManage = clinic.my_role === 'CLINIC_ADMIN';

  return (
    <Page header={header}>
      <ClinicChooser clinics={clinics.data ?? []} selectedId={clinic.id} onSelect={setChosenId} />
      <AppText tone="muted">
        Your role here: {clinic.my_role ? MEMBER_ROLE_LABEL[clinic.my_role] : 'Member'}
      </AppText>

      <Section title="Patients" description="Only patients linked to this clinic appear here.">
        <Button
          label="Register a new patient"
          icon="account-plus-outline"
          onPress={() => router.push(`/doctor/register-patient?clinicId=${clinic.id}`)}
        />
        <TextField label="Search by name or ID" value={search} onChangeText={setSearch} autoCorrect={false} />
        {patients.isLoading ? (
          <LoadingState label="Loading patients…" />
        ) : patients.isError ? (
          <ErrorState message={errorMessage(patients.error)} onRetry={() => patients.refetch()} />
        ) : !patients.data?.length ? (
          <AppText tone="muted">{search.trim() ? 'No patients match.' : 'No patients linked yet.'}</AppText>
        ) : (
          patients.data.map((patient) => (
            <PatientRow
              key={patient.person_id}
              clinicId={clinic.id}
              patient={patient}
              canManage={canManage}
              onChanged={refresh}
            />
          ))
        )}
      </Section>

      <Section title="Invite an existing patient">
        <InviteCard clinicId={clinic.id} onCreated={refresh} />
      </Section>

      <Section title="Codes" description="Codes are stored only as a secure hash and cannot be shown again.">
        <CodesCard clinicId={clinic.id} />
      </Section>

      <Section title="Clinic team">
        <ClinicMembersCard clinicId={clinic.id} canManage={canManage} />
      </Section>
    </Page>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minHeight: TOUCH_TARGET - 8,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    backgroundColor: palette.surface,
  },
  chipActive: { backgroundColor: palette.primary, borderColor: palette.primary },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  inlineForm: { gap: spacing.sm, marginTop: spacing.sm },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
  divider: { borderTopWidth: 1, borderTopColor: palette.border },
});
