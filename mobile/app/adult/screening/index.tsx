import React from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { AppText, Banner, Button, Card, Page, ScreenHeader, palette, radius, spacing } from '../../../src/ui';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

const STEPS: { icon: IconName; title: string; description: string }[] = [
  {
    icon: 'heart-pulse',
    title: 'Brain health baseline',
    description: 'Share information about your general health and wellbeing.',
  },
  {
    icon: 'ear-hearing',
    title: 'Hearing and vision',
    description: 'Complete the hearing and vision screening questions.',
  },
  {
    icon: 'clipboard-text-outline',
    title: 'Cognitive assessment',
    description: 'Complete an approved cognitive screening assessment when available.',
  },
  {
    icon: 'file-document-outline',
    title: 'Screening summary',
    description: 'Review your responses and recommended next steps.',
  },
];

export default function AdultScreeningIntro() {
  return (
    <Page
      header={
        <ScreenHeader
          title="Your brain health journey"
          subtitle="VitaBridge brain health"
          fallbackHref="/adult/dashboard"
        />
      }
      footer={
        <Button
          label="Begin assessment"
          icon="arrow-right"
          iconPosition="right"
          onPress={() => router.push('/adult/screening/baseline')}
        />
      }
    >
      <AppText tone="muted">
        This preventive screening pathway helps you become more aware of factors that may affect
        your brain health and cognitive wellbeing.
      </AppText>

      <Card>
        <AppText variant="heading" accessibilityRole="header">
          What to expect
        </AppText>
        {STEPS.map((step, index) => (
          <View key={step.title} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}>
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: radius.md,
                backgroundColor: palette.primarySoft,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <MaterialCommunityIcons name={step.icon} size={22} color={palette.primary} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="bodyStrong">
                {`${index + 1}. ${step.title}`}
              </AppText>
              <AppText tone="muted">{step.description}</AppText>
            </View>
          </View>
        ))}
      </Card>

      <Banner tone="info">
        Screening is not a medical diagnosis and does not replace assessment by a qualified
        healthcare professional.
      </Banner>
    </Page>
  );
}
