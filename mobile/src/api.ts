
import axios from 'axios';
import { API_URL } from './theme';
import { getToken } from './auth/tokenStorage';

let authToken: string | null = null;

// --------------------------------------
// AUTHENTICATION TOKEN MANAGEMENT
// --------------------------------------

export const setAuthToken = (token: string | null) => {
  authToken = token;
};

export const getAuthToken = () => authToken;

// The clinic a staff member is acting in ("switching clinics"). Sent as
// X-Clinic-Id so the server applies only that clinic's membership. Null:
// all of the user's clinics apply.
let activeClinicId: number | null = null;

export const setActiveClinicId = (clinicId: number | null) => {
  activeClinicId = clinicId;
};

export const getActiveClinicId = () => activeClinicId;

export const clearAuthToken = () => {
  authToken = null;
};

// --------------------------------------
// AXIOS CLIENT
// --------------------------------------

export const api = axios.create({
  baseURL: `${API_URL}/api`,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// --------------------------------------
// AUTHENTICATION INTERCEPTOR
// --------------------------------------

api.interceptors.request.use(async (config) => {
  try {
    const savedToken = await getToken();
    const token = savedToken || authToken;

    const isPublicEndpoint =
      config.url?.includes('/auth/login') ||
      config.url?.includes('/auth/register');

    if (token && !isPublicEndpoint) {
      config.headers.Authorization = `Bearer ${token}`;
      authToken = token;
    }
    if (activeClinicId !== null && !isPublicEndpoint) {
      config.headers['X-Clinic-Id'] = String(activeClinicId);
    }
  } catch (error) {
    console.error('Unable to retrieve authentication token:', error);

    if (authToken) {
      config.headers.Authorization = `Bearer ${authToken}`;
    }
  }

  return config;
});

// --------------------------------------
// EXPIRED SESSION HANDLING
// --------------------------------------
// Tokens last one hour. When an authenticated request comes back 401 the
// AuthProvider clears the session and returns the user to sign-in, instead
// of every screen showing its own generic error.

let unauthorizedHandler: (() => void) | null = null;

export const setUnauthorizedHandler = (handler: (() => void) | null) => {
  unauthorizedHandler = handler;
};

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const url: string = error?.config?.url ?? '';
    const isAuthEndpoint =
      url.includes('/auth/login') || url.includes('/auth/register');
    if (error?.response?.status === 401 && !isAuthEndpoint) {
      unauthorizedHandler?.();
    }
    return Promise.reject(error);
  }
);

// --------------------------------------
// AUTHENTICATION
// --------------------------------------

export const login = (email: string, password: string) =>
  api.post('/auth/login', { email, password });

export const register = (payload: Record<string, unknown>) =>
  api.post('/auth/register', payload);

/** A new staff member creates their account with a clinic's invitation code. */
export const registerStaff = (payload: {
  name: string;
  email: string;
  password: string;
  invitation_code: string;
}) => api.post('/auth/register-staff', payload);

// --------------------------------------
// ADMINISTRATOR
// --------------------------------------

export interface CreateDoctorPayload {
  name: string;
  email: string;
  password: string;
}

export const createDoctorAccount = (
  payload: CreateDoctorPayload
) => api.post('/auth/admin/create-doctor', payload);

// --------------------------------------
// GENERAL SCREENING
// --------------------------------------

export const adultScreen = (payload: Record<string, unknown>) =>
  api.post('/screening/adult', payload);

export const childScreen = (payload: Record<string, unknown>) =>
  api.post('/screening/child', payload);

export const getScreeningHistory = (childId?: number | null) =>
  api.get('/screening/history', { params: childId ? { child_id: childId } : {} });

export const getScreeningInstruments = () =>
  api.get('/screening/instruments');

// --------------------------------------
// CHILD SCREENING AND CLINICIAN REVIEW
// --------------------------------------

export const getChildClinicianQueue = () =>
  api.get('/screening/clinician/child-queue');

export const getAdultClinicianQueue = () =>
  api.get('/screening/clinician/adult-queue');

