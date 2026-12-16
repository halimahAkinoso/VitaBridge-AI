import React, { useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { getCurrentUser } from '../../src/api';
import { useAuth } from '../../src/auth/AuthContext';
import { homeFor } from '../../src/auth/routes';
import { classifyError, errorMessage } from '../../src/lib/errors';
import {
  AppText,
  Banner,
  BrandMark,
  Button,
  Card,
  Page,
  ScreenHeader,
  TextField,
  spacing,
} from '../../src/ui';

export default function Login() {
  const { pathway } = useLocalSearchParams<{ pathway?: string }>();
  const isPractitioner = pathway === 'practitioner';
  const { login, sessionExpired } = useAuth();

  const passwordRef = useRef<TextInput>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [formError, setFormError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showReset, setShowReset] = useState(false);

  const submit = async () => {
    const nextErrors: typeof errors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      nextErrors.email = 'Enter the email address you registered with.';
    }
    if (!password) nextErrors.password = 'Enter your password.';
    setErrors(nextErrors);
    setFormError('');
    if (Object.keys(nextErrors).length) return;

    setLoading(true);
    try {
      const user = await login(email, password);
      let profileComplete = true;
      if (user.role === 'adult' || user.role === 'parent') {
        const me = await getCurrentUser();
        profileComplete = me.data?.profile_complete === true;
      }
      router.replace(homeFor(user.role, profileComplete) as never);
    } catch (error) {
      setFormError(
        classifyError(error) === 'unauthorized'
          ? 'That email and password do not match our records. Check both and try again.'
          : errorMessage(error)
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Page header={<ScreenHeader title="" fallbackHref="/welcome" />}>
      <BrandMark size="md" />

      <View style={styles.heading}>
        <AppText variant="title" align="center">
          {isPractitioner ? 'Healthcare professional sign in' : 'Welcome back'}
        </AppText>
        <AppText tone="muted" align="center">
          {isPractitioner
            ? 'Use the account your administrator created for you.'
            : 'Sign in to continue to your records.'}
        </AppText>
      </View>

      {sessionExpired ? (
        <Banner tone="warning" title="You were signed out">
          For your security, sessions end after one hour. Please sign in
          again. Anything you saved is still there.
        </Banner>
      ) : null}

      <Card>
        <View style={styles.form}>
          <TextField
            label="Email address"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="username"
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
            error={errors.email}
            testID="login-email"
          />
          <TextField
            ref={passwordRef}
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureToggle
            autoComplete="password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={submit}
            error={errors.password}
            testID="login-password"
          />
          {formError ? <Banner tone="danger">{formError}</Banner> : null}
          <Button
            label="Sign in"
            loading={loading}
            loadingLabel="Signing in…"
            onPress={submit}
            testID="login-submit"
          />
          <Button
            label="Forgot your password?"
            variant="ghost"
            onPress={() => setShowReset((value) => !value)}
          />
          {showReset ? (
            <Banner tone="info">
              Password reset by email is not available yet. Please contact
              your VitaBridge administrator or care team to reset your
              password.
            </Banner>
          ) : null}
        </View>
      </Card>

      {!isPractitioner ? (
        <View style={styles.footer}>
          <AppText tone="muted" align="center">
            New to VitaBridge?
          </AppText>
          <Button
            label="Create an account"
            variant="secondary"
            onPress={() => router.push('/onboarding')}
          />
        </View>
      ) : (
        <Button
          label="New clinic staff? Join with a staff code"
          variant="ghost"
          onPress={() => router.push('/(auth)/join-staff')}
        />
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  heading: { gap: spacing.xs },
  form: { gap: spacing.md },
  footer: { gap: spacing.sm },
});
