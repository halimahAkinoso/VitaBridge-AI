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
};

export function auditActionLabel(action: string): string {
  return ACTION_LABEL[action] ?? action.replace(/[._]/g, ' ');
}
