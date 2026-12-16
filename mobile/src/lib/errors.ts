/**
 * Turns any thrown value from an API call into one plain-language sentence.
 * Pure function (no React, no axios import) so it can be unit tested.
 */

type MaybeAxiosError = {
  isAxiosError?: boolean;
  code?: string;
  message?: string;
  response?: {
    status?: number;
    data?: { detail?: unknown; error?: unknown; message?: unknown };
  };
};

export type ErrorKind =
  | 'offline'
  | 'timeout'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'validation'
  | 'server'
  | 'unknown';

export function classifyError(error: unknown): ErrorKind {
  const e = (error ?? {}) as MaybeAxiosError;
  const status = e.response?.status;
  if (!e.response) {
    if (e.code === 'ECONNABORTED' || /timeout/i.test(e.message ?? '')) {
      return 'timeout';
    }
    return e.isAxiosError ? 'offline' : 'unknown';
  }
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 400 || status === 422) return 'validation';
  if (status && status >= 500) return 'server';
  return 'unknown';
}

/** FastAPI returns `detail` as a string or as a list of {loc, msg}. */
export function detailText(detail: unknown): string | null {
  if (typeof detail === 'string' && detail.trim()) return detail.trim();
  if (Array.isArray(detail)) {
    const parts = detail
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object' && 'msg' in item) {
          const msg = String((item as { msg: unknown }).msg);
          const loc = (item as { loc?: unknown[] }).loc;
          const field =
            Array.isArray(loc) && loc.length
              ? String(loc[loc.length - 1]).replace(/_/g, ' ')
              : null;
          return field && field !== 'body' ? `${field}: ${msg}` : msg;
        }
        return null;
      })
      .filter(Boolean);
    if (parts.length) return parts.join(' ');
  }
  return null;
}

const FALLBACK: Record<ErrorKind, string> = {
  offline:
    'We could not reach VitaBridge. Check your internet connection and try again.',
  timeout:
    'The connection is slow and the request timed out. Your information was not lost; please try again.',
  unauthorized: 'Your session has ended. Please sign in again.',
  forbidden: 'Your account does not have permission to do this.',
  not_found: 'We could not find that record.',
  conflict: 'This has already been saved.',
  validation: 'Some details need attention. Please check the form.',
  server:
    'VitaBridge is having a problem right now. Please try again in a few minutes.',
  unknown: 'Something went wrong. Please try again.',
};

export function errorMessage(error: unknown, fallback?: string): string {
  const kind = classifyError(error);
  const data = (error as MaybeAxiosError)?.response?.data;
  // Server text is safe to show for client errors; for 5xx it may be
  // technical, so use our own wording.
  if (kind !== 'server') {
    const fromServer = detailText(data?.detail) ?? detailText(data?.error);
    if (fromServer) return fromServer;
  }
  return fallback && kind === 'unknown' ? fallback : FALLBACK[kind];
}
