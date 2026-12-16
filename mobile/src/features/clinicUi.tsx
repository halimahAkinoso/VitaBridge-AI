import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  ClinicMember,
  addClinicMember,
  getClinicMembers,
  updateClinicMember,
} from '../api';
import { errorMessage } from '../lib/errors';
import { formatDate } from '../lib/format';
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
        Give this code to {forWhom} in person or by a secure channel. It is shown only once
        {expiresAt ? ` and expires on ${formatDate(expiresAt)}` : ''}. Do not send it together with
        health information.
      </AppText>
    </Banner>
  );
}

export const MEMBER_ROLE_LABEL: Record<ClinicMember['role'], string> = {
  CLINICIAN: 'Clinician',
  CLINIC_ADMIN: 'Clinic administrator',
};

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
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<ClinicMember['role']>('CLINICIAN');
  const [emailError, setEmailError] = useState('');

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: key });
    queryClient.invalidateQueries({ queryKey: ['clinics'] });
  };
  const add = useMutation({
    mutationFn: () => addClinicMember(clinicId, { email: email.trim(), role }),
    onSuccess: () => {
      setEmail('');
      refresh();
    },
  });
  const update = useMutation({
    mutationFn: (args: { userId: number; payload: { role?: ClinicMember['role']; is_active?: boolean } }) =>
      updateClinicMember(clinicId, args.userId, args.payload),
    onSuccess: refresh,
  });

  const submit = () => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setEmailError('Enter the email address of a healthcare professional account.');
      return;
    }
    setEmailError('');
    add.mutate();
  };

  return (
    <Card>
      <AppText variant="heading">Members</AppText>
      {members.isLoading ? (
        <LoadingState label="Loading members…" />
      ) : members.isError ? (
        <Banner tone="danger">{errorMessage(members.error)}</Banner>
      ) : members.data?.length ? (
        members.data.map((member) => (
          <View key={member.user_id} style={styles.member}>
            <View style={styles.memberText}>
              <AppText variant="bodyStrong">{member.name}</AppText>
              <AppText variant="caption" tone="muted">
                {member.email} · {MEMBER_ROLE_LABEL[member.role]}
              </AppText>
              {!member.is_active ? <StatusBadge status="ENDED" label="Removed" /> : null}
            </View>
            {canManage ? (
              <View style={styles.memberActions}>
                {member.is_active ? (
                  <>
                    <Button
                      label={member.role === 'CLINIC_ADMIN' ? 'Make clinician' : 'Make admin'}
                      variant="ghost"
                      onPress={() =>
                        update.mutate({
                          userId: member.user_id,
                          payload: { role: member.role === 'CLINIC_ADMIN' ? 'CLINICIAN' : 'CLINIC_ADMIN' },
                        })
                      }
                    />
                    <Button
                      label="Remove"
                      variant="ghost"
                      onPress={() => update.mutate({ userId: member.user_id, payload: { is_active: false } })}
                    />
                  </>
                ) : (
                  <Button
                    label="Restore"
                    variant="ghost"
                    onPress={() => update.mutate({ userId: member.user_id, payload: { is_active: true } })}
                  />
                )}
              </View>
            ) : null}
          </View>
        ))
      ) : (
        <AppText tone="muted">No members yet.</AppText>
      )}
      {update.isError ? <Banner tone="danger">{errorMessage(update.error)}</Banner> : null}

      {canManage ? (
        <View style={styles.addForm}>
          <AppText variant="bodyStrong">Add a member</AppText>
          <TextField
            label="Professional's email"
            hint="They need a healthcare professional account first."
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            error={emailError}
          />
          <ChoiceGroup
            label="Role in this clinic"
            horizontal
            value={role}
            onChange={(value) => setRole(value as ClinicMember['role'])}
            choices={[
              { value: 'CLINICIAN', label: 'Clinician' },
              { value: 'CLINIC_ADMIN', label: 'Clinic administrator' },
            ]}
          />
          {add.isError ? <Banner tone="danger">{errorMessage(add.error)}</Banner> : null}
          <Button label="Add member" icon="account-plus-outline" onPress={submit} loading={add.isPending} />
        </View>
      ) : null}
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
  addForm: { gap: spacing.sm, marginTop: spacing.md },
});