export const submitAdultClinicalReview = (
  personId: number,
  payload: {
    decision: 'WATCH' | 'ACT' | 'REFER' | 'MONITOR' | 'FOLLOW_UP';
    risk: 'NOT_ASSESSED' | 'LOW' | 'MODERATE' | 'ELEVATED';
    note: string;
    next_action: string;
    referral_specialty?: string;
  }
) =>
  api.post(`/screening/clinician/adult-review/${personId}`, payload);

export const reviewChildScreening = (
  screeningId: number,
  payload: {
    decision: 'MONITOR' | 'FOLLOW_UP' | 'REFER';
    clinician_note: string;
    next_action: string;
    risk:
      | 'NOT_ASSESSED'
      | 'FOLLOW_UP_RECOMMENDED'
      | 'URGENT_REVIEW';
    referral_specialty?: string;
  }
) =>
  api.post(
    `/screening/clinician/child-review/${screeningId}`,
    payload
  );

// --------------------------------------
// REFERRAL TRACKING
// --------------------------------------

export const getReferralTracking = () =>
  api.get('/screening/referrals');

export const updateReferralStatus = (
  referralId: number,
  status:
    | 'OPEN'
    | 'SCHEDULED'
    | 'IN_PROGRESS'
    | 'COMPLETED'
    | 'CANCELLED'
) =>
  api.patch(
    `/screening/clinician/referrals/${referralId}`,
    { status }
  );

// --------------------------------------
// ADULT PROFILE
// --------------------------------------

export const getAdultProfile = () =>
  api.get('/screening/adult/profile');

export const saveAdultProfile = (payload: {
  name: string;
  dob: string;
  sex?: string;
  nationality?: string;
  language: string;
  education?: string;
  culture?: string;
}) =>
  api.put('/screening/adult/profile', payload);

// --------------------------------------
// ADULT BRAIN HEALTH BASELINE
// --------------------------------------

export interface AdultBaselinePayload {
  health_conditions: string[];
  blood_pressure_history: string;
  systolic_bp_mmhg?: number;
  diastolic_bp_mmhg?: number;
  blood_glucose_mmol_l?: number;
  cholesterol_mmol_l?: number;
  weight_kg?: number;
  sleep_quality: string;
  sleep_hours?: number;
  snoring?: string;
  physical_activity: string;
  social_engagement: string;
  everyday_function?: string;
  mood: string;
  memory_concerns: string;
  family_history?: string;
  additional_notes?: string;
}

export const saveAdultBaseline = (
  payload: AdultBaselinePayload
) =>
  api.post('/screening/adult/baseline', payload);

// --------------------------------------
// AI ASSISTANT
// --------------------------------------

export const agentChat = (message: string, personId?: number | null) =>
  api.post('/agent/chat', personId ? { message, person_id: personId } : { message });

export const getNuraContext = (personId?: number | null) =>
  api.get('/agent/nura-context', { params: personId ? { person_id: personId } : {} });

export const getPreventionOverview = () =>
  api.get('/agent/overview');

export const getAdultResults = () =>
  api.get('/agent/results');

export const getAdultActionPlan = () =>
  api.get('/agent/plan');

export const getFamilyHealthPassport = () =>
  api.get('/passport/family/me');

export const saveDailyCheckIn = (payload: {
  sleep_hours?: number;
  mood_score?: number;
}) =>
  api.post('/agent/check-in', payload);

// --------------------------------------
// DOCTOR / PRACTITIONER
// --------------------------------------

export const getDoctorDashboard = () =>
  api.get('/doctor/dashboard');

export const getDoctorScreening = (screeningId: number) =>
  api.get(`/doctor/screening/${screeningId}`);

export const submitDoctorReview = (
  screeningId: number,
  payload: {
    decision: string;
    note: string;
  }
) =>
  api.post(`/doctor/review/${screeningId}`, payload);

// --------------------------------------
// NOTIFICATIONS
// --------------------------------------

export const getNotifications = (id: number) =>
  api.get(`/notifications/${id}`);

// --------------------------------------
// USER PROFILE
// --------------------------------------

export const getCurrentUser = () =>
  api.get('/users/me');

