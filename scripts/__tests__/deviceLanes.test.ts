// scripts/e2e/lib/device-lanes.mjs splits scripts/e2e/e2e-devices.sh's
// profiles into one lane per device for E2E_PARALLEL=1.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const script = join(__dirname, '../e2e/lib/device-lanes.mjs');

const lanes = (...profiles: string[]) =>
  execFileSync('node', [script, ...profiles], { encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
    .map(line => line.split('\t'));

test('puts the profiles sharing a device in its lane, longest lanes first', () => {
  expect(
    lanes(
      'iphone',
      'ipad',
      'ipad-landscape',
      'ipad-windowed',
      'duo-folded',
      'duo-half-open',
      'duo-open',
      'iphone-min',
      'fold-folded',
      'fold-unfolded',
      'android-min',
    ),
  ).toEqual([
    ['duo', '1', 'E2E_DUO', 'duo-folded duo-half-open duo-open'],
    ['android', '2', 'E2E_AVD', 'fold-folded fold-unfolded android-min'],
    ['ipad', '1', 'E2E_IPAD', 'ipad ipad-landscape'],
    ['iphone', '1', 'E2E_IPHONE', 'iphone'],
    ['ipad-windowed', '1', 'E2E_IPAD_WINDOWED', 'ipad-windowed'],
    ['iphone-min', '1', 'E2E_IPHONE_MIN', 'iphone-min'],
  ]);
});

test('keeps the order the profiles were given within a lane', () => {
  expect(lanes('duo-open', 'ipad-landscape', 'duo-folded', 'ipad')).toEqual([
    ['duo', '1', 'E2E_DUO', 'duo-open duo-folded'],
    ['ipad', '1', 'E2E_IPAD', 'ipad-landscape ipad'],
  ]);
});

test('runs every Android profile in one emulator lane, named by its first', () => {
  expect(lanes('android-min', 'iphone-min', 'fold-unfolded')).toEqual([
    ['android', '2', 'E2E_AVD_MIN', 'android-min fold-unfolded'],
    ['iphone-min', '1', 'E2E_IPHONE_MIN', 'iphone-min'],
  ]);
});

test('gives an unknown profile a lane of its own', () => {
  expect(lanes('iphone', 'watch')).toEqual([
    ['iphone', '1', 'E2E_IPHONE', 'iphone'],
    ['watch', '1', '-', 'watch'],
  ]);
});

test('prints nothing for no profiles', () => {
  expect(lanes()).toEqual([]);
});
