import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  Clinic,
  ClinicPatient,
  Permission,
  createClinicInvitation,
  endClinicPatient,
  getClinicInvitations,
  getClinicPatients,
  getGuardianVerifications,
  regenerateClinicInvitation,
  reissueClaimCode,
  revokeClinicInvitation,
  revokeGuardianVerification,
  verifyGuardian,
} from '../../src/api';
import { ClinicMembersCard, CodeReveal, StaffInvitationCard } from '../../src/features/clinicUi';
import { useStaffClinics } from '../../src/features/clinicContext';
import { STAFF_CODE_STATUS_LABEL, canRegenerate, titleLabel } from '../../src/lib/permissions';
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

function GuardianRecords({ clinicId, personId, onChanged }: { clinicId: number; personId: number; onChanged: () => void }) {
  const queryClient = useQueryClient();
  const key = ['guardian-verifications', clinicId, personId];
  const records = useQuery({
    queryKey: key,
    queryFn: async () => (await getGuardianVerifications(clinicId, personId)).data.records,
  });
  const revoke = useMutation({
    mutationFn: (id: number) => revokeGuardianVerification(clinicId, personId, id, 'Withdrawn by clinic staff.'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: key });
      onChanged();
    },
  });
  if (records.isLoading) return <LoadingState label="Loading verification records…" />;
  if (records.isError) return <Banner tone="danger">{errorMessage(records.error)}</Banner>;
  if (!records.data?.length) {
    return (
      <AppText variant="caption" tone="muted">
        No clinic has recorded an in-person check yet. The guardian details are self-declared.
      </AppText>
    );
  }
  return (
    <View style={styles.inlineForm}>
      <AppText variant="bodyStrong">Verification records</AppText>
      {records.data.map((r) => (
        <View key={r.id} style={styles.recordRow}>
          <StatusBadge status={r.status} />
          <AppText variant="caption">
            {r.guardian_name ?? 'Guardian'} ({r.relationship ?? 'relationship not recorded'}) · checked by{' '}
            {r.verified_by_name ?? 'staff'} at {r.clinic_name ?? 'a clinic'} on {formatDate(r.verified_at)}
          </AppText>
          {r.status === 'REVOKED' ? (
            <AppText variant="caption" tone="muted">
              Withdrawn by {r.revoked_by_name ?? 'staff'} on {formatDate(r.revoked_at)}
            </AppText>
          ) : null}
          {r.notes ? (
            <AppText variant="caption" tone="muted">
              Notes: {r.notes}
            </AppText>
          ) : null}
          {r.status === 'VERIFIED' && r.clinic_id === clinicId ? (
            <Button label="Withdraw" variant="ghost" onPress={() => revoke.mutate(r.id)} loading={revoke.isPending} />
          ) : null}
        </View>
      ))}
      {revoke.isError ? <Banner tone="danger">{errorMessage(revoke.error)}</Banner> : null}
    </View>
  );
}

