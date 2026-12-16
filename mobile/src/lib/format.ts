/** Display helpers. Pure functions. */

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return 'Date not recorded';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Time not recorded';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const ACTION_LABEL: Record<string, string> = {
  'record.viewed': 'Opened a screening record',
  'child_review.recorded': 'Reviewed a child observation',
  'adult_review.recorded': 'Reviewed an adult assessment',
  'referral.created': 'Recorded a referral',
  'referral.status_changed': 'Updated a referral status',
  'account.created': 'Created a professional account',
  'clinic.created': 'Created a clinic',
  'clinic.activated': 'Reactivated a clinic',
  'clinic.deactivated': 'Deactivated a clinic',
  'clinic.member_added': 'Added a clinic member',
  'clinic.member_updated': 'Changed a clinic member',
  'clinic.member_removed': 'Removed a clinic member',
  'patient.registered': 'Registered a patient at a clinic',
  'profile.claimed': 'Patient or guardian claimed a clinic-registered profile',
  'invitation.created': 'Created a clinic code',
  'invitation.revoked': 'Cancelled a clinic code',
  'clinic_link.consented': 'Patient or guardian connected a clinic',
  'clinic_link.ended': 'Ended a clinic connection',
  'clinic_referral.created': 'Referred a patient to another clinic',
  'clinic_referral.accepted': 'Accepted a referral from another clinic',
  'clinic_referral.declined': 'Declined a referral from another clinic',
  'guardian.verified': "Recorded an in-person check of a child's guardian",
  'guardian.verification_revoked': 'Withdrew a guardian check',
  'clinic.member_suspended': 'Suspended a clinic member',
  'clinic.member_joined': 'Joined a clinic with a staff code',
  'clinic.member_approved': 'Approved a clinic member',
  'clinic.member_rejected': 'Did not approve a clinic member',
  'invitation.regenerated': 'Replaced a clinic code with a new one',
  'clinic_link.scope_changed': 'Allowed a clinic to see the full history',
};

export function auditActionLabel(action: string): string {
  return ACTION_LABEL[action] ?? action.replace(/[._]/g, ' ');
}

const LINK_SOURCE_LABEL: Record<string, string> = {
  CLINIC_REGISTRATION: 'Registered by the clinic',
  CLINICIAN_REGISTRATION: 'Registered by a clinician',
  INVITATION: 'Connected by invitation',
  REFERRAL: 'Referred from another clinic',
  LEGACY_BACKFILL: 'Linked before clinic connections were introduced',
};

/** How a patient came to be linked to a clinic, in plain words. */
export function linkSourceLabel(source: string): string {
  return LINK_SOURCE_LABEL[source] ?? 'Linked to the clinic';
}

const CONSENT_BASIS_LABEL: Record<string, string> = {
  STAFF_ATTESTED: 'Consent recorded by clinic staff',
  PATIENT_ACCEPTED: 'Patient agreed in the app',
  GUARDIAN_ACCEPTED: 'Guardian agreed in the app',
  LEGACY_BACKFILL: 'Consent not recorded (existing record)',
};

export function consentBasisLabel(basis: string): string {
  return CONSENT_BASIS_LABEL[basis] ?? 'Consent basis not recorded';
}

/** Codes are shown and typed as XXXXX-XXXXX; spacing and case do not matter. */
export function formatClinicCode(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  return clean.length > 5 ? `${clean.slice(0, 5)}-${clean.slice(5)}` : clean;
}
