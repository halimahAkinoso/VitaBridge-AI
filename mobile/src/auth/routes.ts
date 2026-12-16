/**
 * Which roles may open which top-level route segment, and where each role
 * lands after sign-in. Pure data so it can be unit tested.
 */

export type Role = 'adult' | 'parent' | 'doctor' | 'technician' | 'admin';

/** Route segments anyone can open without signing in. */
export const PUBLIC_SEGMENTS = new Set(['', 'welcome', 'onboarding', '(auth)', 'index']);

export const SEGMENT_ROLES: Record<string, Role[]> = {
  adult: ['adult'],
  child: ['parent'],
  screening: ['parent', 'adult', 'doctor'],
  'ai-assistant': ['adult', 'parent'],
  passport: ['adult', 'parent'],
  clinics: ['adult', 'parent'],
  settings: ['adult', 'parent', 'doctor', 'admin', 'technician'],
  // Patient records: healthcare professionals only. Platform administrators
  // manage clinics and staff but do not see records.
  doctor: ['doctor'],
  admin: ['admin'],
};

export function homeFor(role: Role | undefined, profileComplete = true): string {
  switch (role) {
    case 'adult':
      return profileComplete ? '/adult/dashboard' : '/adult/profile';
    case 'parent':
      return profileComplete ? '/child/dashboard' : '/child/profile';
    case 'doctor':
      return '/doctor/dashboard';
    case 'admin':
      return '/admin/dashboard';
    default:
      return '/welcome';
  }
}

export type GuardDecision =
  | { action: 'allow' }
  | { action: 'wait' }
  | { action: 'redirect'; to: string };

/**
 * Decide what to do for the first route segment given the session.
 * Unknown segments are allowed through so Expo Router can show its own
 * not-found screen.
 */
export function guardRoute(
  segment: string | undefined,
  session: { isLoading: boolean; role?: Role; profileComplete?: boolean }
): GuardDecision {
  const key = segment ?? '';
  if (PUBLIC_SEGMENTS.has(key)) return { action: 'allow' };
  const allowed = SEGMENT_ROLES[key];
  if (!allowed) return { action: 'allow' };
  if (session.isLoading) return { action: 'wait' };
  if (!session.role) return { action: 'redirect', to: '/welcome' };
  if (!allowed.includes(session.role)) {
    return { action: 'redirect', to: homeFor(session.role, session.profileComplete) };
  }
  return { action: 'allow' };
}