function PatientRow({
  clinicId,
  patient,
  can,
  onChanged,
}: {
  clinicId: number;
  patient: ClinicPatient;
  can: (permission: Permission) => boolean;
  onChanged: () => void;
}) {
  const [verifying, setVerifying] = useState(false);
  const [showRecords, setShowRecords] = useState(false);
  const [method, setMethod] = useState<'IN_PERSON_ID_CHECK' | 'DOCUMENT_REVIEW'>('IN_PERSON_ID_CHECK');
  const [guardianName, setGuardianName] = useState('');
  const [relationship, setRelationship] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [confirmError, setConfirmError] = useState('');
  const [ending, setEnding] = useState(false);

  const code = useMutation({ mutationFn: () => reissueClaimCode(clinicId, patient.person_id) });
  const verify = useMutation({
    mutationFn: () =>
      verifyGuardian(clinicId, patient.person_id, {
        method,
        confirmed: true,
        guardian_name: guardianName.trim(),
        relationship: relationship.trim(),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      }),
    onSuccess: () => {
      setVerifying(false);
      setShowRecords(true);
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
        {patient.access_scope === 'REFERRAL' ? <StatusBadge status="REFERRAL" /> : null}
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
          <AppText variant="caption" tone="muted">
            Record what you checked in person. VitaBridge does not check identity documents itself;
            this record shows your name, the time and this clinic.
          </AppText>
          <TextField label="Guardian's name as checked" value={guardianName} onChangeText={setGuardianName} />
          <TextField
            label="Relationship to the child"
            hint="For example mother, father, legal guardian."
            value={relationship}
            onChangeText={setRelationship}
          />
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
          <TextField
            label="Notes (optional)"
            hint="Seen only by this clinic. Do not record document numbers."
            value={notes}
            onChangeText={setNotes}
            multiline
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
                if (guardianName.trim().length < 2 || relationship.trim().length < 2) {
                  setConfirmError("Enter the guardian's name and relationship.");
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
          {can('referrals.create') ? (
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
          ) : null}
          {!patient.claimed && can('patients.register') ? (
            <Button label="New claim code" variant="ghost" icon="ticket-outline" onPress={() => code.mutate()} loading={code.isPending} />
          ) : null}
          {isChild && patient.claimed && can('guardians.verify') ? (
            <>
              {!verified ? (
                <Button label="Verify guardian" variant="ghost" icon="shield-check-outline" onPress={() => setVerifying(true)} />
              ) : null}
              <Button
                label={showRecords ? 'Hide verification records' : 'Verification records'}
                variant="ghost"
                onPress={() => setShowRecords((v) => !v)}
              />
            </>
          ) : null}
          {can('patients.discharge') ? (
            <Button label="Discharge" variant="ghost" icon="link-variant-off" onPress={() => setEnding(true)} />
          ) : null}
        </View>
      )}

      {showRecords && !verifying ? (
        <GuardianRecords clinicId={clinicId} personId={patient.person_id} onChanged={onChanged} />
      ) : null}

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

function codeTitle(inv: { kind: string; person_name: string | null; profile_type: string | null; addressed: boolean; title_label?: string }) {
  if (inv.kind === 'STAFF_JOIN') return `Staff code · ${inv.title_label ?? 'staff'}`;
  if (inv.kind === 'CLAIM_PROFILE') return `Claim code${inv.person_name ? ` for ${inv.person_name}` : ''}`;
  return `Invitation (${inv.profile_type === 'child' ? 'child' : 'adult'})${inv.addressed ? ' · sent in app' : ''}`;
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
  const regenerate = useMutation({
    mutationFn: (id: number) => regenerateClinicInvitation(clinicId, id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  const issued = regenerate.data?.data;
  if (list.isLoading) return <LoadingState label="Loading codes…" />;
  if (list.isError) return <Banner tone="danger">{errorMessage(list.error)}</Banner>;
  const items = list.data ?? [];
  if (!items.length) return <AppText tone="muted">No codes created yet.</AppText>;
  return (
    <Card>
      {issued?.code ? (
        <CodeReveal
          code={issued.code}
          expiresAt={issued.expires_at}
          forWhom={issued.kind === 'STAFF_JOIN' ? 'the staff member' : issued.profile_type === 'child' ? 'the guardian' : 'the patient'}
        />
      ) : null}
      {items.slice(0, 30).map((inv, index) => (
        <View key={inv.id} style={[styles.codeRow, index > 0 && styles.divider]}>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="bodyStrong">{codeTitle(inv)}</AppText>
            <AppText variant="caption" tone="muted">
              Created by {inv.created_by_name ?? 'staff'} on {formatDate(inv.created_at)} · expires{' '}
              {formatDate(inv.expires_at)}
            </AppText>
            {inv.issued_by_name ? (
              <AppText variant="caption" tone="muted">
                Handed over by {inv.issued_by_name}
                {inv.delivery_channel === 'IN_PERSON' ? ' in person' : ''}
              </AppText>
            ) : null}
            {inv.used_by_name ? (
              <AppText variant="caption" tone="muted">
                Used by {inv.used_by_name} on {formatDate(inv.used_at)}
              </AppText>
            ) : null}
            {inv.approved_by_name ? (
              <AppText variant="caption" tone="muted">
                {inv.status === 'REJECTED' ? 'Rejected' : 'Approved'} by {inv.approved_by_name} on{' '}
                {formatDate(inv.approved_at)}
              </AppText>
            ) : null}
            <StatusBadge status={inv.status} label={STAFF_CODE_STATUS_LABEL[inv.status]} />
          </View>
          <View style={{ gap: spacing.xs }}>
            {inv.status === 'PENDING' ? (
              <Button label="Cancel" variant="ghost" onPress={() => revoke.mutate(inv.id)} />
            ) : null}
            {canRegenerate(inv.status) ? (
              <Button label="New code" variant="ghost" onPress={() => regenerate.mutate(inv.id)} loading={regenerate.isPending && regenerate.variables === inv.id} />
            ) : null}
          </View>
        </View>
      ))}
      {revoke.isError ? <Banner tone="danger">{errorMessage(revoke.error)}</Banner> : null}
      {regenerate.isError ? <Banner tone="danger">{errorMessage(regenerate.error)}</Banner> : null}
    </Card>
  );
}

export default function DoctorClinics() {
  const queryClient = useQueryClient();
  const clinics = useStaffClinics();
  const params = useLocalSearchParams<{ clinicId?: string }>();
  const [search, setSearch] = useState('');
  const linked = clinics.active.find((c) => String(c.id) === params.clinicId) ?? null;
  // This screen works in one clinic at a time: the one chosen in the clinic
  // switcher, or the first clinic when "all my clinics" is chosen.
  const clinic: Clinic | null = clinics.current ?? linked ?? clinics.active[0] ?? null;
  const can = (permission: Permission) => clinics.canIn(clinic, permission);
  const patientsKey = ['clinic-patients', clinic?.id, search.trim()];
  const patients = useQuery({
    queryKey: patientsKey,
    queryFn: async () => (await getClinicPatients(clinic!.id, search.trim() || undefined)).data.patients,
    enabled: Boolean(clinic) && can('patients.view_directory'),
  });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['clinic-patients'] });
    queryClient.invalidateQueries({ queryKey: ['clinic-invitations'] });
    queryClient.invalidateQueries({ queryKey: ['doctor-dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['clinic-members'] });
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
          message={
            clinics.pending.length
              ? 'Your request to join is waiting for the clinic to approve it.'
              : 'Ask a clinic for a staff code, then enter it under Join a clinic.'
          }
        />
        <Button label="Join a clinic" icon="ticket-outline" onPress={() => router.push('/doctor/join-clinic')} />
      </Page>
    );
  }
  const canManage = can('members.manage');

  return (
    <Page header={header}>
      <ClinicChooser
        clinics={clinics.active}
        selectedId={clinic.id}
        onSelect={(id) => {
          clinics.setClinicId(id);
          queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'clinics' });
        }}
      />
      <AppText tone="muted">
        Your title here: {titleLabel(clinic.my_title ?? clinic.my_role)}
        {clinic.my_specialty ? ` (${clinic.my_specialty})` : ''}
      </AppText>

      {can('patients.view_directory') ? (
      <Section title="Patients" description="Only patients linked to this clinic appear here.">
        {can('patients.register') ? (
          <Button
            label="Register a new patient"
            icon="account-plus-outline"
            onPress={() => router.push(`/doctor/register-patient?clinicId=${clinic.id}`)}
          />
        ) : null}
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
              can={can}
              onChanged={refresh}
            />
          ))
        )}
      </Section>
      ) : null}

      {can('patients.register') ? (
        <Section title="Invite an existing patient">
          <InviteCard clinicId={clinic.id} onCreated={refresh} />
        </Section>
      ) : null}

      {canManage ? (
        <Section title="Invite staff" description="New and existing staff join with a one-time code, then wait for approval.">
          <StaffInvitationCard clinicId={clinic.id} onCreated={refresh} />
        </Section>
      ) : null}

      {can('patients.register') || canManage ? (
        <Section
          title="Codes"
          description="Who created, handed over, used and approved each code. Codes are stored only as a secure hash and cannot be shown again."
        >
          <CodesCard clinicId={clinic.id} />
        </Section>
      ) : null}

      <Section title="Clinic team">
        <ClinicMembersCard clinicId={clinic.id} canManage={canManage} />
      </Section>

      {can('audit.view') ? (
        <Button
          label="Clinic audit trail"
          variant="secondary"
          icon="clipboard-text-clock-outline"
          onPress={() => router.push(`/doctor/clinic-audit?clinicId=${clinic.id}`)}
        />
      ) : null}
      <Button label="Join another clinic" variant="ghost" icon="ticket-outline" onPress={() => router.push('/doctor/join-clinic')} />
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
  recordRow: { gap: 2, paddingVertical: spacing.xs, borderTopWidth: 1, borderTopColor: palette.border },
});
