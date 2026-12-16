import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { AppText } from './AppText';
import { palette, radius, spacing, TOUCH_TARGET } from './tokens';

export type Choice = { value: string; label: string; description?: string };

/**
 * Single- or multi-select list of large choice rows. Selection is shown with
 * a filled radio/checkbox icon and a border, not by colour alone, and is
 * announced to screen readers.
 */
export function ChoiceGroup({
  label,
  choices,
  value,
  onChange,
  multiple = false,
  error,
  horizontal = false,
}: {
  label: string;
  choices: Choice[];
  value: string | string[] | undefined;
  onChange: (value: string | string[]) => void;
  multiple?: boolean;
  error?: string;
  horizontal?: boolean;
}) {
  const selected = new Set(
    Array.isArray(value) ? value : value ? [value] : []
  );

  const toggle = (choice: string) => {
    if (!multiple) {
      onChange(choice);
      return;
    }
    const next = new Set(selected);
    if (next.has(choice)) next.delete(choice);
    else next.add(choice);
    onChange(Array.from(next));
  };

  return (
    <View
      style={styles.wrap}
      accessibilityRole={multiple ? undefined : 'radiogroup'}
      accessibilityLabel={label}
    >
      <AppText variant="bodyStrong">{label}</AppText>
      <View style={horizontal ? styles.rowWrap : styles.column}>
        {choices.map((choice) => {
          const isOn = selected.has(choice.value);
          const icon = multiple
            ? isOn
              ? 'checkbox-marked'
              : 'checkbox-blank-outline'
            : isOn
              ? 'radiobox-marked'
              : 'radiobox-blank';

          return (
            <Pressable
              key={choice.value}
              onPress={() => toggle(choice.value)}
              accessibilityRole={multiple ? 'checkbox' : 'radio'}
              accessibilityState={{ checked: isOn, selected: isOn }}
              accessibilityLabel={
                choice.description
                  ? `${choice.label}. ${choice.description}`
                  : choice.label
              }
              style={({ pressed }) => [
                styles.choice,
                horizontal && styles.choiceHorizontal,
                isOn && styles.choiceOn,
                pressed && !isOn && styles.pressed,
              ]}
            >
              <MaterialCommunityIcons
                name={icon}
                size={24}
                color={isOn ? palette.primary : palette.textMuted}
              />
              <View style={styles.choiceText}>
                <AppText
                  variant={isOn ? 'bodyStrong' : 'body'}
                  tone={isOn ? 'primary' : 'default'}
                >
                  {choice.label}
                </AppText>
                {choice.description ? (
                  <AppText variant="caption" tone="muted">
                    {choice.description}
                  </AppText>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>
      {error ? (
        <AppText variant="caption" tone="danger" accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: spacing.sm,
  },
  column: {
    gap: spacing.xs,
  },
  rowWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: TOUCH_TARGET,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  choiceHorizontal: {
    flexGrow: 1,
    flexBasis: '45%',
  },
  choiceOn: {
    borderColor: palette.primary,
    borderWidth: 2,
    backgroundColor: palette.primarySoft,
  },
  pressed: {
    backgroundColor: palette.surfaceMuted,
  },
  choiceText: {
    flex: 1,
  },
});
