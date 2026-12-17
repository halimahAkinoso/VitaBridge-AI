import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { getAdultProfile, saveAdultProfile } from '../../src/api';
import { classifyError, errorMessage } from '../../src/lib/errors';
import { checkAdultDob, formatAge } from '../../src/lib/validation';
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
  palette,
  radius,
  spacing,
} from '../../src/ui';

type AdultProfile = {
  name: string;
  dob: string;
  sex: string;
  nationality: string;
  language: string;
};

const INITIAL_PROFILE: AdultProfile = {
  name: '',
  dob: '',
  sex: '',
  nationality: '',
  language: 'en',
};

const SEX_OPTIONS = ['Female', 'Male', 'Prefer not to say'].map((value) => ({ value, label: value }));
const LANGUAGE_OPTIONS = [
  { label: 'English', value: 'en' },
  { label: 'Arabic', value: 'ar' },
];

type Errors = Partial<Record<keyof AdultProfile, string>>;

export default function AdultProfileScreen() {
  const [profile, setProfile] = useState<AdultProfile>(INITIAL_PROFILE);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [formError, setFormError] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [requiresSignIn, setRequiresSignIn] = useState(false);
  const [hasSavedProfile, setHasSavedProfile] = useState(false);

  const loadProfile = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');
      const response = await getAdultProfile();
      const data = response.data?.profile;
      setHasSavedProfile(Boolean(data));
      if (data) {
        setProfile({
          name: data.name || '',
          dob: data.dob || '',
          sex: data.sex || '',
          nationality: data.nationality || '',
          language: data.language === 'ar' ? 'ar' : 'en',
        });
      }
    } catch (error) {
      const needsAuthentication = classifyError(error) === 'unauthorized';
      setRequiresSignIn(needsAuthentication);
      setLoadError(
        needsAuthentication
          ? 'Please sign in to load and save your adult profile.'
          : errorMessage(error, 'Unable to load your profile. Please try again.')
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const updateField = (field: keyof AdultProfile, value: string) => {
    setFormError('');
    setErrors(({ [field]: _removed, ...rest }) => rest);
    setProfile((previous) => ({ ...previous, [field]: value }));
  };

  const dobCheck = profile.dob.trim() ? checkAdultDob(profile.dob) : null;

  const handleSave = async () => {
    const next: Errors = {};
    if (profile.name.trim().length < 2) next.name = 'Please enter your full name.';
    if (!profile.dob.trim()) next.dob = 'Please enter your date of birth.';
    else if (dobCheck && !dobCheck.ok) next.dob = dobCheck.message;
    if (!profile.sex) next.sex = 'Please choose an option, or Prefer not to say.';
    setErrors(next);
    setFormError('');
    if (Object.keys(next).length || !dobCheck?.ok) return;

    try {
      setSaving(true);
      const response = await saveAdultProfile({
        name: profile.name.trim(),
        dob: dobCheck.iso,
        sex: profile.sex,
        nationality: profile.nationality.trim() || undefined,
        language: profile.language,
      });
      const data = response.data;
      if (!data?.eligible) {
        setFormError(data?.message || 'The adult screening pathway is available for ages 50–75.');
        return;
      }
      setRequiresSignIn(false);
      router.replace('/adult/dashboard');
    } catch (error) {
      const needsAuthentication = classifyError(error) === 'unauthorized';
      setRequiresSignIn(needsAuthentication);
      setFormError(
        needsAuthentication
          ? 'Your session has ended. Sign in again before saving this profile.'
          : errorMessage(error, 'Unable to save your profile. Check your connection and try again.')
      );
    } finally {
      setSaving(false);
    }
  };

  const signIn = () =>
    router.replace({ pathname: '/(auth)/login', params: { pathway: 'adult' } });

  const header = (
    <ScreenHeader
      title={hasSavedProfile ? 'Your profile' : 'Create your profile'}
      subtitle="Adult brain health"
      fallbackHref="/adult/dashboard"
    />
  );

  if (loading) {
    return (
      <Page header={header}>
        <LoadingState label="Loading your profile…" />
      </Page>
    );
  }

  if (loadError && requiresSignIn) {
    return (
      <Page header={header}>
        <ErrorState title="Please sign in" message={loadError} />
        <Button label="Sign in to continue" icon="login" onPress={signIn} />
      </Page>
    );
  }

  return (
    <Page header={header}>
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
          <MaterialCommunityIcons name="account-heart-outline" size={34} color={palette.primary} />
        </View>
        <AppText tone="muted" style={{ flex: 1 }}>
          Let's get to know you. Your information helps prepare your personalised preventive brain
          health screening.
        </AppText>
      </View>

      {!hasSavedProfile && !loadError ? (
        <Banner
          tone="info"
          title="Did a clinic register you?"
          action={
            <Button
              label="Enter a clinic code"
              variant="secondary"
              icon="ticket-confirmation-outline"
              onPress={() => router.push('/clinics')}
            />
          }
        >
          Use the code the clinic gave you instead of filling this in, so the profile they created
          is linked to your account.
        </Banner>
      ) : null}

      {loadError ? <ErrorState message={loadError} onRetry={loadProfile} /> : null}

      <Card>
        <AppText variant="heading" accessibilityRole="header">
          Personal information
        </AppText>
        <TextField
          label="Full name"
          required
          value={profile.name}
          onChangeText={(value) => updateField('name', value)}
          autoCapitalize="words"
          autoComplete="name"
          error={errors.name}
        />
        <TextField
          label="Date of birth"
          required
          hint={
            dobCheck?.ok
              ? `Age ${formatAge(dobCheck.months)}. Screening is for ages 50 to 75.`
              : 'For example 1965-08-21 or 21/08/1965. Screening is for ages 50 to 75.'
          }
          value={profile.dob}
          onChangeText={(value) => updateField('dob', value)}
          keyboardType="numbers-and-punctuation"
          autoCorrect={false}
          error={errors.dob}
        />
        <ChoiceGroup
          label="Sex"
          choices={SEX_OPTIONS}
          value={profile.sex}
          onChange={(value) => updateField('sex', value as string)}
          horizontal
          error={errors.sex}
        />
        <TextField
          label="Nationality (optional)"
          value={profile.nationality}
          onChangeText={(value) => updateField('nationality', value)}
          autoCapitalize="words"
        />
      </Card>

      <Card>
        <AppText variant="heading" accessibilityRole="header">
          Communication
        </AppText>
        <ChoiceGroup
          label="Preferred language"
          choices={LANGUAGE_OPTIONS}
          value={profile.language}
          onChange={(value) => updateField('language', value as string)}
          horizontal
        />
      </Card>

      <Card tone="tinted">
        <AppText variant="bodyStrong">Your information matters</AppText>
        <AppText>
          Your profile supports preventive screening and personalised guidance. Screening does not
          provide a medical diagnosis.
        </AppText>
      </Card>

      {formError ? (
        <Banner
          tone="danger"
          action={requiresSignIn ? <Button label="Sign in to continue" variant="secondary" onPress={signIn} /> : undefined}
        >
          {formError}
        </Banner>
      ) : null}

      <Button
        label={hasSavedProfile ? 'Save changes' : 'Save profile and continue'}
        icon="content-save-check-outline"
        loading={saving}
        loadingLabel="Saving…"
        onPress={handleSave}
      />
    </Page>
  );
}
