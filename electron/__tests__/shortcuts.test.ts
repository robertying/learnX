import { forwardedKey, isAppShortcut } from '../shortcuts.ts';

const input = (fields: Partial<Parameters<typeof isAppShortcut>[0]>) => ({
  type: 'keyDown',
  key: '',
  control: false,
  meta: false,
  alt: false,
  shift: false,
  ...fields,
});

it.each([
  [{ key: 'F5' }, true],
  [{ key: 'r', control: true }, true],
  [{ key: 'f', control: true }, true],
  [{ key: ',', control: true }, true],
  [{ key: 'ArrowUp', alt: true }, true],
  [{ key: 'ArrowDown', alt: true }, true],
  [{ key: 'ArrowLeft', alt: true }, true],
  [{ key: 'Escape' }, false],
  [{ key: 'c', control: true }, false],
  [{ key: 'f' }, false],
  [{ key: 'F5', type: 'keyUp' }, false],
] as const)('takes %j from a web view: %s', (fields, taken) => {
  expect(isAppShortcut(input(fields))).toBe(taken);
});

it('hands the key over as the page reads keyboard events', () => {
  expect(forwardedKey(input({ key: 'F', control: true, shift: true }))).toEqual(
    {
      key: 'F',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: true,
    },
  );
});
