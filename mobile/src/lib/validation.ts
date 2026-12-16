/**
 * Pure validation helpers shared by forms. No React imports, so they can be
 * unit tested directly.
 */

export function passwordChecks(password: string) {
  return [
    { label: 'At least 12 characters', ok: password.length >= 12 },
    { label: 'No more than 128 characters', ok: password.length <= 128 },
    { label: 'Includes a letter', ok: /[A-Za-z]/.test(password) },
    { label: 'Includes a number or symbol', ok: /[^A-Za-z]/.test(password) },
  ];
}

/**
 * Parses a date typed as YYYY-MM-DD, DD/MM/YYYY or DD-MM-YYYY.
 * Returns an ISO date string (YYYY-MM-DD) or null if the date is not real
 * (e.g. 31/02/2024). Never uses `new Date(string)`, which is
 * locale-dependent and shifts by timezone.
 */
export function parseDateInput(raw: string): string | null {
  const value = raw.trim();
  let year: number;
  let month: number;
  let day: number;

  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(value);
  if (match) {
    year = Number(match[1]);
    month = Number(match[2]);
    day = Number(match[3]);
  } else {
    match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(value);
    if (!match) return null;
    day = Number(match[1]);
    month = Number(match[2]);
    year = Number(match[3]);
  }

  if (month < 1 || month > 12 || day < 1 || year < 1900) return null;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > daysInMonth) return null;

  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Completed months between an ISO birth date and `today` (local date). */
export function ageInMonths(isoDob: string, today: Date = new Date()): number {
  const [y, m, d] = isoDob.split('-').map(Number);
  let months = (today.getFullYear() - y) * 12 + (today.getMonth() + 1 - m);
  if (today.getDate() < d) months -= 1;
  return months;
}

export function ageInYears(isoDob: string, today: Date = new Date()): number {
  return Math.floor(ageInMonths(isoDob, today) / 12);
}

/** "4 months", "1 year 3 months", "5 years". */
export function formatAge(months: number): string {
  if (months < 0) return 'Not born yet';
  if (months < 24) {
    return `${months} month${months === 1 ? '' : 's'}`;
  }
  const years = Math.floor(months / 12);
  const rest = months % 12;
  const y = `${years} year${years === 1 ? '' : 's'}`;
  return rest ? `${y} ${rest} month${rest === 1 ? '' : 's'}` : y;
}

export type DobCheck =
  | { ok: true; iso: string; months: number }
  | { ok: false; message: string };

/** Validates a child's date of birth for the 1–72 month pathway. */
export function checkChildDob(raw: string, today: Date = new Date()): DobCheck {
  const iso = parseDateInput(raw);
  if (!iso) {
    return {
      ok: false,
      message: 'Enter a real date, for example 2024-03-15 or 15/03/2024.',
    };
  }
  const months = ageInMonths(iso, today);
  if (months < 0) return { ok: false, message: 'Date of birth cannot be in the future.' };
  if (months < 1) {
    return { ok: false, message: 'Screening starts once a child is 1 month old.' };
  }
  if (months > 72) {
    return {
      ok: false,
      message: 'The child development pathway is for children up to 6 years (72 months).',
    };
  }
  return { ok: true, iso, months };
}

/** Validates an adult's date of birth for the 50–75 year pathway. */
export function checkAdultDob(raw: string, today: Date = new Date()): DobCheck {
  const iso = parseDateInput(raw);
  if (!iso) {
    return {
      ok: false,
      message: 'Enter a real date, for example 1965-08-21 or 21/08/1965.',
    };
  }
  const months = ageInMonths(iso, today);
  if (months < 0) return { ok: false, message: 'Date of birth cannot be in the future.' };
  const years = Math.floor(months / 12);
  if (years < 50 || years > 75) {
    return {
      ok: false,
      message: 'The adult brain health pathway is for people aged 50 to 75.',
    };
  }
  return { ok: true, iso, months };
}