export const saveProfile = (
  payload: Record<string, unknown>
) =>
  api.post('/users/profile', payload);


export const saveAdultHearingVision = async (payload: {
  responses: Record<string, string>;
  completed_at: string;
}) => {
  const response = await api.post(
    '/screening/adult/hearing-vision',
    payload
  );

  return response.data;
};

export const getAdultScreeningHistory = () =>
  api.get('/screening/adult/history');
// --------------------------------------
// NOTIFICATION PREFERENCES (opt-in, consent-aware)
// --------------------------------------

export interface NotificationPreferences {
  reminders_opt_in: boolean;
  review_updates_opt_in: boolean;
  updated_at?: string | null;
}

export const getNotificationPreferences = () =>
  api.get<NotificationPreferences>('/notifications/preferences');

export const saveNotificationPreferences = (
  payload: Pick<NotificationPreferences, 'reminders_opt_in' | 'review_updates_opt_in'>
) => api.put<NotificationPreferences>('/notifications/preferences', payload);

// --------------------------------------
// NURA FEEDBACK
// --------------------------------------

export const sendNuraFeedback = (payload: {
  rating: 'helpful' | 'not_helpful';
  reply_id: string;
  reason?: string;
}) => api.post('/agent/feedback', payload);

// --------------------------------------
// CLINICIAN AUDIT TRAIL (admin)
// --------------------------------------

export const getClinicalAuditLog = (limit = 50) =>
  api.get('/doctor/audit-log', { params: { limit } });

// --------------------------------------
// PROFESSIONAL REVIEW QUEUE
// --------------------------------------

export type ReviewQueueItem = {
  category: 'child' | 'adult';
  queue_id: string;
  screening_id: number | null;
  person_id: number;
  person_name: string;
  age?: number | null;
  age_months?: number | null;
  title: string;
  submitted_at: string | null;
  pending_review: boolean;
  status: string;
  decision: string | null;
};

export const getReviewQueue = (params: {
  category?: 'all' | 'child' | 'adult';
  status?: 'all' | 'pending' | 'reviewed';
  q?: string;
  sort?: 'oldest' | 'newest';
}) =>
  api.get<{ count: number; items: ReviewQueueItem[] }>('/doctor/review-queue', {
    params,
  });

export const getNotificationOutbox = () => api.get('/notifications/outbox');

// --------------------------------------
// CHILDREN (guardian accounts)
// --------------------------------------

/**
 * SELF_DECLARED: what the guardian told us. VERIFIED_BY_CLINIC: a clinic's
 * staff member recorded that they checked the guardian in person.
 * VitaBridge itself does not check identity documents.
 */
export type GuardianVerification =
  | {
      status: 'SELF_DECLARED';
      self_declared?: { guardian_name: string | null; relationship: string | null; declared_at: string | null };
    }
  | {
      status: 'VERIFIED_BY_CLINIC';
      verification_id?: number;
      clinic_id?: number;
      clinic_name: string;
      guardian_name?: string | null;
      relationship?: string | null;
      method: string;
      verified_by_name?: string | null;
      verified_at: string;
    };

export type ChildProfile = {
  id: number;
  name: string;
  date_of_birth: string | null;
  sex: string | null;
  profile_type: 'child';
  guardian_name?: string | null;
  relationship?: string | null;
  phone?: string | null;
  guardian_verification: GuardianVerification | null;
  active_clinic_count: number;
};

export const getChildren = () =>
  api.get<{ count: number; children: ChildProfile[] }>('/users/children');

export const addChild = (payload: Record<string, unknown>) =>
  api.post('/users/children', payload);

export const getProfile = (childId?: number | null) =>
  api.get('/users/profile', { params: childId ? { child_id: childId } : {} });

// --------------------------------------
// CLINICS: patient and guardian side
// --------------------------------------

export type ClinicLink = {
  link_id: number;
  clinic_id: number;
  clinic_name: string;
  clinic_location: string | null;
  status: 'ACTIVE' | 'ENDED';
  source: string;
  /** REFERRAL: the clinic sees only what was shared with a referral and later records. */
  access_scope?: AccessScope;
  since: string | null;
  ended_at: string | null;
};

