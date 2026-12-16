import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { Clinic, Permission, getClinics } from '../api';
import { useAuth } from '../auth/AuthContext';
import {
  activeClinics,
  permissionsInContext,
  titleLabel,
  validActiveClinic,
} from '../lib/permissions';
import { AppText, palette, radius, spacing, TOUCH_TARGET } from '../ui';

import { useClinicContextStore } from '../store/clinicContextStore';

export { useClinicContextStore };

export const STAFF_ROLES = ['doctor', 'staff'] as const;

/** The signed-in staff member's clinics and what they may do in the current one. */
export function useStaffClinics() {
  const { user } = useAuth();
  const enabled = Boolean(user && (STAFF_ROLES as readonly string[]).includes(user.role));
  const query = useQuery({
    queryKey: ['clinics', 'mine-all'],
    queryFn: async () => (await getClinics(true)).data.clinics,
    enabled,
  });
  const { clinicId, setClinicId } = useClinicContextStore();
  const all = query.data ?? [];
  const active = activeClinics(all);
  const pending = all.filter((clinic) => clinic.my_status === 'PENDING_APPROVAL');
  const effectiveId = validActiveClinic(all, clinicId);

  useEffect(() => {
    if (query.data && effectiveId !== clinicId) setClinicId(effectiveId);
  }, [query.data, effectiveId, clinicId, setClinicId]);

  const permissions = permissionsInContext(all, effectiveId);
  const current = active.find((clinic) => clinic.id === effectiveId) ?? null;
  return {
    ...query,
    all,
    active,
    pending,
    current,
    clinicId: effectiveId,
    setClinicId,
    can: (permission: Permission) => permissions.has(permission),
    canIn: (clinic: Clinic | null | undefined, permission: Permission) =>
      Boolean(clinic?.my_permissions?.includes(permission)),
  };
}

/**
 * Chips to switch between clinics ("All clinics" plus each active clinic).
 * Switching refetches everything, so lists reflect only that clinic.
 */
export function ClinicSwitcher({ allowAll = true }: { allowAll?: boolean }) {
  const queryClient = useQueryClient();
  const { active, clinicId, setClinicId } = useStaffClinics();
  if (active.length < 2) return null;
  const choose = (id: number | null) => {
    if (id === clinicId) return;
    setClinicId(id);
    // Clinic-scoped data must be fetched again under the new context.
    queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'clinics' });
  };
  const options: Array<{ id: number | null; label: string; sub?: string }> = [
    ...(allowAll ? [{ id: null, label: 'All my clinics' }] : []),
    ...active.map((clinic) => ({ id: clinic.id, label: clinic.name, sub: titleLabel(clinic.my_title) })),
  ];
  return (
    <View style={styles.wrap}>
      <AppText variant="label" tone="muted">
        Working in
      </AppText>
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Choose the clinic you are working in">
        {options.map((option) => {
          const selected = option.id === clinicId;
          return (
            <Pressable
              key={option.id ?? 'all'}
              onPress={() => choose(option.id)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={option.sub ? `${option.label}, ${option.sub}` : option.label}
              style={[styles.chip, selected && styles.chipActive]}
            >
              <AppText variant="label" tone={selected ? 'inverse' : 'default'}>
                {option.label}
              </AppText>
              {option.sub ? (
                <AppText variant="caption" tone={selected ? 'inverse' : 'muted'}>
                  {option.sub}
                </AppText>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minHeight: TOUCH_TARGET,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    backgroundColor: palette.surface,
  },
  chipActive: { backgroundColor: palette.primary, borderColor: palette.primary },
});
