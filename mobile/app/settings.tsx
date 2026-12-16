import React, { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { router } from 'expo-router';

import { useAuth } from '../src/auth/AuthContext';
import { homeFor } from '../src/auth/routes';
import {
  AppText,
  Banner,
  Button,
  Card,
  ChoiceGroup,
  ConfirmDialog,
  Page,
  ScreenHeader,
  Section,
  TEXT_SIZE_LABEL,
  TextSize,
  palette,
  spacing,
  usePreferences,
} from '../src/ui';
import { NotificationPreferencesCard } from '../src/features/NotificationPreferencesCard';

const ROLE_LABEL: Record<string, string> = {
  adult: 'Adult brain health',
  parent: 'Parent or caregiver',
  doctor: 'Healthcare professional',
  staff: 'Clinic staff',
  admin: 'Administrator',
  technician: 'Technician',
};

export default function Settings() {
  const { user, profileComplete, logout } = useAuth();
  const { textSize, setTextSize, highContrast, setHighContrast } =
    usePreferences();
  const [confirming, setConfirming] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const signOut = async () => {
    setSigningOut(true);
    await logout();
    setConfirming(false);
    setSigningOut(false);
    router.replace('/welcome');
  };

  return (
    <Page
      header={
        <ScreenHeader
          title="Settings"
          subtitle="Account, display and privacy"
          fallbackHref={homeFor(user?.role, profileComplete ?? true)}
        />
      }
    >
      <Card>
        <AppText variant="overline" tone="muted">
          SIGNED IN AS
        </AppText>
        <AppText variant="heading">{user?.name}</AppText>
        <AppText tone="muted">{user?.email}</AppText>
        <AppText variant="caption" tone="primary" style={styles.role}>
          {ROLE_LABEL[user?.role ?? ''] ?? user?.role}
        </AppText>
      </Card>

      <Section
        title="Display"
        description="Make text easier to read. Your phone's own text size setting also applies."
      >
        <Card>
          <ChoiceGroup
            label="Text size"
            value={textSize}
            onChange={(value) => setTextSize(value as TextSize)}
            choices={(Object.keys(TEXT_SIZE_LABEL) as TextSize[]).map(
              (key) => ({ value: key, label: TEXT_SIZE_LABEL[key] })
            )}
          />
          <View style={styles.switchRow}>
            <View style={styles.switchText}>
              <AppText variant="bodyStrong">Higher contrast text</AppText>
              <AppText variant="caption" tone="muted">
                Shows secondary text in full-strength colour.
              </AppText>
            </View>
            <Switch
              value={highContrast}
              onValueChange={setHighContrast}
              trackColor={{ true: palette.primary, false: palette.borderStrong }}
              accessibilityLabel="Higher contrast text"
            />
          </View>
        </Card>
      </Section>

      {user?.role === 'adult' || user?.role === 'parent' ? (
        <Section title="Notifications">
          <NotificationPreferencesCard />
        </Section>
      ) : null}

      <Section title="Privacy">
        <Banner tone="info" title="How your information is used">
          Your screening answers are stored securely and are seen only by you
          and authorised healthcare professionals. Nura AI gives general
          education and does not diagnose.
        </Banner>
      </Section>

      <Button
        label="Sign out"
        icon="logout"
        variant="danger"
        onPress={() => setConfirming(true)}
        testID="sign-out"
      />

      <ConfirmDialog
        visible={confirming}
        title="Sign out of VitaBridge?"
        message="Your saved records stay safe. You will need your email and password to sign back in."
        confirmLabel="Sign out"
        destructive
        loading={signingOut}
        onConfirm={signOut}
        onCancel={() => setConfirming(false)}
      />
    </Page>
  );
}

const styles = StyleSheet.create({
  role: { marginTop: spacing.xs },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  switchText: { flex: 1 },
});
