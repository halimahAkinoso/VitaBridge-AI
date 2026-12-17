import { test } from 'node:test';
import assert from 'node:assert/strict';

import { guardRoute, homeFor } from '../../src/auth/routes';

test('each role lands on its own home', () => {
  assert.equal(homeFor('adult', true), '/adult/dashboard');
  assert.equal(homeFor('adult', false), '/adult/profile');
  assert.equal(homeFor('parent', false), '/child/profile');
  assert.equal(homeFor('doctor'), '/doctor/dashboard');
  assert.equal(homeFor('admin'), '/admin/dashboard');
  assert.equal(homeFor(undefined), '/welcome');
});

test('public screens are always allowed', () => {
  for (const segment of ['welcome', 'onboarding', '(auth)', undefined]) {
    assert.deepEqual(guardRoute(segment, { isLoading: true }), { action: 'allow' });
  }
});

test('protected screens wait for session restore, then require sign-in', () => {
  assert.deepEqual(guardRoute('adult', { isLoading: true }), { action: 'wait' });
  assert.deepEqual(guardRoute('adult', { isLoading: false }), {
    action: 'redirect',
    to: '/welcome',
  });
});

test('roles cannot open other roles\' areas', () => {
  assert.deepEqual(guardRoute('doctor', { isLoading: false, role: 'parent' }), {
    action: 'redirect',
    to: '/child/dashboard',
  });
  assert.deepEqual(guardRoute('admin', { isLoading: false, role: 'doctor' }), {
    action: 'redirect',
    to: '/doctor/dashboard',
  });
  assert.deepEqual(guardRoute('child', { isLoading: false, role: 'adult', profileComplete: false }), {
    action: 'redirect',
    to: '/adult/profile',
  });
});

test('permitted roles are allowed', () => {
  // Platform administrators manage clinics but do not open patient records.
  assert.deepEqual(guardRoute('doctor', { isLoading: false, role: 'admin' }), {
    action: 'redirect',
    to: '/admin/dashboard',
  });
  assert.deepEqual(guardRoute('clinics', { isLoading: false, role: 'parent' }), { action: 'allow' });
  assert.deepEqual(guardRoute('clinics', { isLoading: false, role: 'adult' }), { action: 'allow' });
  assert.deepEqual(guardRoute('clinics', { isLoading: false, role: 'doctor' }), {
    action: 'redirect',
    to: '/doctor/dashboard',
  });
  assert.deepEqual(guardRoute('ai-assistant', { isLoading: false, role: 'parent' }), { action: 'allow' });
  assert.deepEqual(guardRoute('settings', { isLoading: false, role: 'doctor' }), { action: 'allow' });
});

test('clinic staff accounts use the staff workspace and not patient areas', () => {
  assert.equal(homeFor('staff'), '/doctor/dashboard');
  assert.deepEqual(guardRoute('doctor', { isLoading: false, role: 'staff' }), { action: 'allow' });
  for (const segment of ['adult', 'child', 'clinics', 'admin', 'passport']) {
    assert.deepEqual(guardRoute(segment, { isLoading: false, role: 'staff' }), {
      action: 'redirect',
      to: '/doctor/dashboard',
    });
  }
});

test('notifications are for adult and parent accounts only', () => {
  for (const role of ['adult', 'parent'] as const) {
    assert.deepEqual(guardRoute('notifications', { isLoading: false, role }), { action: 'allow' });
  }
  assert.deepEqual(guardRoute('notifications', { isLoading: false, role: 'doctor' }), {
    action: 'redirect',
    to: '/doctor/dashboard',
  });
  assert.deepEqual(guardRoute('notifications', { isLoading: false }), { action: 'redirect', to: '/welcome' });
});
