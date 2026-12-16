import React, { forwardRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  TextInputProps,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { AppText } from './AppText';
import { useTextScale } from './preferences';
import { palette, radius, spacing, TOUCH_TARGET } from './tokens';

export type TextFieldProps = TextInputProps & {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  /** Shows a show/hide toggle for password fields. */
  secureToggle?: boolean;
};

export const TextField = forwardRef<TextInput, TextFieldProps>(
  function TextField(
    { label, hint, error, required, secureToggle, style, ...input },
    ref
  ) {
    const [focused, setFocused] = useState(false);
    const [hidden, setHidden] = useState(true);
    const scale = useTextScale();
    const secure = secureToggle ? hidden : input.secureTextEntry;

    return (
      <View style={styles.wrap}>
        <AppText variant="label">
          {label}
          {required ? (
            <AppText variant="label" tone="danger" accessibilityLabel="required">
              {' *'}
            </AppText>
          ) : null}
        </AppText>
        {hint ? (
          <AppText variant="caption" tone="muted">
            {hint}
          </AppText>
        ) : null}
        <View
          style={[
            styles.field,
            focused && styles.focused,
            Boolean(error) && styles.errored,
          ]}
        >
          <TextInput
            ref={ref}
            placeholderTextColor={palette.textMuted}
            accessibilityLabel={label}
            accessibilityHint={hint}
            {...input}
            secureTextEntry={secure}
            onFocus={(event) => {
              setFocused(true);
              input.onFocus?.(event);
            }}
            onBlur={(event) => {
              setFocused(false);
              input.onBlur?.(event);
            }}
            style={[
              styles.input,
              { fontSize: 17 * scale },
              input.multiline && styles.multiline,
              style,
            ]}
          />
          {secureToggle ? (
            <Pressable
              onPress={() => setHidden((value) => !value)}
              accessibilityRole="button"
              accessibilityLabel={hidden ? 'Show password' : 'Hide password'}
              hitSlop={8}
              style={styles.toggle}
            >
              <MaterialCommunityIcons
                name={hidden ? 'eye-outline' : 'eye-off-outline'}
                size={22}
                color={palette.textMuted}
              />
            </Pressable>
          ) : null}
        </View>
        {error ? (
          <View style={styles.errorRow} accessibilityLiveRegion="polite">
            <MaterialCommunityIcons
              name="alert-circle"
              size={16}
              color={palette.danger}
            />
            <AppText variant="caption" tone="danger" style={styles.errorText}>
              {error}
            </AppText>
          </View>
        ) : null}
      </View>
    );
  }
);

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.xxs + 2,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: TOUCH_TARGET,
    borderWidth: 1.5,
    borderColor: palette.borderStrong,
    borderRadius: radius.md,
    backgroundColor: palette.surface,
  },
  focused: {
    borderColor: palette.primary,
    borderWidth: 2,
  },
  errored: {
    borderColor: palette.danger,
  },
  input: {
    flex: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: palette.text,
  },
  multiline: {
    minHeight: 110,
    textAlignVertical: 'top',
  },
  toggle: {
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xxs,
  },
  errorText: {
    flex: 1,
  },
});
