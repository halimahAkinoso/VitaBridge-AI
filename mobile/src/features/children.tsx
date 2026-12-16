import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { create } from 'zustand';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { ChildProfile, getChildren } from '../api';
import { useAuth } from '../auth/AuthContext';
import { AppText, palette, radius, spacing, TOUCH_TARGET } from '../ui';
import { formatAge, ageInMonths, parseDateInput } from '../lib/validation';

/**
 * Which child a guardian is currently looking at. Held in memory only (it is
 * just an id); after a restart the first child is selected again.
 */
type SelectedChildState = {
  selectedId: number | null;
  select: (id: number | null) => void;
};

export const useSelectedChildStore = create<SelectedChildState>()((set) => ({
  selectedId: null,
  select: (selectedId) => set({ selectedId }),
}));

export const childrenQueryKey = (userId?: number) => ['children', userId] as const;

export function useChildren() {
  const { user } = useAuth();
  const enabled = user?.role === 'parent';
  const query = useQuery({
    queryKey: childrenQueryKey(user?.id),
    queryFn: async () => (await getChildren()).data.children,
    enabled,
  });
  const { selectedId, select } = useSelectedChildStore();
  const children = query.data ?? [];
  const selected =
    children.find((child) => child.id === selectedId) ?? children[0] ?? null;
  return { ...query, children, selected, select };
}

export function childAgeLabel(child: Pick<ChildProfile, 'date_of_birth'>): string | null {
  const dob = child.date_of_birth ? parseDateInput(child.date_of_birth) : null;
  return dob ? formatAge(ageInMonths(dob)) : null;
}

export function GuardianStatus({ child }: { child: Pick<ChildProfile, 'guardian_verification'> }) {
  const verified = child.guardian_verification?.status === 'VERIFIED_BY_CLINIC';
  return (
    <View style={styles.statusRow}>
      <MaterialCommunityIcons
        name={verified ? 'shield-check' : 'account-check-outline'}
        size={16}
        color={verified ? palette.success : palette.textMuted}
      />
      <AppText variant="caption" tone={verified ? 'success' : 'muted'}>
        {verified && child.guardian_verification?.status === 'VERIFIED_BY_CLINIC'
          ? `Guardian checked in person by ${
              child.guardian_verification.verified_by_name
                ? `${child.guardian_verification.verified_by_name}, `
                : ''
            }${child.guardian_verification.clinic_name}`
          : 'Guardian details self-declared (not checked by a clinic)'}
      </AppText>
    </View>
  );
}

/** Horizontal list of the guardian's children; tap to switch. */
export function ChildSwitcher({
  children,
  selectedId,
  onSelect,
}: {
  children: ChildProfile[];
  selectedId: number | null;
  onSelect: (id: number) => void;
}) {
  if (children.length < 2) return null;
  return (
    <View style={styles.switcher} accessibilityRole="radiogroup" accessibilityLabel="Choose a child">
      {children.map((child) => {
        const active = child.id === selectedId;
        return (
          <Pressable
            key={child.id}
            onPress={() => onSelect(child.id)}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`${child.name}${active ? ', selected' : ''}`}
            style={({ pressed }) => [
              styles.chip,
              active && styles.chipActive,
              pressed && styles.chipPressed,
            ]}
          >
            {active ? (
              <MaterialCommunityIcons name="check" size={16} color={palette.textOnPrimary} />
            ) : null}
            <AppText variant="label" tone={active ? 'inverse' : 'default'}>
              {child.name}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  switcher: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minHeight: TOUCH_TARGET - 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    backgroundColor: palette.surface,
  },
  chipActive: { backgroundColor: palette.primary, borderColor: palette.primary },
  chipPressed: { opacity: 0.85 },
});
