import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import {
  AppText,
  BrandMark,
  Button,
  FeatureRow,
  Page,
  palette,
  radius,
  spacing,
  tints,
} from '../src/ui';

const PATHWAYS = [
  {
    icon: 'baby-face-outline' as const,
    title: 'Child development',
    detail: 'For parents and caregivers of children aged 1 month to 6 years.',
    tint: tints.peach,
  },
  {
    icon: 'head-heart-outline' as const,
    title: 'Adult brain health',
    detail: 'For adults aged 50 to 75 who want to look after brain health.',
    tint: tints.sky,
  },
];

export default function Welcome() {
  return (
    <Page
      footer={
        <View style={styles.footer}>
          <Button
            label="Get started"
            icon="arrow-right"
            iconPosition="right"
            onPress={() => router.push('/onboarding')}
            accessibilityHint="Learn how VitaBridge works and create an account"
            testID="get-started"
          />
          <Pressable
            onPress={() => router.push('/(auth)/login')}
            accessibilityRole="link"
            accessibilityLabel="Already have an account? Sign in"
            style={({ pressed }) => [styles.signIn, pressed && styles.pressed]}
            testID="sign-in"
          >
            <AppText tone="muted">Already have an account?</AppText>
            <AppText variant="bodyStrong" tone="primary">
              Sign in
            </AppText>
          </Pressable>
        </View>
      }
    >
      {/* Hero */}
      <View style={styles.hero}>
        <View style={styles.halo}>
          <BrandMark size="lg" />
        </View>
        <AppText variant="display" align="center" accessibilityRole="header">
          Early awareness for every stage of life
        </AppText>
        <AppText align="center" tone="muted">
          VitaBridge helps families and older adults record health observations, share them with
          healthcare professionals, and learn what supports a healthy brain.
        </AppText>
      </View>

      <FeatureRow
        items={[
          { icon: 'shield-lock-outline', title: 'Privacy first', caption: 'Only you and your care team see records', tint: 'mint' },
          { icon: 'robot-happy-outline', title: 'Nura AI guide', caption: 'Plain-language health education', tint: 'sky' },
          { icon: 'stethoscope', title: 'Professional review', caption: 'Qualified people make decisions', tint: 'peach' },
        ]}
      />

      <View style={{ gap: spacing.sm }}>
        <AppText variant="heading" accessibilityRole="header">
          Two screening pathways
        </AppText>
        {PATHWAYS.map((item) => (
          <View key={item.title} style={styles.pathway} accessible accessibilityLabel={`${item.title}. ${item.detail}`}>
            <View style={[styles.pathwayIcon, { backgroundColor: item.tint.bg }]}>
              <MaterialCommunityIcons name={item.icon} size={28} color={item.tint.fg} />
            </View>
            <View style={styles.pathwayText}>
              <AppText variant="bodyStrong">{item.title}</AppText>
              <AppText variant="caption" tone="muted">
                {item.detail}
              </AppText>
            </View>
          </View>
        ))}
      </View>

      <View style={styles.notice}>
        <MaterialCommunityIcons name="information-outline" size={22} color={palette.primary} />
        <AppText variant="caption" style={{ flex: 1 }}>
          VitaBridge supports screening and awareness. It does not diagnose any condition, and all
          clinical decisions stay with qualified healthcare professionals.
        </AppText>
      </View>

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
    gap: spacing.md,
    paddingTop: spacing.xl,
    paddingBottom: spacing.xl,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.xl,
    backgroundColor: tints.mint.bg,
  },
  halo: {
    padding: spacing.lg,
    borderRadius: radius.xl,
    backgroundColor: palette.surface,
  },
  pathway: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
  },
  pathwayIcon: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pathwayText: { flex: 1, gap: 2 },
  notice: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: palette.surfaceMuted,
  },
  footer: { gap: spacing.xs },
  signIn: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.xxs,
    minHeight: 48,
    borderRadius: radius.md,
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
