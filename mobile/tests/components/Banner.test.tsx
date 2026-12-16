/**
 * Banner renders every string inside a Text component, on iOS, Android and
 * web (run under the jest-expo ios, android and web presets). Raw strings
 * outside Text crash React Native on a device and lose the app font on web.
 *
 * These run in Jest with each platform's module resolution; they are not a
 * substitute for checking on real devices.
 */
import React from 'react';
import { Text, View } from 'react-native';
import renderer, { act, ReactTestInstance, ReactTestRenderer } from 'react-test-renderer';

import { Banner } from '../../src/ui/Feedback';
import { AppText } from '../../src/ui/AppText';

function render(element: React.ReactElement): ReactTestRenderer {
  let tree: ReactTestRenderer | undefined;
  act(() => {
    tree = renderer.create(element);
  });
  return tree!;
}

/** Every string in the tree, with whether a Text component encloses it. */
function strings(tree: ReactTestRenderer): Array<{ text: string; inText: boolean }> {
  const found: Array<{ text: string; inText: boolean }> = [];
  const visit = (node: ReactTestInstance) => {
    for (const child of node.children) {
      if (typeof child === 'string') {
        let inText = false;
        for (let p: ReactTestInstance | null = node; p; p = p.parent) {
          if (p.type === Text) {
            inText = true;
            break;
          }
        }
        found.push({ text: child, inText });
      } else {
        visit(child);
      }
    }
  };
  visit(tree.root);
  return found;
}

function expectAllInText(tree: ReactTestRenderer, expected: string[]) {
  const all = strings(tree);
  const joined = all.map((s) => s.text).join('');
  for (const text of expected) expect(joined).toContain(text);
  expect(all.filter((s) => !s.inText)).toEqual([]);
}

const name = 'Synthetic Clinic';
const count = 3;

describe('Banner', () => {
  test('plain string', () => {
    expectAllInText(render(<Banner>Saved.</Banner>), ['Saved.']);
  });

  test('interpolated text (several string children)', () => {
    expectAllInText(render(<Banner tone="warning">Waiting for approval at {name}.</Banner>), [
      'Waiting for approval at ',
      name,
    ]);
  });

  test('numbers and template literals', () => {
    expectAllInText(render(<Banner>{count} codes · {`${name} must approve you`}</Banner>), [
      '3',
      'must approve you',
    ]);
  });

  test('title with element children', () => {
    expectAllInText(
      render(
        <Banner tone="success" title="Code created">
          <AppText>Give this code to {name} in person.</AppText>
        </Banner>
      ),
      ['Code created', 'Give this code to ']
    );
  });

  test('the check detects a raw string outside Text', () => {
    // Control: proves the helper above would catch the original bug.
    // react-native-web logs an error for this on purpose; keep it out of the output.
    const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const tree = render(
        <View>
          {'raw'}
        </View>
      );
      expect(strings(tree)).toEqual([{ text: 'raw', inText: false }]);
    } finally {
      quiet.mockRestore();
    }
  });
});
