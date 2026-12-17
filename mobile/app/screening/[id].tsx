import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';

/**
 * Old address of the practitioner review screen. The review now lives at
 * /doctor/screening/[id] (same data, clinic permissions and confirmation that
 * works on the web); this keeps saved links working.
 */
export default function LegacyScreeningReview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const screeningId = Number(id);
  if (!Number.isInteger(screeningId) || screeningId < 1) {
    return <Redirect href="/doctor/dashboard" />;
  }
  return <Redirect href={`/doctor/screening/${screeningId}`} />;
}
