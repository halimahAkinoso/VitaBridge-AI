import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { registerStaff } from '../../src/api';
import { useAuth } from '../../src/auth/AuthContext';
import { errorMessage } from '../../src/lib/errors';
import { formatClinicCode } from '../../src/lib/format';
import { passwordChecks } from '../../src/lib/validation';
import { AppText, Banner, Button, Card, Page, ScreenHeader, TextField, palette, spacing } from '../../src/ui';

/**
 * A new clinic staff member creates their account with the code a clinic
 * gave them in person. They can use the clinic once it approves them.
 * People who already have an account sign in and use "Join a clinic".
 */
export default function JoinStaff() {
  const { signInWithToken } = useAuth();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(false);
  const checks = passwordChecks(password);

  const submit = async () => {
    const next: Record<string, string> = {};
    if (code.replace(/-/g, '').length !== 10) next.code = 'Enter all 10 characters of the staff code.';
    if (name.trim().length < 2) next.name = 'Enter your full name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = 'Enter a valid email address.';
    if (!checks.every((check) => check.ok)) next.password = 'Your password does not meet all the requirements below.';
    if (confirm !== password) next.confirm = 'The passwords do not match.';
    setErrors(next);
    setFormError('');
    if (Object.keys(next).length) return;
    setLoading(true);
    try {
      const response = await registerStaff({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
        invitation_code: code,
      });
      const { token, user } = response.data ?? {};
      if (!token || !user?.id) throw new Error('The server returned an incomplete response.');
      await signInWithToken(token, user);
      router.replace('/doctor/dashboard');
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Page header={<ScreenHeader title="Join your clinic" subtitle="For clinic staff with a staff code" fallbackHref="/(auth)/login" />}>
      <Banner tone="info">
        Already have a VitaBridge staff account? Sign in and choose Join a clinic instead, so you keep
        one account for every clinic.
      </Banner>
      <Card>
        <View style={styles.form}>
          <TextField
            label="Staff code"
            hint="From your clinic, for example ABCDE-23456."
            value={code}
            onChangeText={(value) => setCode(formatClinicCode(value))}
            autoCapitalize="characters"
            autoCorrect={false}
            required
            error={errors.code}
          />
          <TextField label="Full name" value={name} onChangeText={setName} autoComplete="name" required error={errors.name} />
          <TextField
            label="Work email address"
            hint="If the clinic entered your email on the code, use the same one."
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
            required
            error={errors.email}
          />
          <TextField
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureToggle
            autoComplete="new-password"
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
                <AppText variant="caption" tone={check.ok ? 'success' : 'muted'}>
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
      {formError ? <Banner tone="danger">{formError}</Banner> : null}
      <Button label="Create staff account" loading={loading} loadingLabel="Creating your account…" onPress={submit} />
    </Page>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.md },
  checks: { gap: spacing.xxs, marginTop: -spacing.xs },
  check: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
});
