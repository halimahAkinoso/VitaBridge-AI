import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  ClinicMember,
  Permission,
  StaffTitle,
  addClinicMember,
  approveClinicMember,
  createStaffInvitation,
  getClinicMembers,
  getPermissionCatalogue,
  rejectClinicMember,
  updateClinicMember,
} from '../api';
import { errorMessage } from '../lib/errors';
import { formatDate } from '../lib/format';
import {
  PERMISSION_LABEL,
  TITLE_LABEL,
  TITLE_ORDER,
  isClinicalTitle,
  titleLabel,
} from '../lib/permissions';
import {
  AppText,
  Banner,
  Button,
  Card,
  ChoiceGroup,
  LoadingState,
  StatusBadge,
  TextField,
  palette,
  radius,
  spacing,
} from '../ui';

/** A one-time code. The server keeps only a hash, so it cannot be shown again. */
export function CodeReveal({
  code,
  expiresAt,
  forWhom,
}: {
  code: string;
  expiresAt?: string | null;
  forWhom: string;
}) {
  return (
    <Banner tone="success" title="Code created">
      <View style={styles.codeBox} accessible accessibilityLabel={`Code ${code.split('').join(' ')}`}>
        <AppText variant="title" selectable style={styles.code}>
          {code}
        </AppText>
      </View>
      <AppText>
        Give this code to {forWhom} in person. It is shown only once
        {expiresAt ? ` and expires on ${formatDate(expiresAt)}` : ''}. Do not send it together with
        health information.
      </AppText>
    </Banner>
  );
}

/** Kept for screens that still import it. */
export const MEMBER_ROLE_LABEL = TITLE_LABEL;

const TITLE_CHOICES = TITLE_ORDER.map((title) => ({ value: title, label: TITLE_LABEL[title] }));

function usePermissionCatalogue() {
  return useQuery({
    queryKey: ['permission-catalogue'],
    queryFn: async () => (await getPermissionCatalogue()).data,
    staleTime: Infinity,
  });
}

/**
 * Title, specialty and permissions for a membership or a staff code.
 * Only permissions the title allows are offered, so a front-desk role can
 * never be given clinical access.
 */
function TitleAndPermissions({
  title,
  onTitle,
  permissions,
  onPermissions,
  specialty,
  onSpecialty,
  specialtyError,
}: {
  title: StaffTitle;
  onTitle: (title: StaffTitle) => void;
  permissions: Permission[] | null;
  onPermissions: (permissions: Permission[] | null) => void;
  specialty: string;
  onSpecialty: (value: string) => void;
  specialtyError?: string;
}) {
  const catalogue = usePermissionCatalogue();
  const spec = catalogue.data?.titles.find((t) => t.key === title);
  const shown = permissions ?? spec?.defaults ?? [];
  return (
    <View style={styles.formBlock}>
      <ChoiceGroup
        label="Title in this clinic"
        value={title}
        onChange={(value) => {
          onTitle(value as StaffTitle);
          onPermissions(null);
        }}
        choices={TITLE_CHOICES}
      />
      <AppText variant="caption" tone="muted">
        {isClinicalTitle(title)
          ? 'Clinical role. Check their professional registration before approving.'
          : 'Non-clinical role. Never sees screening results or clinical notes.'}
      </AppText>
      {title === 'SPECIALIST' ? (
        <TextField
          label="Specialty"
          hint="Specialists see only patients referred in this specialty."
          value={specialty}
          onChangeText={onSpecialty}
          error={specialtyError}
        />
      ) : null}
      {catalogue.isLoading ? (
        <LoadingState label="Loading permissions…" />
      ) : spec ? (
        <ChoiceGroup
          label="Permissions (defaults for the title are ticked)"
          multiple
          value={shown}
          onChange={(value) => onPermissions(value as Permission[])}
          choices={spec.allowed.map((permission) => ({
            value: permission,
            label: PERMISSION_LABEL[permission] ?? permission,
          }))}
        />
      ) : catalogue.isError ? (
        <Banner tone="danger">{errorMessage(catalogue.error)}</Banner>
      ) : null}
    </View>
  );
}

