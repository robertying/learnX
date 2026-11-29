// Every Android JVM test project runs Robolectric on the SDK its
// robolectric.properties names. Without the file, Robolectric picks one from
// the project's manifest, and CI's Robolectric cache (its key lists the SDKs
// these files and @Config name, .github/workflows/android.yml) leaves that
// SDK's jar out, so each run downloads it from Maven Central again.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '../..');

const testProjects = [
  ...readdirSync(join(root, 'modules'))
    .map(module => `modules/${module}/android/src/test`)
    .filter(dir => existsSync(join(root, dir))),
  'android/app/src/test',
  'android/patch-tests/src/test',
];

test.each(testProjects)('%s names its Robolectric SDK', dir => {
  const file = join(root, dir, 'resources/robolectric.properties');
  expect(existsSync(file)).toBe(true);
  expect(readFileSync(file, 'utf8')).toMatch(/^sdk=\d+$/m);
});
