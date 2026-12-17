/**
 * The child observation form, driven through its real UI with the API mocked.
 * Covers two regressions: "Review responses" with unanswered questions must
 * say what is missing, and a failed submission must leave a way to retry.
 * Runs under the iOS, Android and web presets. Synthetic data only.
 */
import React from 'react';
import renderer, { act, ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';

import ChildScreening from '../../app/screening/child';
import { childScreen, getProfile } from '../../src/api';

jest.mock('expo-router', () => {
  const { useEffect } = require('react');
  return {
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
    useFocusEffect: (effect: () => void) => useEffect(effect, [effect]),
  };
});
jest.mock('../../src/api', () => ({ getProfile: jest.fn(), childScreen: jest.fn() }));
jest.mock('../../src/auth/AuthContext', () => ({ useAuth: () => ({ user: { id: 1, role: 'parent' } }) }));
jest.mock('../../src/features/children', () => ({ useChildren: () => ({ selected: { id: 7 } }) }));
jest.mock('../../src/lib/drafts', () => ({
  draftKey: () => 'draft',
  useDraft: () => ({ ready: true, restored: null, lastSaved: null, discard: jest.fn(async () => undefined) }),
}));

// The first render compiles the whole screen, which is slow on a cold cache.
jest.setTimeout(30000);

const mockedGetProfile = getProfile as jest.Mock;
const mockedChildScreen = childScreen as jest.Mock;

function twoYearsAgo(): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 2);
  d.setDate(1);
  return d.toISOString().slice(0, 10);
}

async function renderScreen(): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined;
  await act(async () => {
    tree = renderer.create(<ChildScreening />);
  });
  return tree!;
}

/** Matching pressables, outermost first (a pressable and its host view can both match). */
function byRole(tree: ReactTestRenderer, role: string, label: string): ReactTestInstance[] {
  return tree.root.findAll(
    (node) =>
      typeof node.props.onPress === 'function' &&
      node.props.accessibilityRole === role &&
      node.props.accessibilityLabel === label
  );
}

async function press(tree: ReactTestRenderer, label: string) {
  const [node] = byRole(tree, 'button', label);
  if (!node) throw new Error(`No button labelled "${label}"`);
  await act(async () => {
    node.props.onPress();
  });
}

function text(tree: ReactTestRenderer): string {
  const out: string[] = [];
  const walk = (node: ReactTestInstance | string) => {
    if (typeof node === 'string') out.push(node);
    else node.children.forEach(walk);
  };
  walk(tree.root);
  return out.join(' ');
}

async function answerEverything(tree: ReactTestRenderer) {
  for (const section of ['1', '2', '3', '4']) {
    await press(tree, section);
    for (const radio of byRole(tree, 'radio', 'Yes')) {
      // Pressing an inner match again is harmless: it selects the same answer.
      await act(async () => {
        radio.props.onPress();
      });
    }
  }
}

beforeEach(() => {
  jest.clearAllMocks();
  mockedGetProfile.mockResolvedValue({
    data: { id: 7, name: 'Test Child', date_of_birth: twoYearsAgo(), profile_type: 'child' },
  });
});

test('reviewing with unanswered questions explains what is missing', async () => {
  const tree = await renderScreen();
  await press(tree, '4');
  await press(tree, 'Review responses');

  expect(text(tree)).toContain('Sections with unanswered questions: 1, 2, 3, 4');
  expect(byRole(tree, 'button', 'Submit responses')).toHaveLength(0);
});

test('a failed submission can be retried, and success is only shown after saving', async () => {
  mockedChildScreen
    .mockRejectedValueOnce({ response: { status: 503, data: { detail: 'Service unavailable' } } })
    .mockResolvedValueOnce({ data: { ok: true } });

  const tree = await renderScreen();
  await answerEverything(tree);
  await press(tree, 'Review responses');
  await press(tree, 'Submit responses');

  expect(text(tree)).toContain('Unable to save responses');
  expect(text(tree)).not.toContain('Responses saved');

  await press(tree, 'Try submitting again');

  expect(mockedChildScreen).toHaveBeenCalledTimes(2);
  // The retry reuses the same submission id so the server can de-duplicate.
  const [first, second] = mockedChildScreen.mock.calls.map(([payload]) => payload.submission_id);
  expect(second).toBe(first);
  expect(Object.keys(mockedChildScreen.mock.calls[1][0].answers)).toHaveLength(12);
  expect(text(tree)).toContain('Responses saved');
  expect(byRole(tree, 'button', 'View screening history').length).toBeGreaterThan(0);
});
