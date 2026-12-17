import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';

import { addChild, getCurrentUser, getProfile, saveProfile } from '../../src/api';
import { useAuth } from '../../src/auth/AuthContext';
import { useSelectedChildStore } from '../../src/features/children';
import { errorMessage } from '../../src/lib/errors';
import { checkChildDob, formatAge } from '../../src/lib/validation';
import {
  AppText,
  Banner,
  Button,
  Card,
  ChoiceGroup,
  LoadingState,
  Page,
  ScreenHeader,
  TextField,
  palette,
  radius,
  spacing,
} from '../../src/ui';

type ChildProfileData = {
  profile_type?: string;
  name?: string;
  date_of_birth?: string;
  sex?: 'Male' | 'Female';
  phone?: string;
  guardian_name?: string;
  relationship?: string;
};

const SEX_OPTIONS = [
  { value: 'Male', label: 'Male' },
  { value: 'Female', label: 'Female' },
];

type Field = 'name' | 'dob' | 'sex' | 'guardian' | 'relationship' | 'phone' | 'consent';

export default function ChildProfile() {
  // ?mode=add adds another child; ?childId=N edits that child; neither edits
  // the first child (or creates it for a new guardian).
  const params = useLocalSearchParams<{ mode?: string; childId?: string }>();
  const adding = params.mode === 'add';
  const childId = params.childId ? Number(params.childId) : null;
  const queryClient = useQueryClient();
  const { user, refreshProfileStatus } = useAuth();
  const selectChild = useSelectedChildStore((state) => state.select);

  const [childName, setChildName] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [sex, setSex] = useState<'Male' | 'Female' | ''>('');
  const [guardianName, setGuardianName] = useState('');
  const [relationship, setRelationship] = useState('');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);

  const [loading, setLoading] = useState(false);
  const [profileLoading, setProfileLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [loadWarning, setLoadWarning] = useState('');
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [saveError, setSaveError] = useState('');

  // Retrieve the previously saved child profile.
  useEffect(() => {
    let mounted = true;

    const loadExistingProfile = async () => {
      if (adding) {
        setProfileLoading(false);
        return;
      }
      try {
        let profile: ChildProfileData | null = null;
        if (childId) {
          profile = (await getProfile(childId)).data ?? null;
        } else {
          const response = await getCurrentUser();
          profile = response.data?.profile_complete === true ? response.data?.profile || null : null;
        }
        if (!mounted) return;
        if (profile?.profile_type === 'child') {
          setChildName(profile.name || '');
          setDateOfBirth(profile.date_of_birth || '');
          setSex(profile.sex || '');
          setGuardianName(profile.guardian_name || '');
          setRelationship(profile.relationship || '');
          setPhone(profile.phone || '');
          setConsent(true);
          setIsEditing(true);
        }
      } catch {
        if (mounted) {
          setLoadWarning(
            'We could not retrieve your saved information. Please check your connection and try again.'
          );
        }
      } finally {
        if (mounted) setProfileLoading(false);
      }
    };

    loadExistingProfile();
    return () => {
      mounted = false;
    };
  }, [adding, childId]);

  const clear = (field: Field) => {
    setSaveError('');
    setErrors(({ [field]: _removed, ...rest }) => rest);
  };

  const dobCheck = dateOfBirth.trim() ? checkChildDob(dateOfBirth) : null;

  // Save a new profile or update an existing one.
  const handleSubmit = async () => {
    if (loading || profileLoading) return;
    const cleanedPhone = phone.replace(/[\s()-]/g, '');
    const next: Partial<Record<Field, string>> = {};
    if (childName.trim().length < 2) next.name = "Enter your child's full name.";
    if (!dateOfBirth.trim()) next.dob = 'Enter the date of birth.';
    else if (dobCheck && !dobCheck.ok) next.dob = dobCheck.message;
    if (!sex) next.sex = 'Choose an option.';
    if (guardianName.trim().length < 2) next.guardian = 'Enter the parent or guardian name.';
    if (!relationship.trim()) next.relationship = 'Enter your relationship to the child.';
    if (!/^\+?\d{7,15}$/.test(cleanedPhone)) next.phone = 'Enter a valid phone number, for example +971 50 123 4567.';
    if (!consent) next.consent = 'Please confirm that you are authorised to provide this information.';
    setErrors(next);
    setSaveError('');
    if (Object.keys(next).length || !dobCheck?.ok) return;

    setLoading(true);
    try {
      const payload = {
        profile_type: 'child',
        name: childName.trim(),
        date_of_birth: dobCheck.iso,
        sex,
        phone: cleanedPhone,
        guardian_name: guardianName.trim(),
        relationship: relationship.trim(),
        consent: true,
      };

      const response = adding
        ? await addChild(payload)
        : await saveProfile(childId ? { ...payload, child_id: childId } : payload);

      const savedId: number | undefined = response.data?.profile?.id;
      if (savedId && (adding || !isEditing)) selectChild(savedId);
      await queryClient.invalidateQueries({ queryKey: ['children', user?.id] });
      if (!isEditing) await refreshProfileStatus();
      // Leave only once the server has saved the profile.
      router.replace('/child/dashboard');
    } catch (error) {
      setSaveError(
        errorMessage(error, 'Unable to save the child profile. Please check your connection and try again.')
      );
    } finally {
      setLoading(false);
    }
  };

  const title = adding ? 'Add another child' : isEditing ? 'Child profile' : "Create your child's profile";

  return (
    <Page header={<ScreenHeader title={title} subtitle="Child development" fallbackHref="/child/dashboard" />}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <View
          style={{
            width: 64,
            height: 64,
            borderRadius: radius.pill,
            backgroundColor: palette.primarySoft,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <MaterialCommunityIcons name="baby-face-outline" size={34} color={palette.primary} />
        </View>
        <AppText tone="muted" style={{ flex: 1 }}>
          Basic information to create a child profile and support age-appropriate development
          screening.
        </AppText>
      </View>

      {profileLoading ? (
        <LoadingState label="Retrieving saved child information…" />
      ) : (
        <>
          {loadWarning ? <Banner tone="warning">{loadWarning}</Banner> : null}

          {!isEditing && !adding ? (
            <Banner
              tone="info"
              title="Did a clinic register your child?"
              action={
                <Button
                  label="Enter a clinic code"
                  variant="secondary"
                  icon="ticket-confirmation-outline"
                  onPress={() => router.push('/clinics')}
                />
              }
            >
              Use the code the clinic gave you instead of filling this in, so the profile they
              created is linked to your account.
            </Banner>
          ) : null}

          <Card>
            <AppText variant="heading" accessibilityRole="header">
              Child information
            </AppText>
            <TextField
              label="Child's full name"
              required
              value={childName}
              onChangeText={(value) => {
                setChildName(value);
                clear('name');
              }}
              autoCapitalize="words"
              editable={!loading}
              error={errors.name}
            />
            <TextField
              label="Date of birth"
              required
              hint={
                dobCheck?.ok
                  ? `Age ${formatAge(dobCheck.months)}.`
                  : 'For example 2024-03-15 or 15/03/2024. For children aged 1 month to 6 years.'
              }
              value={dateOfBirth}
              onChangeText={(value) => {
                setDateOfBirth(value);
                clear('dob');
              }}
              keyboardType="numbers-and-punctuation"
              autoCorrect={false}
              editable={!loading}
              error={errors.dob}
            />
            <ChoiceGroup
              label="Sex"
              choices={SEX_OPTIONS}
              value={sex}
              onChange={(value) => {
                setSex(value as 'Male' | 'Female');
                clear('sex');
              }}
              horizontal
              error={errors.sex}
            />
          </Card>

          <Card>
            <AppText variant="heading" accessibilityRole="header">
              Parent or guardian
            </AppText>
            <TextField
              label="Your full name"
              required
              value={guardianName}
              onChangeText={(value) => {
                setGuardianName(value);
                clear('guardian');
              }}
              autoCapitalize="words"
              editable={!loading}
              error={errors.guardian}
            />
            <TextField
              label="Relationship to the child"
              required
              hint="For example mother, father or guardian."
              value={relationship}
              onChangeText={(value) => {
                setRelationship(value);
                clear('relationship');
              }}
              autoCapitalize="words"
              editable={!loading}
              error={errors.relationship}
            />
            <TextField
              label="Contact phone number"
              required
              value={phone}
              onChangeText={(value) => {
                setPhone(value);
                clear('phone');
              }}
              keyboardType="phone-pad"
              autoComplete="tel"
              editable={!loading}
              error={errors.phone}
            />
          </Card>

          <Card tone="tinted">
            <ChoiceGroup
              label="Consent"
              multiple
              choices={[
                {
                  value: 'consent',
                  label: "I am authorised to provide this information and consent to creating this child's profile.",
                },
              ]}
              value={consent ? ['consent'] : []}
              onChange={(value) => {
                setConsent((value as string[]).includes('consent'));
                clear('consent');
              }}
              error={errors.consent}
            />
          </Card>

          {saveError ? <Banner tone="danger" title="Profile not saved">{saveError}</Banner> : null}

          <Button
            label={isEditing ? 'Save changes' : adding ? 'Add child' : 'Save profile'}
            icon="content-save-check-outline"
            loading={loading}
            loadingLabel="Saving…"
            onPress={handleSubmit}
          />
          <AppText variant="caption" tone="muted" align="center">
            Information is used for screening and is visible only to you and healthcare
            professionals you authorise.
          </AppText>
        </>
      )}
    </Page>
  );
}
