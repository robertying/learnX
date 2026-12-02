// scripts/e2e/updater-apks.sh builds the APKs the updater flows update to. It
// runs in a copy of itself, with a Gradle stand-in that writes the version it
// was asked for to the APK Gradle writes, and checks that the E2E build's APK
// at that path comes back afterwards.
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const outputs = 'android/app/build/outputs/apk/github/release';
const apk = `${outputs}/app-github-arm64-v8a-release.apk`;

let dir: string;

const executable = (path: string, body: string) => {
  writeFileSync(join(dir, path), `#!/bin/bash\n${body}\n`);
  chmodSync(join(dir, path), 0o755);
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'updater-apks-'));
  mkdirSync(join(dir, 'scripts/e2e'), { recursive: true });
  copyFileSync(
    join(__dirname, '../e2e/updater-apks.sh'),
    join(dir, 'scripts/e2e/updater-apks.sh'),
  );
  executable('scripts/e2e/ota-e2e-cert.sh', '');
  mkdirSync(join(dir, outputs), { recursive: true });
  // Writes the -Pe2eVersion it's given, and fails for 99.0.1 when FAIL is set.
  executable(
    'android/gradlew',
    `version=$(printf '%s\\n' "$@" | sed -n 's/^-Pe2eVersion=//p')
if [ -n "\${FAIL:-}" ] && [ "$version" = 99.0.1 ]; then exit 1; fi
echo "$version" > ${apk.replace('android/', '')}`,
  );
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const run = (env: Record<string, string> = {}) =>
  execFileSync(
    'bash',
    [
      join(dir, 'scripts/e2e/updater-apks.sh'),
      'build/apks',
      '99.0.0',
      '99.0.1',
    ],
    { env: { ...process.env, ...env }, encoding: 'utf8', stdio: 'pipe' },
  );

const read = (path: string) => readFileSync(join(dir, path), 'utf8').trim();

test('builds each version and puts the E2E build back', () => {
  writeFileSync(join(dir, apk), 'e2e\n');
  run();
  expect(read('build/apks/learnX-99.0.0.apk')).toBe('99.0.0');
  expect(read('build/apks/learnX-99.0.1.apk')).toBe('99.0.1');
  expect(read(apk)).toBe('e2e');
  expect(existsSync(join(dir, 'build/apks/e2e-build.apk'))).toBe(false);
});

test('puts the E2E build back when a build fails', () => {
  writeFileSync(join(dir, apk), 'e2e\n');
  expect(() => run({ FAIL: '1' })).toThrow('Command failed');
  expect(read(apk)).toBe('e2e');
});

test('builds with no E2E build to keep', () => {
  run();
  expect(read('build/apks/learnX-99.0.1.apk')).toBe('99.0.1');
  // The last build stays where Gradle wrote it.
  expect(read(apk)).toBe('99.0.1');
});
