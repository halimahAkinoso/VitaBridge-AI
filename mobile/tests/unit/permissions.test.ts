import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  NON_CLINICAL_TITLES,
  activeClinics,
  canRegenerate,
  isClinicalTitle,
  permissionsInContext,
  titleLabel,
  validActiveClinic,
} from '../../src/lib/permissions';

const clinics = [
  { id: 1, my_status: 'ACTIVE', my_permissions: ['records.view', 'reviews.decide'] },
  { id: 2, my_status: 'ACTIVE', my_permissions: ['patients.view_directory', 'members.manage'] },
  { id: 3, my_status: 'PENDING_APPROVAL', my_permissions: ['records.view'] },
  { id: 4, my_status: 'SUSPENDED', my_permissions: ['audit.view'] },
];

test('only active memberships count', () => {
  assert.deepEqual(activeClinics(clinics).map((c) => c.id), [1, 2]);
});

test('permissions follow the chosen clinic, or all active clinics', () => {
  const all = permissionsInContext(clinics, null);
  assert.ok(all.has('records.view') && all.has('members.manage'));
  assert.ok(!all.has('audit.view'));
  const inTwo = permissionsInContext(clinics, 2);
  assert.ok(!inTwo.has('records.view'));
  assert.ok(inTwo.has('members.manage'));
  assert.equal(permissionsInContext(clinics, 3).size, 0); // pending: nothing
});

test('a remembered clinic that is no longer active falls back to all clinics', () => {
  assert.equal(validActiveClinic(clinics, 1), 1);
  assert.equal(validActiveClinic(clinics, 3), null);
  assert.equal(validActiveClinic(clinics, 99), null);
  assert.equal(validActiveClinic(clinics, null), null);
});

test('front desk and clinic administrators are non-clinical', () => {
  assert.ok(NON_CLINICAL_TITLES.has('RECEPTIONIST'));
  assert.equal(isClinicalTitle('CLINIC_ADMIN'), false);
  assert.equal(isClinicalTitle('NURSE'), true);
  assert.equal(isClinicalTitle(undefined), false);
  assert.equal(titleLabel('CLINICIAN'), 'Doctor');
  assert.equal(titleLabel(null), 'Member');
});

test('used codes cannot be regenerated', () => {
  for (const s of ['PENDING', 'EXPIRED', 'REVOKED']) assert.equal(canRegenerate(s), true);
  for (const s of ['ACCEPTED', 'REDEEMED', 'APPROVED', 'REJECTED']) assert.equal(canRegenerate(s), false);
});
