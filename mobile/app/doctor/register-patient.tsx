import React, { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { getClinics, registerClinicPatient } from '../../src/api';
import { CodeReveal } from '../../src/features/clinicUi';
import { errorMessage } from '../../src/lib/errors';
import { checkAdultDob, checkChildDob } from '../../src/lib/validation';
import {
  AppText,
  Banner,
  Button,
  Card,
  ChoiceGroup,
  Page,
  ScreenHeader,
  TextField,
} from '../../src/ui';

type ProfileType = 'adult' | 'child';

export default function RegisterPatient() {
  const params = useLocalSearchParams<{ clinicId?: string }>();
  const clinicId = Number(params.clinicId);
  const queryClient = useQueryClient();
  const clinics = useQuery({ queryKey: ['clinics'], queryFn: async () => (await getClinics()).data.clinics });
  const clinic = clinics.data?.find((c) => c.id === clinicId);

  const [profileType, setProfileType] = useState<ProfileType>('child');
  const [name, setName] = useState('');
  const [dob, setDob] = useState('');
  const [sex, setSex] = useState('');
  const [guardianName, setGuardianName] = useState('');
  const [relationship, setRelationship] = useState('');
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const mutation = useMutation({
    mutationFn: (isoDob: string) =>
      registerClinicPatient(clinicId, {
        profile_type: profileType,
        name: name.trim(),
        date_of_birth: isoDob,
        sex,
        consent_attested: true,
        ...(profileType === 'child'
          ? { guardian_name: guardianName.trim(), relationship: relationship.trim() }
          : {}),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['clinic-patients'] });
      queryClient.invalidateQueries({ queryKey: ['clinic-invitations'] });
    },
  });

  const submit = () => {
    const next: Record<string, string> = {};
    if (name.trim().length < 2) next.name = 'Enter the full name.';
    const dobCheck = profileType === 'child' ? checkChildDob(dob) : checkAdultDob(dob);
    if (!dobCheck.ok) next.dob = dobCheck.message;
    if (!sex) next.sex = 'Choose one.';
    if (profileType === 'child') {
      if (guardianName.trim().length < 2) next.guardianName = "Enter the guardian's name.";
      if (relationship.trim().length < 2) next.relationship = 'Enter the relationship to the child.';
    }
    if (!consent) next.consent = 'Consent must be obtained before registering.';
    setErrors(next);
    if (Object.keys(next).length === 0 && dobCheck.ok) mutation.mutate(dobCheck.iso);
  };

  const header = (
    <ScreenHeader
      title="Register a patient"
      subtitle={clinic ? clinic.name : undefined}
      fallbackHref="/doctor/clinics"
    />
  );

  if (mutation.data) {
    const result = mutation.data.data;
    return (
      <Page header={header}>
        <Card>
          <AppText variant="heading">{result.name} is registered</AppText>
          <AppText tone="muted">
            The profile is linked to {clinic?.name ?? 'your clinic'}. It is held for the{' '}
            {result.profile_type === 'child' ? 'guardian' : 'patient'} until they claim it with this
            code in the VitaBridge app.
          </AppText>
        </Card>
        <CodeReveal
          code={result.claim_code}
          expiresAt={result.claim_code_expires_at}
          forWhom={result.profile_type === 'child' ? 'the guardian' : 'the patient'}
        />
        <Button label="Back to clinic patients" onPress={() => router.replace('/doctor/clinics')} />
        <Button
          label="Register another patient"
          variant="secondary"
          onPress={() => {
            mutation.reset();
            setName('');
            setDob('');
            setSex('');
            setGuardianName('');
            setRelationship('');
            setConsent(false);
          }}
        />
      </Page>
    );
  }

  return (
    <Page
      header={header}
      footer={
        <Button
          label="Register and create claim code"
          onPress={submit}
          loading={mutation.isPending}
          disabled={!clinicId}
          fullWidth
        />
      }
    >
      <Banner tone="info">
        Use this for someone who does not have a VitaBridge account yet. Use synthetic details
        during development and demonstrations.
      </Banner>
      <ChoiceGroup
        label="Who are you registering?"
        value={profileType}
        onChange={(value) => setProfileType(value as ProfileType)}
        choices={[
          { value: 'child', label: 'A child (1 month to 6 years)', description: 'Their parent or legal guardian will claim the profile.' },
          { value: 'adult', label: 'An adult (50 to 75)', description: 'They will claim their own profile.' },
        ]}
      />
      <TextField label="Full name" value={name} onChangeText={setName} error={errors.name} required />
      <TextField
        label="Date of birth"
        hint="YYYY-MM-DD or DD/MM/YYYY"
        value={dob}
        onChangeText={setDob}
        error={errors.dob}
        required
      />
      <ChoiceGroup
        label="Sex"
        horizontal
        value={sex}
        onChange={(value) => setSex(value as string)}
        error={errors.sex}
        choices={[
          { value: 'Female', label: 'Female' },
          { value: 'Male', label: 'Male' },
        ]}
      />
      {profileType === 'child' ? (
        <>
          <TextField
            label="Parent or guardian's name"
            value={guardianName}
            onChangeText={setGuardianName}
            error={errors.guardianName}
            required
          />
          <TextField
            label="Relationship to the child"
            hint="For example mother, father, legal guardian"
            value={relationship}
            onChangeText={setRelationship}
            error={errors.relationship}
            required
          />
        </>
      ) : null}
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
              profileType === 'child'
                ? "The child's parent or legal guardian agreed to registration with this clinic."
                : 'The patient agreed to registration with this clinic.',
            description: 'This is recorded with your name and the time.',
          },
        ]}
      />
      {mutation.isError ? <Banner tone="danger">{errorMessage(mutation.error)}</Banner> : null}
    </Page>
  );
}