export type ClinicReferralSummary = {
  id: number;
  person_id: number;
  person_name: string | null;
  profile_type: 'adult' | 'child' | null;
  age: string | null;
  from_clinic_id: number;
  from_clinic_name: string | null;
  to_clinic_id: number;
  to_clinic_name: string | null;
  /** Clinical: null for staff without record access. */
  reason?: string | null;
  specialty: string | null;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED';
  shared_screening_count?: number;
  created_at: string | null;
  decided_at: string | null;
};

export type MyClinicsOverview = {
  profiles: Array<{
    id: number;
    name: string;
    profile_type: 'adult' | 'child';
    guardian_verification: GuardianVerification | null;
    clinics: ClinicLink[];
  }>;
  requests: Array<{
    id: number;
    clinic_name: string;
    clinic_location: string | null;
    profile_type: 'adult' | 'child' | null;
    expires_at: string | null;
  }>;
  referrals: ClinicReferralSummary[];
};

export const getMyClinics = () => api.get<MyClinicsOverview>('/clinics/mine/overview');

export const redeemClinicCode = (payload: {
  code: string;
  person_id?: number;
  consent: boolean;
}) =>
  api.post<{ status: 'CLAIMED' | 'CONNECTED'; clinic_name: string; person_id: number; person_name: string }>(
    '/clinics/invitations/redeem',
    payload
  );

export const acceptClinicRequest = (
  invitationId: number,
  payload: { person_id?: number; consent: boolean }
) => api.post(`/clinics/invitations/${invitationId}/accept`, payload);

export const declineClinicRequest = (invitationId: number) =>
  api.post(`/clinics/invitations/${invitationId}/decline`);

export const endClinicLink = (linkId: number) =>
  api.post(`/clinics/links/${linkId}/end`);

/** Let a clinic that received a referral see the profile's full history. */
export const allowFullHistory = (linkId: number) =>
  api.post<{ status: string; access_scope: 'FULL' }>(`/clinics/links/${linkId}/full-access`, {
    consent: true,
  });

// --------------------------------------
// CLINICS: professional and administrator side
// --------------------------------------

export type AccessScope = 'FULL' | 'REFERRAL';

export type StaffTitle =
  | 'CLINIC_ADMIN'
  | 'DOCTOR'
  | 'NURSE'
  | 'SPECIALIST'
  | 'RECEPTIONIST'
  | 'SCREENING_ASSISTANT';

export type Permission =
  | 'patients.view_directory'
  | 'patients.register'
  | 'patients.discharge'
  | 'guardians.verify'
  | 'records.view'
  | 'reviews.decide'
  | 'referrals.create'
  | 'followup.manage'
  | 'screening.conduct'
  | 'clinic_referrals.decide'
  | 'members.manage'
  | 'audit.view';

export type MembershipStatus = 'ACTIVE' | 'PENDING_APPROVAL' | 'SUSPENDED' | 'REMOVED' | 'REJECTED';

export type Clinic = {
  id: number;
  name: string;
  location: string | null;
  is_active: boolean;
  /** Same as my_title (kept for older screens). */
  my_role?: StaffTitle;
  my_title?: StaffTitle;
  my_title_label?: string;
  my_permissions?: Permission[];
  my_status?: MembershipStatus;
  my_specialty?: string | null;
  member_count?: number;
};

export type PermissionCatalogue = {
  permissions: Array<{ key: Permission; label: string; clinical: boolean }>;
  titles: Array<{
    key: StaffTitle;
    label: string;
    clinical: boolean;
    defaults: Permission[];
    allowed: Permission[];
  }>;
  delivery_channels: string[];
  available_channels: string[];
};

export type ClinicPatient = {
  person_id: number;
  name: string;
  profile_type: 'adult' | 'child';
  age: string | null;
  linked_since: string | null;
  source: string;
  consent_basis: string;
  access_scope?: AccessScope;
  claimed: boolean;
  guardian_verification: GuardianVerification | null;
};

