import React, { useState } from 'react';
import { router } from 'expo-router';

import { createDoctorAccount } from '../../src/api';
import { errorMessage } from '../../src/lib/errors';
import { passwordChecks } from '../../src/lib/validation';
import { AppText, Banner, Button, Card, Page, ScreenHeader, TextField } from '../../src/ui';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function CreateDoctorScreen() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState('');
  const [created, setCreated] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    const next: Record<string, string> = {};
    if (name.trim().length < 2) next.name = "Enter the professional's full name.";
    if (!EMAIL.test(email.trim())) next.email = 'Enter a valid email address.';
    const unmet = passwordChecks(password).filter((check) => !check.ok);
    if (unmet.length) next.password = `Password needs: ${unmet.map((c) => c.label.toLowerCase()).join(', ')}.`;
    setErrors(next);
    setFailure('');
    if (Object.keys(next).length) return;

    try {
      setLoading(true);
      await createDoctorAccount({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        password,
      });
      setCreated(name.trim());
      setName('');
      setEmail('');
      setPassword('');
    } catch (error) {
      setFailure(errorMessage(error, 'Unable to create the account. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Page
      header={
        <ScreenHeader
          title="Create professional account"
          subtitle="Register a new healthcare practitioner"
          fallbackHref="/admin/dashboard"
        />
      }
    >
      {created ? (
        <Banner tone="success" title="Account created">
          {created} can now sign in through Practitioner Access with the temporary password you
          set. Share it with them in person or by another secure route.
        </Banner>
      ) : null}

      <Card>
        <TextField
          label="Full name"
          required
          value={name}
          onChangeText={setName}
          autoCapitalize="words"
          error={errors.name}
        />
        <TextField
          label="Email address"
          required
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          error={errors.email}
        />
        <TextField
          label="Temporary password"
          required
          hint="At least 12 characters, with a letter and a number or symbol."
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          secureToggle
          error={errors.password}
        />
        {failure ? <Banner tone="danger">{failure}</Banner> : null}
        <Button
          label="Create account"
          icon="account-plus-outline"
          loading={loading}
          loadingLabel="Creating account…"
          onPress={submit}
        />
      </Card>

      <Button
        label="Back to dashboard"
        variant="ghost"
        onPress={() => router.replace('/admin/dashboard')}
      />
      <AppText variant="caption" tone="muted">
        Use synthetic accounts for the demo. Do not enter real patient information.
      </AppText>
    </Page>
  );
}
