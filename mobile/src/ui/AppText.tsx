import React from 'react';
import { StyleSheet, Text, TextProps, TextStyle } from 'react-native';

import { palette, typography, TypeVariant } from './tokens';
import { usePreferences, useTextScale } from './preferences';

type Tone =
  | 'default'
  | 'muted'
  | 'primary'
  | 'inverse'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info';

const TONE_COLOR: Record<Tone, string> = {
  default: palette.text,
  muted: palette.textMuted,
  primary: palette.primary,
  inverse: palette.textOnPrimary,
  success: palette.success,
  warning: palette.warning,
  danger: palette.danger,
  info: palette.info,
};

export type AppTextProps = TextProps & {
  variant?: TypeVariant;
  tone?: Tone;
  align?: TextStyle['textAlign'];
};

/**
 * Text that follows the design scale and the user's in-app text size.
 * OS-level font scaling still applies on top (never disabled).
 */
export function AppText({
  variant = 'body',
  tone = 'default',
  align,
  style,
  ...rest
}: AppTextProps) {
  const scale = useTextScale();
  const highContrast = usePreferences((state) => state.highContrast);
  const base = typography[variant];
  const color =
    highContrast && tone === 'muted' ? palette.text : TONE_COLOR[tone];

  return (
    <Text
      {...rest}
      maxFontSizeMultiplier={2}
      accessibilityRole={
        rest.accessibilityRole ??
        (variant === 'display' || variant === 'title' || variant === 'heading'
          ? 'header'
          : undefined)
      }
      style={StyleSheet.flatten([
        base,
        {
          fontSize: base.fontSize * scale,
          lineHeight: base.lineHeight * scale,
          color,
          textAlign: align,
        },
        style,
      ])}
    />
  );
}