export type ClinicMember = {
  user_id: number;
  name: string;
  email: string;
  role: StaffTitle;
  title: StaffTitle;
  title_label: string;
  clinical: boolean;
  permissions: Permission[];
  custom_permissions: boolean;
  specialty: string | null;
  status: MembershipStatus;
  is_active: boolean;
  approved_by_name: string | null;
  approved_at: string | null;
  joined_by_invitation: boolean;
};

export type ClinicInvitationSummary = {
  id: number;
  kind: 'CLAIM_PROFILE' | 'CONNECT' | 'STAFF_JOIN';
  profile_type: 'adult' | 'child' | null;
  person_name: string | null;
  addressed: boolean;
  status: string;
  delivery_channel: string | null;
  created_at: string | null;
  expires_at: string | null;
  created_by_name: string | null;
  issued_by_name: string | null;
  issued_at: string | null;
  used_by_name: string | null;
  used_at: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  regenerated_from_id: number | null;
  title?: StaffTitle;
  title_label?: string;
  permissions?: Permission[];
  specialty?: string | null;
  invitee_email?: string | null;
};

export const getClinics = (includeInactive = false) =>
  api.get<{ clinics: Clinic[] }>('/clinics', {
    params: includeInactive ? { include_inactive: true } : {},
  });

export const getPermissionCatalogue = () => api.get<PermissionCatalogue>('/clinics/permissions');

export const getClinicDirectory = () =>
  api.get<{ clinics: Clinic[] }>('/clinics/directory');

export const createClinic = (payload: { name: string; location?: string }) =>
  api.post<Clinic>('/clinics', payload);

export const updateClinic = (
  clinicId: number,
  payload: { name?: string; location?: string; is_active?: boolean }
) => api.patch<Clinic>(`/clinics/${clinicId}`, payload);

export const getClinicMembers = (clinicId: number) =>
  api.get<{ members: ClinicMember[] }>(`/clinics/${clinicId}/members`);

export const addClinicMember = (
  clinicId: number,
  payload: {
    email: string;
    role: StaffTitle;
    permissions?: Permission[];
    specialty?: string;
    credentials_confirmed?: boolean;
  }
) => api.post(`/clinics/${clinicId}/members`, payload);

export const updateClinicMember = (
  clinicId: number,
  userId: number,
  payload: {
    role?: StaffTitle;
    permissions?: Permission[];
    specialty?: string;
    status?: 'ACTIVE' | 'SUSPENDED' | 'REMOVED';
    credentials_confirmed?: boolean;
  }
) => api.patch<ClinicMember>(`/clinics/${clinicId}/members/${userId}`, payload);

export const approveClinicMember = (clinicId: number, userId: number, credentialsConfirmed: boolean) =>
  api.post<ClinicMember>(`/clinics/${clinicId}/members/${userId}/approve`, {
    credentials_confirmed: credentialsConfirmed,
  });

export const rejectClinicMember = (clinicId: number, userId: number) =>
  api.post<ClinicMember>(`/clinics/${clinicId}/members/${userId}/reject`);

export type IssuedCode = ClinicInvitationSummary & { code: string | null; message: string };

export const createStaffInvitation = (
  clinicId: number,
  payload: {
    title: StaffTitle;
    permissions?: Permission[];
    specialty?: string;
    invitee_email?: string;
    delivery_channel?: 'IN_PERSON';
  }
) => api.post<IssuedCode>(`/clinics/${clinicId}/staff-invitations`, payload);

/** An existing staff account joins another clinic (same account). */
export const redeemStaffCode = (code: string) =>
  api.post<{ status: 'PENDING_APPROVAL'; clinic: Clinic; message: string }>(
    '/clinics/staff-invitations/redeem',
    { code }
  );

export const regenerateClinicInvitation = (clinicId: number, invitationId: number) =>
  api.post<IssuedCode>(`/clinics/${clinicId}/invitations/${invitationId}/regenerate`, {});

