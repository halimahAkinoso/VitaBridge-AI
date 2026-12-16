import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import {
  ActionCard,
  AppText,
  Button,
  Card,
  Page,
  ProgressSteps,
  ScreenHeader,
  palette,
  radius,
  spacing,
} from '../src/ui';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

type Step = {
  icon: IconName;
  title: string;
  points: { icon: IconName; text: string }[];
};

const STEPS: Step[] = [
  {
    icon: 'bridge',
    title: 'What VitaBridge does',
    points: [
      {
        icon: 'clipboard-text-outline',
        text: 'Guides you through short screening questionnaires and saves your answers securely.',
      },
      {
        icon: 'account-group-outline',
        text: 'Serves parents and caregivers of young children, and adults aged 50 to 75.',
      },
      {
        icon: 'history',
        text: 'Keeps a history of what you have recorded, so changes are easier to discuss.',
      },
    ],
  },
  {
    icon: 'map-marker-path',
    title: 'Two screening pathways',
    points: [
      {
        icon: 'baby-face-outline',
        text: 'Child development: caregiver observations across movement, communication, social and thinking skills, for ages 1 month to 6 years.',
      },
      {
        icon: 'head-heart-outline',
        text: 'Adult brain health: a health and lifestyle baseline, plus hearing and vision questions, for ages 50 to 75.',
      },
      {
        icon: 'lock-clock',
        text: 'Cognitive tests are added only once they are licensed and clinically approved.',
      },
    ],
  },
  {
    icon: 'stethoscope',
    title: 'Healthcare professionals decide',
    points: [
      {
        icon: 'account-check-outline',
        text: 'Authorised healthcare professionals review what you submit and record any follow-up or referral.',
      },
      {
        icon: 'clock-outline',
        text: 'You can see when a submission is awaiting review, has been reviewed, or needs follow-up.',
      },
      {
        icon: 'alert-outline',
        text: 'If you are worried about urgent symptoms, contact a doctor or emergency services. Do not wait for a review.',
      },
    ],
  },
  {
    icon: 'shield-lock-outline',
    title: 'Your information and Nura AI',
    points: [
      {
        icon: 'eye-off-outline',
        text: 'Only you and authorised professionals can see your records. Reminders never contain health details.',
      },
      {
        icon: 'robot-happy-outline',
        text: 'Nura AI answers general questions about brain health and development. It can be wrong, and it never diagnoses.',
      },
      {
        icon: 'scale-balance',
        text: 'Screening raises awareness. It is not a diagnosis.',
      },
    ],
  },
];

export default function Onboarding() {
  const [index, setIndex] = useState(0);
  const total = STEPS.length + 1; // + pathway choice
  const isChoice = index === STEPS.length;
  const step = STEPS[index];

  const back = () => {
    if (index === 0) {
      if (router.canGoBack()) router.back();
      else router.replace('/welcome');
    } else {
      setIndex(index - 1);
    }
  };

  const choose = (role: 'parent' | 'adult') =>
    router.push({ pathname: '/(auth)/register', params: { role } });

  return (
    <Page
      header={
        <ScreenHeader
          title={isChoice ? 'Choose your pathway' : 'How VitaBridge works'}
          onBack={back}
          right={
            !isChoice ? (
              <Button
                label="Skip"
                variant="ghost"
                fullWidth={false}
                onPress={() => setIndex(STEPS.length)}
                accessibilityHint="Skip to choosing a pathway"
              />
            ) : undefined
          }
        />
      }
      footer={
        !isChoice ? (
          <Button
            label={index === STEPS.length - 1 ? 'Choose a pathway' : 'Next'}
            icon="arrow-right"
            iconPosition="right"
            onPress={() => setIndex(index + 1)}
            testID="onboarding-next"
          />
        ) : undefined
      }
    >
      <ProgressSteps current={index + 1} total={total} />

      {!isChoice && step ? (
        <>
          <View style={styles.hero}>
            <View style={styles.heroIcon}>
              <MaterialCommunityIcons
                name={step.icon}
                size={40}
                color={palette.primary}
              />
            </View>
            <AppText variant="title" align="center">
              {step.title}
            </AppText>
          </View>
          <Card>
            <View style={styles.points}>
              {step.points.map((point) => (
                <View key={point.text} style={styles.point}>
                  <MaterialCommunityIcons
                    name={point.icon}
                    size={24}
                    color={palette.primary}
                  />
                  <AppText style={styles.pointText}>{point.text}</AppText>
                </View>
              ))}
            </View>
          </Card>
        </>
      ) : (
        <>
          <AppText tone="muted">
            Choose the account that fits you. Each account sees only its own
            records.
          </AppText>
          <ActionCard
            icon="baby-face-outline"
            title="I am a parent or caregiver"
            description="Child development, ages 1 month to 6 years"
            onPress={() => choose('parent')}
            testID="choose-parent"
          />
          <ActionCard
            icon="head-heart-outline"
            title="I am an adult aged 50 to 75"
            description="Adult brain health and healthy ageing"
            onPress={() => choose('adult')}
            testID="choose-adult"
          />
          <Button
            label="I already have an account"
            variant="ghost"
            onPress={() => router.push('/(auth)/login')}
          />
        </>
      )}
    </Page>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', gap: spacing.md, paddingTop: spacing.md },
  heroIcon: {
    width: 84,
    height: 84,
    borderRadius: radius.xl,
    backgroundColor: palette.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  points: { gap: spacing.lg },
  point: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  pointText: { flex: 1 },
});