function MemberRow({
  clinicId,
  member,
  canManage,
  onChanged,
}: {
  clinicId: number;
  member: ClinicMember;
  canManage: boolean;
  onChanged: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState<StaffTitle>(member.title);
  const [permissions, setPermissions] = useState<Permission[] | null>(
    member.custom_permissions ? member.permissions : null
  );
  const [specialty, setSpecialty] = useState(member.specialty ?? '');
  const [credentials, setCredentials] = useState(false);

  const update = useMutation({
    mutationFn: (payload: Parameters<typeof updateClinicMember>[2]) =>
      updateClinicMember(clinicId, member.user_id, payload),
    onSuccess: () => {
      setEditing(false);
      onChanged();
    },
  });
  const approve = useMutation({
    mutationFn: () => approveClinicMember(clinicId, member.user_id, credentials),
    onSuccess: onChanged,
  });
  const reject = useMutation({
    mutationFn: () => rejectClinicMember(clinicId, member.user_id),
    onSuccess: onChanged,
  });
  const error = update.error ?? approve.error ?? reject.error;
  const needsCredentials = member.clinical;

  return (
    <View style={styles.member}>
      <View style={styles.memberText}>
        <AppText variant="bodyStrong">{member.name}</AppText>
        <AppText variant="caption" tone="muted">
          {member.email} · {member.title_label || titleLabel(member.title)}
          {member.specialty ? ` · ${member.specialty}` : ''}
        </AppText>
        {member.status !== 'ACTIVE' ? <StatusBadge status={member.status} /> : null}
        {member.custom_permissions ? (
          <AppText variant="caption" tone="muted">
            Custom permissions
          </AppText>
        ) : null}
        {member.approved_by_name ? (
          <AppText variant="caption" tone="muted">
            Approved by {member.approved_by_name} on {formatDate(member.approved_at)}
          </AppText>
        ) : null}
      </View>

      {canManage && member.status === 'PENDING_APPROVAL' ? (
        <View style={styles.formBlock}>
          {needsCredentials ? (
            <ChoiceGroup
              label="Before approving"
              multiple
              value={credentials ? ['yes'] : []}
              onChange={(value) => setCredentials((value as string[]).includes('yes'))}
              choices={[{ value: 'yes', label: "I checked this person's professional registration." }]}
            />
          ) : null}
          <View style={styles.memberActions}>
            <Button
              label="Approve"
              icon="account-check-outline"
              onPress={() => approve.mutate()}
              loading={approve.isPending}
              disabled={needsCredentials && !credentials}
            />
            <Button label="Reject" variant="ghost" onPress={() => reject.mutate()} loading={reject.isPending} />
          </View>
        </View>
      ) : null}

      {canManage && editing ? (
        <View style={styles.formBlock}>
          <TitleAndPermissions
            title={title}
            onTitle={setTitle}
            permissions={permissions}
            onPermissions={setPermissions}
            specialty={specialty}
            onSpecialty={setSpecialty}
          />
          {isClinicalTitle(title) && !isClinicalTitle(member.title) ? (
            <ChoiceGroup
              label="Before giving a clinical role"
              multiple
              value={credentials ? ['yes'] : []}
              onChange={(value) => setCredentials((value as string[]).includes('yes'))}
              choices={[{ value: 'yes', label: "I checked this person's professional registration." }]}
            />
          ) : null}
          <View style={styles.memberActions}>
            <Button
              label="Save"
              onPress={() =>
                update.mutate({
                  role: title,
                  ...(permissions ? { permissions } : {}),
                  ...(title === 'SPECIALIST' ? { specialty: specialty.trim() } : {}),
                  credentials_confirmed: credentials,
                })
              }
              loading={update.isPending}
            />
            <Button label="Cancel" variant="ghost" onPress={() => setEditing(false)} />
          </View>
        </View>
      ) : canManage && member.status !== 'PENDING_APPROVAL' ? (
        <View style={styles.memberActions}>
          {member.status === 'ACTIVE' ? (
            <>
              <Button label="Edit role" variant="ghost" onPress={() => setEditing(true)} />
              <Button label="Suspend" variant="ghost" onPress={() => update.mutate({ status: 'SUSPENDED' })} />
              <Button label="Remove" variant="ghost" onPress={() => update.mutate({ status: 'REMOVED' })} />
            </>
          ) : member.status === 'SUSPENDED' || member.status === 'REMOVED' ? (
            <Button label="Restore" variant="ghost" onPress={() => update.mutate({ status: 'ACTIVE' })} />
          ) : null}
        </View>
      ) : null}
      {error ? <Banner tone="danger">{errorMessage(error)}</Banner> : null}
    </View>
  );
}

export function ClinicMembersCard({
  clinicId,
  canManage,
}: {
  clinicId: number;
  canManage: boolean;
}) {
  const queryClient = useQueryClient();
  const key = ['clinic-members', clinicId];
  const members = useQuery({
    queryKey: key,
    queryFn: async () => (await getClinicMembers(clinicId)).data.members,
  });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: key });
    queryClient.invalidateQueries({ queryKey: ['clinics'] });
    queryClient.invalidateQueries({ queryKey: ['clinic-invitations'] });
  };
  const pending = (members.data ?? []).filter((m) => m.status === 'PENDING_APPROVAL');
  const others = (members.data ?? []).filter((m) => m.status !== 'PENDING_APPROVAL');

  return (
    <Card>
      <AppText variant="heading">Team</AppText>
      {members.isLoading ? (
        <LoadingState label="Loading members…" />
      ) : members.isError ? (
        <Banner tone="danger">{errorMessage(members.error)}</Banner>
      ) : (
        <>
          {canManage && pending.length ? (
            <AppText variant="bodyStrong">Waiting for approval ({pending.length})</AppText>
          ) : null}
          {(canManage ? pending : []).map((member) => (
            <MemberRow key={member.user_id} clinicId={clinicId} member={member} canManage={canManage} onChanged={refresh} />
          ))}
          {others.length ? (
            others.map((member) => (
              <MemberRow key={member.user_id} clinicId={clinicId} member={member} canManage={canManage} onChanged={refresh} />
            ))
          ) : (
            <AppText tone="muted">No members yet.</AppText>
          )}
        </>
      )}
      {canManage ? <AddExistingMember clinicId={clinicId} onAdded={refresh} /> : null}
    </Card>
  );
}