export type GuardianVerificationRecord = {
  id: number;
  status: 'VERIFIED' | 'REVOKED';
  guardian_name: string | null;
  relationship: string | null;
  method: string;
  clinic_id: number;
  clinic_name: string | null;
  verified_by_name: string | null;
  verified_at: string | null;
  revoked_by_name: string | null;
  revoked_at: string | null;
  notes: string | null;
  applies_to_current_guardian: boolean;
};

export const getGuardianVerifications = (clinicId: number, personId: number) =>
  api.get<{ current: GuardianVerification; records: GuardianVerificationRecord[] }>(
    `/clinics/${clinicId}/patients/${personId}/guardian-verifications`
  );

export const revokeGuardianVerification = (
  clinicId: number,
  personId: number,
  verificationId: number,
  reason?: string
) =>
  api.post(
    `/clinics/${clinicId}/patients/${personId}/guardian-verifications/${verificationId}/revoke`,
    reason ? { reason } : {}
  );

export type ClinicAuditEntry = {
  id: number;
  actor_name: string | null;
  actor_role: string;
  action: string;
  entity_type: string;
  person_id: number | null;
  clinic_id: number | null;
  details: Record<string, unknown>;
  created_at: string | null;
};

export const getClinicAuditLog = (clinicId: number, limit = 100) =>
  api.get<{ entries: ClinicAuditEntry[] }>(`/clinics/${clinicId}/audit-log`, { params: { limit } });

export const getClinicPatients = (clinicId: number, q?: string) =>
  api.get<{ count: number; patients: ClinicPatient[] }>(`/clinics/${clinicId}/patients`, {
    params: q ? { q } : {},
  });

export const registerClinicPatient = (clinicId: number, payload: Record<string, unknown>) =>
  api.post<{
    person_id: number;
    name: string;
    profile_type: 'adult' | 'child';
    claim_code: string;
    claim_code_expires_at: string;
    message: string;
  }>(`/clinics/${clinicId}/patients`, payload);

export const reissueClaimCode = (clinicId: number, personId: number) =>
  api.post<{ claim_code: string; claim_code_expires_at: string }>(
    `/clinics/${clinicId}/patients/${personId}/claim-code`
  );

export const verifyGuardian = (
  clinicId: number,
  personId: number,
  payload: {
    method: 'IN_PERSON_ID_CHECK' | 'DOCUMENT_REVIEW';
    confirmed: boolean;
    guardian_name?: string;
    relationship?: string;
    notes?: string;
  }
) => api.post(`/clinics/${clinicId}/patients/${personId}/guardian-verification`, payload);

export const endClinicPatient = (clinicId: number, personId: number) =>
  api.post(`/clinics/${clinicId}/patients/${personId}/end`);

export const createClinicInvitation = (
  clinicId: number,
  payload: { profile_type: 'adult' | 'child'; email?: string }
) =>
  api.post<{ id: number; code: string; expires_at: string; message: string }>(
    `/clinics/${clinicId}/invitations`,
    payload
  );

export const getClinicInvitations = (clinicId: number) =>
  api.get<{ invitations: ClinicInvitationSummary[] }>(`/clinics/${clinicId}/invitations`);

export const revokeClinicInvitation = (clinicId: number, invitationId: number) =>
  api.post(`/clinics/${clinicId}/invitations/${invitationId}/revoke`);

export const createClinicReferral = (
  clinicId: number,
  payload: {
    person_id: number;
    to_clinic_id: number;
    reason: string;
    specialty?: string;
    consent_attested: boolean;
    /** Omit: the latest screening you can see. Empty: none. */
    share_screening_ids?: number[];
  }
) => api.post<ClinicReferralSummary>(`/clinics/${clinicId}/referrals`, payload);

export const getClinicReferrals = (
  direction: 'incoming' | 'outgoing',
  status: 'pending' | 'all' = 'pending'
) =>
  api.get<{ count: number; referrals: ClinicReferralSummary[] }>('/clinics/referrals/list', {
    params: { direction, status },
  });

export const decideClinicReferral = (referralId: number, accept: boolean) =>
  api.post<ClinicReferralSummary>(
    `/clinics/referrals/${referralId}/${accept ? 'accept' : 'decline'}`
  );
