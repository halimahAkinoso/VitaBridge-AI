import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { Clinic, createClinic, getClinics, updateClinic } from '../../src/api';
import { ClinicMembersCard } from '../../src/features/clinicUi';
import { errorMessage } from '../../src/lib/errors';
import {
  AppText,
  Banner,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  Page,
  ScreenHeader,
  Section,
  StatusBadge,
  TextField,
  spacing,
} from '../../src/ui';

export default function AdminClinics() {
  const queryClient = useQueryClient();
  const clinics = useQuery({
    queryKey: ['clinics'],
    queryFn: async () => (await getClinics()).data.clinics,
  });
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [nameError, setNameError] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const [toggling, setToggling] = useState<Clinic | null>(null);

  const create = useMutation({
    mutationFn: () => createClinic({ name: name.trim(), location: location.trim() || undefined }),
    onSuccess: ({ data }) => {
      setName('');
      setLocation('');
      setOpenId(data.id);
      queryClient.invalidateQueries({ queryKey: ['clinics'] });
    },
  });
  const toggle = useMutation({
    mutationFn: (clinic: Clinic) => updateClinic(clinic.id, { is_active: !clinic.is_active }),
    onSuccess: () => {
      setToggling(null);
      queryClient.invalidateQueries({ queryKey: ['clinics'] });
    },
  });

  const submit = () => {
    if (name.trim().length < 2) {
      setNameError('Enter the clinic name.');
      return;
    }
    setNameError('');
    create.mutate();
  };

  return (
    <Page
      header={
        <ScreenHeader
          title="Clinics"
          subtitle="Clinics and their professionals"
          fallbackHref="/admin/dashboard"
        />
      }
    >
      <Banner tone="info">
        Professionals see only patients linked to a clinic they belong to. Give each clinic at
        least one clinic administrator, who can then manage its members.
      </Banner>

      <Section title="All clinics">
        {clinics.isLoading ? (
          <LoadingState label="Loading clinics…" />
        ) : clinics.isError ? (
          <ErrorState message={errorMessage(clinics.error)} onRetry={() => clinics.refetch()} />
        ) : !clinics.data?.length ? (
          <EmptyState icon="hospital-building" title="No clinics yet" message="Create the first clinic below." />
        ) : (
          clinics.data.map((clinic) => {
            const open = openId === clinic.id;
            return (
              <View key={clinic.id} style={styles.clinic}>
                <Card>
                  <AppText variant="heading">{clinic.name}</AppText>
                  {clinic.location ? <AppText tone="muted">{clinic.location}</AppText> : null}
                  <View style={styles.row}>
                    <StatusBadge status={clinic.is_active ? 'ACTIVE' : 'ENDED'} label={clinic.is_active ? 'Active' : 'Inactive'} />
                    <AppText variant="caption" tone="muted">
                      {clinic.member_count ?? 0} active member{clinic.member_count === 1 ? '' : 's'}
                    </AppText>
                  </View>
                  <View style={styles.row}>
                    <Button
                      label={open ? 'Hide members' : 'Manage members'}
                      variant="secondary"
                      icon="account-group-outline"
                      onPress={() => setOpenId(open ? null : clinic.id)}
                    />
                    <Button
                      label={clinic.is_active ? 'Deactivate' : 'Reactivate'}
                      variant="ghost"
                      onPress={() => setToggling(clinic)}
                    />
                  </View>
                </Card>
                {open ? <ClinicMembersCard clinicId={clinic.id} canManage /> : null}
              </View>
            );
          })
        )}
      </Section>

      <Section title="Create a clinic">
        <Card>
          <TextField label="Clinic name" value={name} onChangeText={setName} error={nameError} />
          <TextField label="Location (optional)" value={location} onChangeText={setLocation} />
          {create.isError ? <Banner tone="danger">{errorMessage(create.error)}</Banner> : null}
          <Button label="Create clinic" icon="plus" onPress={submit} loading={create.isPending} />
        </Card>
      </Section>

      <ConfirmDialog
        visible={toggling !== null}
        title={toggling?.is_active ? 'Deactivate this clinic?' : 'Reactivate this clinic?'}
        message={
          toggling?.is_active
            ? `Members of ${toggling?.name} will lose access to its patients until it is reactivated. Patient links are kept.`
            : `Members of ${toggling?.name ?? 'this clinic'} will regain access to its linked patients.`
        }
        confirmLabel={toggling?.is_active ? 'Deactivate' : 'Reactivate'}
        destructive={Boolean(toggling?.is_active)}
        loading={toggle.isPending}
        onConfirm={() => toggling && toggle.mutate(toggling)}
        onCancel={() => setToggling(null)}
      />
      {toggle.isError ? <Banner tone="danger">{errorMessage(toggle.error)}</Banner> : null}
    </Page>
  );
}

const styles = StyleSheet.create({
  clinic: { gap: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
});