function AddExistingMember({ clinicId, onAdded }: { clinicId: number; onAdded: () => void }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [title, setTitle] = useState<StaffTitle>('DOCTOR');
  const [permissions, setPermissions] = useState<Permission[] | null>(null);
  const [specialty, setSpecialty] = useState('');
  const [credentials, setCredentials] = useState(false);
  const [formError, setFormError] = useState('');
  const add = useMutation({
    mutationFn: () =>
      addClinicMember(clinicId, {
        email: email.trim(),
        role: title,
        ...(permissions ? { permissions } : {}),
        ...(title === 'SPECIALIST' ? { specialty: specialty.trim() } : {}),
        credentials_confirmed: credentials,
      }),
    onSuccess: () => {
      setEmail('');
      setOpen(false);
      onAdded();
    },
  });
  if (!open) {
    return (
      <Button label="Add someone with an account" variant="ghost" icon="account-plus-outline" onPress={() => setOpen(true)} />
    );
  }
  return (
    <View style={styles.addForm}>
      <AppText variant="bodyStrong">Add an existing staff account</AppText>
      <TextField
        label="Their account email"
        hint="For people who already have a VitaBridge staff account. Otherwise create a staff code below."
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
        error={formError}
      />
      <TitleAndPermissions
        title={title}
        onTitle={setTitle}
        permissions={permissions}
        onPermissions={setPermissions}
        specialty={specialty}
        onSpecialty={setSpecialty}
      />
      {isClinicalTitle(title) ? (
        <ChoiceGroup
          label="Credentials"
          multiple
          value={credentials ? ['yes'] : []}
          onChange={(value) => setCredentials((value as string[]).includes('yes'))}
          choices={[{ value: 'yes', label: "I checked this person's professional registration." }]}
        />
      ) : null}
      {add.isError ? <Banner tone="danger">{errorMessage(add.error)}</Banner> : null}
      <View style={styles.memberActions}>
        <Button
          label="Add member"
          onPress={() => {
            if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
              setFormError('Enter the email address of a staff account.');
              return;
            }
            setFormError('');
            add.mutate();
          }}
          loading={add.isPending}
        />
        <Button label="Cancel" variant="ghost" onPress={() => setOpen(false)} />
      </View>
    </View>
  );
}

/** Create a one-time code for a new or existing staff member to join. */
export function StaffInvitationCard({ clinicId, onCreated }: { clinicId: number; onCreated: () => void }) {
  const [title, setTitle] = useState<StaffTitle>('NURSE');
  const [permissions, setPermissions] = useState<Permission[] | null>(null);
  const [specialty, setSpecialty] = useState('');
  const [email, setEmail] = useState('');
  const [specialtyError, setSpecialtyError] = useState('');
  const create = useMutation({
    mutationFn: () =>
      createStaffInvitation(clinicId, {
        title,
        ...(permissions ? { permissions } : {}),
        ...(title === 'SPECIALIST' ? { specialty: specialty.trim() } : {}),
        ...(email.trim() ? { invitee_email: email.trim() } : {}),
        delivery_channel: 'IN_PERSON',
      }),
    onSuccess: onCreated,
  });
  return (
    <Card>
      <AppText>
        The staff member enters this code when they create their account, or under Clinics if they
        already have one. They can use the clinic only after you approve them.
      </AppText>
      <TitleAndPermissions
        title={title}
        onTitle={setTitle}
        permissions={permissions}
        onPermissions={setPermissions}
        specialty={specialty}
        onSpecialty={setSpecialty}
        specialtyError={specialtyError}
      />
      <TextField
        label="Their email (optional)"
        hint="If entered, only an account with this email can use the code."
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
      />
      <AppText variant="caption" tone="muted">
        Codes are handed over in person. Email and text message delivery are not set up.
      </AppText>
      {create.isError ? <Banner tone="danger">{errorMessage(create.error)}</Banner> : null}
      {create.data?.data.code ? (
        <CodeReveal code={create.data.data.code} expiresAt={create.data.data.expires_at} forWhom="the staff member" />
      ) : null}
      <Button
        label="Create staff code"
        icon="badge-account-outline"
        onPress={() => {
          if (title === 'SPECIALIST' && !specialty.trim()) {
            setSpecialtyError('Enter the specialty.');
            return;
          }
          setSpecialtyError('');
          create.mutate();
        }}
        loading={create.isPending}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  codeBox: {
    alignSelf: 'flex-start',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    marginVertical: spacing.sm,
  },
  code: { letterSpacing: 3, fontFamily: 'monospace' },
  member: {
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: palette.border,
    gap: spacing.xs,
  },
  memberText: { gap: 2 },
  memberActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  formBlock: { gap: spacing.sm },
  addForm: { gap: spacing.sm, marginTop: spacing.md },
});
