import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { AppText } from './AppText';
import { palette, radius, spacing, TOUCH_TARGET } from './tokens';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

export type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: Variant;
  icon?: IconName;
  iconPosition?: 'left' | 'right';
  loading?: boolean;
  loadingLabel?: string;
  disabled?: boolean;
  fullWidth?: boolean;
  accessibilityHint?: string;
  style?: ViewStyle;
  testID?: string;
};

const VARIANT = {
  primary: {
    bg: palette.primary,
    bgPressed: palette.primaryPressed,
    fg: palette.textOnPrimary,
    border: palette.primary,
  },
  secondary: {
    bg: palette.surface,
    bgPressed: palette.primarySoft,
    fg: palette.primary,
    border: palette.primary,
  },
  ghost: {
    bg: 'transparent',
    bgPressed: palette.primarySoft,
    fg: palette.primary,
    border: 'transparent',
  },
  danger: {
    bg: palette.surface,
    bgPressed: palette.dangerSoft,
    fg: palette.danger,
    border: palette.danger,
  },
} as const;

export function Button({
  label,
  onPress,
  variant = 'primary',
  icon,
  iconPosition = 'left',
  loading = false,
  loadingLabel,
  disabled = false,
  fullWidth = true,
  accessibilityHint,
  style,
  testID,
}: ButtonProps) {
  const colors = VARIANT[variant];
  const inactive = disabled || loading;

  const iconNode = icon ? (
    <MaterialCommunityIcons name={icon} size={20} color={colors.fg} />
  ) : null;

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={loading && loadingLabel ? loadingLabel : label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      style={({ pressed }) => [
        styles.base,
        {
          backgroundColor: pressed ? colors.bgPressed : colors.bg,
          borderColor: colors.border,
          alignSelf: fullWidth ? 'stretch' : 'flex-start',
          opacity: disabled && !loading ? 0.5 : 1,
        },
        style,
      ]}
    >
      <View style={styles.row}>
        {loading ? (
          <ActivityIndicator color={colors.fg} />
        ) : (
          iconPosition === 'left' && iconNode
        )}
        <AppText variant="bodyStrong" style={{ color: colors.fg }}>
          {loading && loadingLabel ? loadingLabel : label}
        </AppText>
        {!loading && iconPosition === 'right' && iconNode}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: TOUCH_TARGET,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1.5,
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
});
