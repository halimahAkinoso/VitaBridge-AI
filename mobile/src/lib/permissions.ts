/**
 * Clinic titles and permissions as the app shows them. The server decides
 * what each account may do; this only decides what to offer on screen, so a
 * button is not shown for an action the server would refuse.
 *
 * Pure (no React Native imports) so it can be unit tested.
 */

export const TITLE_LABEL: Record<string, string> = {
  CLINIC_ADMIN: 'Clinic administrator',
  DOCTOR: 'Doctor',
  NURSE: 'Nurse',
  SPECIALIST: 'Specialist',
  RECEPTIONIST: 'Receptionist / front desk',
  SCREENING_ASSISTANT: 'Screening assistant',
  // Earlier name for a doctor's membership.
  CLINICIAN: 'Doctor',
};

/** Titles a clinic can give, in the order they are offered. */
export const TITLE_ORDER = [
  'DOCTOR',
  'NURSE',
  'SPECIALIST',
  'SCREENING_ASSISTANT',
  'RECEPTIONIST',
  'CLINIC_ADMIN',
] as const;

/** Titles that never see clinical information. */
export const NON_CLINICAL_TITLES = new Set(['CLINIC_ADMIN', 'RECEPTIONIST']);

export const PERMISSION_LABEL: Record<string, string> = {
  'patients.view_directory': 'See the patient list (names and ages)',
  'patients.register': 'Register patients and create patient codes',
  'patients.discharge': 'Discharge patients from the clinic',
  'guardians.verify': "Record in-person checks of a child's guardian",
  'records.view': 'See screening results and clinical notes',
  'reviews.decide': 'Record clinical review decisions',
  'referrals.create': 'Refer patients',
  'followup.manage': 'Update referral and follow-up status',
  'screening.conduct': 'Enter screenings with patients (not yet available)',
  'clinic_referrals.decide': 'Accept or decline referrals from other clinics',
  'members.manage': 'Invite, approve and manage staff',
  'audit.view': "See the clinic's audit trail",
};

export function titleLabel(title: string | null | undefined): string {
  return (title && TITLE_LABEL[title]) || 'Member';
}

export function isClinicalTitle(title: string | null | undefined): boolean {
  return Boolean(title) && !NON_CLINICAL_TITLES.has(title as string);
}

type ClinicLike = {
  id: number;
  my_status?: string;
  my_permissions?: string[];
};

/** Memberships that are in force (pending, suspended and removed are not). */
export function activeClinics<T extends ClinicLike>(clinics: T[]): T[] {
  return clinics.filter((clinic) => !clinic.my_status || clinic.my_status === 'ACTIVE');
}

/**
 * The permissions that apply right now: those of the chosen clinic, or of
 * every active clinic when none is chosen (mirrors the server's
 * X-Clinic-Id handling).
 */
export function permissionsInContext(clinics: ClinicLike[], activeId: number | null): Set<string> {
  const active = activeClinics(clinics);
  const relevant = activeId === null ? active : active.filter((clinic) => clinic.id === activeId);
  const result = new Set<string>();
  for (const clinic of relevant) {
    for (const permission of clinic.my_permissions ?? []) result.add(permission);
  }
  return result;
}

/** A remembered clinic choice that is no longer valid falls back to "all". */
export function validActiveClinic(clinics: ClinicLike[], activeId: number | null): number | null {
  if (activeId === null) return null;
  return activeClinics(clinics).some((clinic) => clinic.id === activeId) ? activeId : null;
}

export const STAFF_CODE_STATUS_LABEL: Record<string, string> = {
  PENDING: 'Not used yet',
  REDEEMED: 'Used, waiting for approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  REVOKED: 'Cancelled',
  EXPIRED: 'Expired',
  ACCEPTED: 'Used',
  DECLINED: 'Declined',
};

/** Codes that can be replaced with a new one (used codes cannot). */
export function canRegenerate(status: string): boolean {
  return status === 'PENDING' || status === 'EXPIRED' || status === 'REVOKED';
}
