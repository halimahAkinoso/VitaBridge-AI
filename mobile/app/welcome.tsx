import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import {
  AppText,
  BrandMark,
  Button,
  Card,
  Page,
  palette,
  radius,
  spacing,
} from '../src/ui';

const PATHWAYS = [
  {
    icon: 'baby-face-outline' as const,
    title: 'Child development',
    detail: 'For parents and caregivers of children aged 1 month to 6 years.',
  },
  {
    icon: 'head-heart-outline' as const,
    title: 'Adult brain health',
    detail: 'For adults aged 50 to 75 who want to look after brain health.',
  },
];

export default function Welcome() {
  return (
    <Page>
      <View style={styles.hero}>
        <BrandMark size="lg" />
        <AppText variant="title" align="center" style={styles.heading}>
          Early awareness for every stage of life
        </AppText>
        <AppText tone="muted" align="center">
          VitaBridge helps families and older adults record health
          observations, share them with healthcare professionals, and learn
          what supports a healthy brain.
        </AppText>
      </View>

      <View style={styles.pathways}>
        {PATHWAYS.map((item) => (
          <Card key={item.title} style={styles.pathway}>
            <View style={styles.pathwayIcon}>
              <MaterialCommunityIcons
                name={item.icon}
                size={28}
                color={palette.primary}
              />
            </View>
            <View style={styles.pathwayText}>
              <AppText variant="bodyStrong">{item.title}</AppText>
              <AppText variant="caption" tone="muted">
                {item.detail}
              </AppText>
            </View>
          </Card>
        ))}
      </View>

      <View style={styles.actions}>
        <Button
          label="Get started"
          icon="arrow-right"
          iconPosition="right"
          onPress={() => router.push('/onboarding')}
          accessibilityHint="Learn how VitaBridge works and create an account"
          testID="get-started"
        />
        <Button
          label="I already have an account"
          variant="secondary"
          onPress={() => router.push('/(auth)/login')}
          testID="sign-in"
        />
      </View>

      <Card tone="tinted" style={styles.privacy}>
        <MaterialCommunityIcons
          name="shield-lock-outline"
          size={24}
          color={palette.primary}
        />
        <View style={styles.pathwayText}>
          <AppText variant="bodyStrong">Your privacy and safety</AppText>
          <AppText variant="caption">
            Only you and authorised healthcare professionals can see your
            records. VitaBridge supports screening and awareness. It does
            not diagnose any condition.
          </AppText>
        </View>
      </Card>

      <Pressable
        onPress={() =>
          router.push({
            pathname: '/(auth)/login',
            params: { pathway: 'practitioner' },
          })
        }
        accessibilityRole="link"
        accessibilityLabel="Healthcare professional sign in"
        style={({ pressed }) => [styles.practitioner, pressed && styles.pressed]}
      >
        <MaterialCommunityIcons name="stethoscope" size={20} color={palette.primary} />
        <AppText variant="label" tone="primary">
          Healthcare professional sign in
        </AppText>
      </Pressable>

      <AppText variant="caption" tone="muted" align="center">
        Early Awareness. Informed Action. Better Brain Health.
      </AppText>
    </Page>
  );
}

const styles = StyleSheet.create({
  hero: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingTop: spacing.xl,
  },
  heading: { marginTop: spacing.md },
  pathways: { gap: spacing.sm },
  pathway: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
  },
  pathwayIcon: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    backgroundColor: palette.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pathwayText: { flex: 1, gap: 2 },
  actions: { gap: spacing.sm },
  privacy: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'flex-start',
  },
  practitioner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    minHeight: 48,
    borderRadius: radius.md,
  },
  pressed: { backgroundColor: palette.primarySoft },
});
