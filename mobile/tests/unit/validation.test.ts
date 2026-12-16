import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ageInMonths,
  checkAdultDob,
  checkChildDob,
  formatAge,
  parseDateInput,
  passwordChecks,
} from '../../src/lib/validation';

const TODAY = new Date(2026, 11, 16); // 16 Dec 2026, local time

test('parseDateInput accepts ISO and day-first formats', () => {
  assert.equal(parseDateInput('2024-03-15'), '2024-03-15');
  assert.equal(parseDateInput('15/03/2024'), '2024-03-15');
  assert.equal(parseDateInput('5-3-2024'), '2024-03-05');
  assert.equal(parseDateInput(' 2024/3/5 '), '2024-03-05');
});

test('parseDateInput rejects impossible or ambiguous input', () => {
  assert.equal(parseDateInput('2024-02-30'), null);
  assert.equal(parseDateInput('31/04/2024'), null);
  assert.equal(parseDateInput('2023-02-29'), null); // not a leap year
  assert.equal(parseDateInput('March 3rd'), null);
  assert.equal(parseDateInput(''), null);
  assert.equal(parseDateInput('1850-01-01'), null);
});

test('leap day is valid in a leap year', () => {
  assert.equal(parseDateInput('29/02/2024'), '2024-02-29');
});

test('ageInMonths counts completed months only', () => {
  assert.equal(ageInMonths('2026-11-16', TODAY), 1);
  assert.equal(ageInMonths('2026-11-17', TODAY), 0);
  assert.equal(ageInMonths('2024-12-16', TODAY), 24);
});

test('child pathway is 1 to 72 months', () => {
  assert.equal(checkChildDob('2026-12-01', TODAY).ok, false); // under 1 month
  assert.equal(checkChildDob('2027-01-01', TODAY).ok, false); // future
  assert.equal(checkChildDob('2020-01-01', TODAY).ok, false); // over 72 months
  const ok = checkChildDob('16/06/2025', TODAY);
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.iso, '2025-06-16');
    assert.equal(ok.months, 18);
  }
});

test('adult pathway is 50 to 75 years', () => {
  assert.equal(checkAdultDob('1980-01-01', TODAY).ok, false);
  assert.equal(checkAdultDob('1940-01-01', TODAY).ok, false);
  assert.equal(checkAdultDob('1965-08-21', TODAY).ok, true);
  assert.equal(checkAdultDob('1951-12-16', TODAY).ok, true); // exactly 75
});

test('formatAge reads naturally', () => {
  assert.equal(formatAge(1), '1 month');
  assert.equal(formatAge(18), '18 months');
  assert.equal(formatAge(24), '2 years');
  assert.equal(formatAge(27), '2 years 3 months');
  assert.equal(formatAge(37), '3 years 1 month');
});

test('password checklist matches the backend policy', () => {
  const allOk = (p: string) => passwordChecks(p).every((c) => c.ok);
  assert.equal(allOk('short1!'), false);
  assert.equal(allOk('onlylettershere'), false);
  assert.equal(allOk('123456789012'), false);
  assert.equal(allOk('Synthetic-Password-123'), true);
  assert.equal(allOk('a'.repeat(128) + '1'), false);
});
