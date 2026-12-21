import { readFileSync } from 'node:fs';
import path from 'node:path';
import { MARKERS, findProblems } from '../checks/check-bundle-platform.mjs';

const src = (file: string) =>
  readFileSync(path.join(__dirname, '..', '..', 'src', file), 'utf8');

it('finds the Electron app’s modules in either phone’s bundle', () => {
  for (const platform of ['ios', 'android']) {
    expect(findProblems(platform, 'a buildElectronICS b')).toEqual([
      'buildElectronICS',
    ]);
  }
  expect(findProblems('ios', 'x')).toEqual([]);
});

it('finds Compose only in the iOS bundle', () => {
  const bundle = 'Object.defineProperty(e,"OutlinedTextField",{})';
  expect(findProblems('ios', bundle)).toEqual(['"OutlinedTextField"']);
  expect(findProblems('android', bundle)).toEqual([]);
});

// A marker that's no longer in its module would let it through unnoticed.
it.each([
  ['web/bridge.ts', MARKERS.electron[0]],
  ['theme/electron.ts', 'buildElectronColors'],
  ['theme/electron.ts', 'getElectronSystemColors'],
  ['services/calendar/electronExport.ts', 'buildElectronICS'],
  ['services/files/electron.ts', 'saveTextAs'],
])('%s still has %s', (file, marker) => {
  expect(src(file)).toContain(marker);
});
