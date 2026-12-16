import { test } from 'node:test';
import assert from 'node:assert/strict';

import { classifyError, detailText, errorMessage } from '../../src/lib/errors';

const http = (status: number, detail?: unknown) => ({
  isAxiosError: true,
  response: { status, data: { detail } },
});

test('network failures are explained in plain language', () => {
  assert.equal(classifyError({ isAxiosError: true, message: 'Network Error' }), 'offline');
  assert.match(errorMessage({ isAxiosError: true }), /internet connection/);
  assert.equal(
    classifyError({ isAxiosError: true, code: 'ECONNABORTED', message: 'timeout of 15000ms exceeded' }),
    'timeout'
  );
});

test('server detail is shown for client errors', () => {
  assert.equal(errorMessage(http(409, 'Already saved.')), 'Already saved.');
  assert.equal(
    errorMessage(
      http(422, [{ loc: ['body', 'date_of_birth'], msg: 'Invalid date' }])
    ),
    'date of birth: Invalid date'
  );
});

test('5xx bodies are never shown to users', () => {
  const msg = errorMessage(http(500, 'Traceback (most recent call last) ...'));
  assert.doesNotMatch(msg, /Traceback/);
  assert.match(msg, /try again in a few minutes/);
});

test('401 asks the user to sign in again', () => {
  assert.equal(classifyError(http(401)), 'unauthorized');
  assert.match(errorMessage(http(401)), /sign in again/i);
});

test('detailText ignores empty values', () => {
  assert.equal(detailText(''), null);
  assert.equal(detailText([]), null);
  assert.equal(detailText(undefined), null);
});
