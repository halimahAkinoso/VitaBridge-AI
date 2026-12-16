import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { register } from '../../src/api';
import { useAuth } from '../../src/auth/AuthContext';
import { homeFor } from '../../src/auth/routes';
import { errorMessage } from '../../src/lib/errors';
import { passwordChecks } from '../../src/lib/validation';
import {
  AppText,
  Banner,
  Button,
  Card,
  ChoiceGroup,
  Page,
  ScreenHeader,
  TextField,
  palette,
  spacing,
} from '../../src/ui';

type AccountType = 'parent' | 'adult';

export default function Register() {
  const params = useLocalSearchParams<{ role?: string; pathway?: string }>();
  const initial: AccountType | undefined =
    params.role === 'parent' || params.pathway === 'child'
      ? 'parent'
      : params.role === 'adult' || params.pathway === 'adult'
        ? 'adult'
        : undefined;

  const { signInWithToken } = useAuth();
  const [accountType, setAccountType] = useState<AccountType | undefined>(initial);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(false);

  const checks = passwordChecks(password);

  const submit = async () => {
    const next: Record<string, string> = {};
    if (!accountType) next.accountType = 'Choose who this account is for.';
    if (name.trim().length < 2) next.name = 'Enter your full name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      next.email = 'Enter a valid email address, for example name@example.com.';
    }
    if (!checks.every((check) => check.ok)) {
      next.password = 'Your password does not meet all the requirements below.';
    }
    if (confirm !== password) next.confirm = 'The passwords do not match.';
    if (!acknowledged) next.ack = 'Please confirm you have read this.';
    setErrors(next);
    setFormError('');
    if (Object.keys(next).length) return;

    setLoading(true);
    try {
      const response = await register({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
        role: accountType,
      });
      const { token, user } = response.data ?? {};
      if (!token || !user?.id) {
        throw new Error('The server returned an incomplete response.');
      }
      await signInWithToken(token, user);
      router.replace(homeFor(user.role, false) as never);
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Page
      header={
        <ScreenHeader
          title="Create your account"
          subtitle="Takes about two minutes"
          fallbackHref="/onboarding"
        />
      }
    >
      <Card>
        <ChoiceGroup
          label="Who is this account for?"
          value={accountType}
          onChange={(value) => setAccountType(value as AccountType)}
          error={errors.accountType}
          choices={[
            {
              value: 'parent',
              label: 'Parent or caregiver',
              description: 'For a child aged 1 month to 6 years',
            },
            {
              value: 'adult',
              label: 'Myself, aged 50 to 75',
              description: 'Adult brain health',
            },
          ]}
        />
      </Card>

      <Card>
        <View style={styles.form}>
          <TextField
            label="Full name"
            value={name}
            onChangeText={setName}
            autoComplete="name"
            textContentType="name"
            required
            error={errors.name}
          />
          <TextField
            label="Email address"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            required
            error={errors.email}
          />
          <TextField
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureToggle
            autoComplete="new-password"
            textContentType="newPassword"
            required
            error={errors.password}
          />
          <View style={styles.checks} accessibilityLabel="Password requirements">
            {checks.map((check) => (
              <View key={check.label} style={styles.check}>
                <MaterialCommunityIcons
                  name={check.ok ? 'check-circle' : 'circle-outline'}
                  size={18}
                  color={check.ok ? palette.success : palette.textMuted}
                />
                <AppText
                  variant="caption"
                  tone={check.ok ? 'success' : 'muted'}
                  accessibilityLabel={`${check.label}: ${check.ok ? 'met' : 'not met'}`}
                >
                  {check.label}
                </AppText>
              </View>
            ))}
          </View>
          <TextField
            label="Confirm password"
            value={confirm}
            onChangeText={setConfirm}
            secureToggle
            autoComplete="new-password"
            required
            error={errors.confirm}
          />
        </View>
      </Card>

      <Card tone="tinted">
        <ChoiceGroup
          label="Before you continue"
          multiple
          value={acknowledged ? ['ack'] : []}
          onChange={(value) => setAcknowledged((value as string[]).includes('ack'))}
          error={errors.ack}
          choices={[
            {
              value: 'ack',
              label: 'I understand that VitaBridge supports screening and awareness and does not diagnose. Healthcare professionals make clinical decisions.',
            },
          ]}
        />
      </Card>

      {formError ? <Banner tone="danger">{formError}</Banner> : null}

      <Button
        label="Create account"
        loading={loading}
        loadingLabel="Creating your account…"
        onPress={submit}
        testID="register-submit"
      />
      <Button
        label="I already have an account"
        variant="ghost"
        onPress={() => router.replace('/(auth)/login')}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.md },
  checks: { gap: spacing.xxs, marginTop: -spacing.xs },
  check: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
});
