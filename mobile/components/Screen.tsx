import React, { ReactNode } from 'react';
import { SafeAreaView, ScrollView, StyleSheet, View } from 'react-native';

import { CONTENT_MAX_WIDTH, palette, ScreenHeader, spacing } from '../src/ui';

interface ScreenProps {
  children: ReactNode;
  scroll?: boolean;
  /** When set, shows the standard header with a back button. */
  title?: string;
  subtitle?: string;
  /** Where "back" goes when there is no history (deep link, web refresh). */
  fallbackHref?: string;
}

/**
 * Legacy page wrapper, kept for screens not yet moved to `Page` from
 * `src/ui`. Now uses the design tokens and caps content width.
 */
export function Screen({
  children,
  scroll = true,
  title,
  subtitle,
  fallbackHref,
}: ScreenProps) {
  const header =
    title !== undefined ? (
      <ScreenHeader title={title} subtitle={subtitle} fallbackHref={fallbackHref} />
    ) : null;

  return (
    <SafeAreaView style={styles.safe}>
      {header}
      {scroll ? (
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.body}>{children}</View>
        </ScrollView>
      ) : (
        <View style={styles.fixedBody}>{children}</View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.background },
  scrollView: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingBottom: spacing.xxl },
  body: {
    flexGrow: 1,
    padding: spacing.lg,
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH + spacing.lg * 2,
    alignSelf: 'center',
  },
  fixedBody: { flex: 1 },
});
