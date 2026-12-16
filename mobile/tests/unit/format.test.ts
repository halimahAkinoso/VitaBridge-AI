import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  auditActionLabel,
  consentBasisLabel,
  formatClinicCode,
  linkSourceLabel,
} from '../../src/lib/format';

test('formatClinicCode normalises case, spacing and length', () => {
  assert.equal(formatClinicCode('abcde fghjk'), 'ABCDE-FGHJK');
  assert.equal(formatClinicCode('ABCDE-FGHJK-EXTRA'), 'ABCDE-FGHJK');
  assert.equal(formatClinicCode('ab3'), 'AB3');
  assert.equal(formatClinicCode('abcdef'), 'ABCDE-F');
});

test('link source and consent labels cover every backend value', () => {
  for (const source of [
    'CLINIC_REGISTRATION',
    'CLINICIAN_REGISTRATION',
    'INVITATION',
    'REFERRAL',
    'LEGACY_BACKFILL',
  ]) {
    assert.notEqual(linkSourceLabel(source), 'Linked to the clinic', source);
  }
  for (const basis of ['STAFF_ATTESTED', 'PATIENT_ACCEPTED', 'GUARDIAN_ACCEPTED', 'LEGACY_BACKFILL']) {
    assert.notEqual(consentBasisLabel(basis), 'Consent basis not recorded', basis);
  }
});

test('clinic audit actions have readable labels', () => {
  assert.equal(auditActionLabel('clinic_referral.accepted'), 'Accepted a referral from another clinic');
  assert.equal(auditActionLabel('something.new'), 'something new');
});
