// scripts/checks/check-ota-runtime.mjs's verdicts, run in Node (ESM). The fingerprints
// themselves come from expo-updates.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = join(__dirname, '../checks/check-ota-runtime.mjs');

interface State {
  runtimeVersion: string;
  ios: string;
  android: string;
  sources?: Record<string, Record<string, string>>;
}

/**
 * `released`: whether every version has shipped, or the versions that have.
 * `appVersion`: package.json's, the current runtime version unless given.
 * `shipped`: the record at each shipped version's tag.
 */
const checkRecord = (
  recorded: State,
  current: State,
  released: boolean | string[] = true,
  appVersion = current.runtimeVersion,
  shipped: Record<string, State> = {},
): string | null =>
  JSON.parse(
    execFileSync(
      'node',
      [
        '--input-type=module',
        '-e',
        `const { checkRecord } = await import(${JSON.stringify(script)});
const released = ${JSON.stringify(released)};
const shipped = ${JSON.stringify(shipped)};
process.stdout.write(JSON.stringify(checkRecord(${JSON.stringify(recorded)}, ${JSON.stringify(current)}, v => Array.isArray(released) ? released.includes(v) : released, ${JSON.stringify(appVersion)}, v => shipped[v] ?? null)));`,
      ],
      { encoding: 'utf8' },
    ),
  );

const recorded = { runtimeVersion: '19.0.0', ios: 'a', android: 'b' };

test('passes when nothing native changed', () => {
  expect(checkRecord(recorded, recorded)).toBeNull();
});

test('compares with the record at the release tag once the version shipped', () => {
  // A change that rewrote this tree's record still differs from what the
  // builds out there have.
  const current = { ...recorded, android: 'c' };
  expect(
    checkRecord(current, current, ['19.0.0'], '19.1.0', { '19.0.0': recorded }),
  ).toMatch(
    /^Native code changed \(android: see the fingerprint\) since 19\.0\.0 shipped .*: set runtimeVersion in app\.json to 19\.1\.0/,
  );
  expect(
    checkRecord(current, current, true, '19.0.0', { '19.0.0': recorded }),
  ).toMatch(/move the app version to the coming release's/);
});

test("passes when the native code is the release tag's", () => {
  expect(
    checkRecord(recorded, recorded, true, '19.0.1', { '19.0.0': recorded }),
  ).toBeNull();
});

test("ignores a tag's record of another runtime version", () => {
  // A tag from before the record moved with the version.
  const current = { ...recorded, ios: 'c' };
  expect(
    checkRecord(current, current, true, '19.0.0', {
      '19.0.0': { ...recorded, runtimeVersion: '18.0.0' },
    }),
  ).toBeNull();
});

test('asks for a new runtime version when native code changed', () => {
  expect(checkRecord(recorded, { ...recorded, android: 'c' })).toMatch(
    /^Native code changed \(android: see the fingerprint\) but the over-the-air runtime version is still 19\.0\.0, which has shipped: move the app version to the coming release's \(`pnpm bump minor`/,
  );
});

test("names main's app version as the new runtime version when it hasn't shipped", () => {
  expect(
    checkRecord(recorded, { ...recorded, ios: 'c' }, ['19.0.0'], '19.1.0'),
  ).toMatch(/set runtimeVersion in app\.json to 19\.1\.0, the app version/);
});

test('compares versions by number, not as text', () => {
  const current = { runtimeVersion: '19.10.0', ios: 'a', android: 'b' };
  expect(checkRecord(current, current, ['19.0.0'], '19.9.0')).toMatch(
    /app version 19\.9\.0 is behind the over-the-air runtime version 19\.10\.0/,
  );
  expect(checkRecord(current, current, ['19.0.0'], '19.10.0')).toBeNull();
});

test('moves the runtime version only together with the app version', () => {
  const current = { runtimeVersion: '19.1.0', ios: 'c', android: 'd' };
  expect(checkRecord(recorded, current, ['19.0.0'], '19.0.0')).toMatch(
    /app version 19\.0\.0 is behind the over-the-air runtime version 19\.1\.0/,
  );
  expect(
    checkRecord(
      recorded,
      { ...current, runtimeVersion: '19.0.5' },
      ['19.0.0'],
      '19.1.0',
    ),
  ).toMatch(/moved to 19\.0\.5, but the app version is 19\.1\.0/);
  expect(checkRecord(recorded, current, ['19.0.0', '19.1.0'])).toMatch(
    /moved to 19\.1\.0, which has already shipped/,
  );
  expect(checkRecord(recorded, current, ['19.0.0'])).toContain(
    JSON.stringify(current, null, 2),
  );
});

test('passes a JS-only version ahead of the runtime version', () => {
  expect(checkRecord(recorded, recorded, true, '19.0.1')).toBeNull();
});

test('only asks to record native changes before the version shipped', () => {
  const current = { ...recorded, ios: 'c' };
  const message = checkRecord(recorded, current, false);
  expect(message).toMatch(
    /^Native code changed \(ios: see the fingerprint\) before 19\.0\.0 shipped/,
  );
  expect(message).toContain(JSON.stringify(current, null, 2));
});

test('names the native sources that changed', () => {
  const sources = (pdf: string) => ({
    ios: { 'dir ios': '1', 'package node_modules/react-native-screens': pdf },
    android: {},
  });
  expect(
    checkRecord(
      { ...recorded, sources: sources('2') },
      { ...recorded, ios: 'c', sources: sources('3') },
    ),
  ).toMatch(
    /^Native code changed \(ios: package node_modules\/react-native-screens\)/,
  );
});

test('refuses a new runtime version without a native change', () => {
  expect(
    checkRecord(recorded, { ...recorded, runtimeVersion: '19.1.0' }),
  ).toMatch(/changed from 19\.0\.0 to 19\.1\.0 with no native change/);
});

test('asks to record a new runtime version that comes with native changes', () => {
  const current = { runtimeVersion: '19.1.0', ios: 'c', android: 'd' };
  expect(checkRecord(recorded, current, ['19.0.0'])).toContain(
    JSON.stringify(current, null, 2),
  );
});

describe('checkPublish', () => {
  const checkPublish = (runtimeVersion: string, released: string[]) =>
    JSON.parse(
      execFileSync(
        'node',
        [
          '--input-type=module',
          '-e',
          `const { checkPublish } = await import(${JSON.stringify(script)});
const released = ${JSON.stringify(released)};
process.stdout.write(JSON.stringify(checkPublish(${JSON.stringify(runtimeVersion)}, v => released.includes(v))));`,
        ],
        { encoding: 'utf8' },
      ),
    ) as string | null;

  it('lets an update be published for a runtime version that has shipped', () => {
    expect(checkPublish('19.3.0', ['19.2.0', '19.3.0'])).toBeNull();
  });

  it("refuses one for a runtime version that hasn't shipped", () => {
    expect(checkPublish('19.4.0', ['19.2.0', '19.3.0'])).toMatch(
      /19\.4\.0 hasn't shipped \(no v19\.4\.0 tag on origin\)/,
    );
  });
});

describe('recordAtTag', () => {
  // Real git repositories in a temporary folder: an origin with a release tag
  // and checkouts of it, full and shallow.
  const dir = mkdtempSync(join(tmpdir(), 'ota-check-'));
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' });
  const tagged = { runtimeVersion: '19.0.0', ios: 'a', android: 'b' };
  const origin = join(dir, 'origin');

  const recordAtTag = (cwd: string, version: string): unknown =>
    JSON.parse(
      execFileSync(
        'node',
        [
          '--input-type=module',
          '-e',
          `const { recordAtTag } = await import(${JSON.stringify(script)});
process.stdout.write(JSON.stringify(recordAtTag(${JSON.stringify(cwd)}, ${JSON.stringify(version)})));`,
        ],
        { encoding: 'utf8' },
      ),
    );

  beforeAll(() => {
    git(dir, 'init', '--quiet', '--initial-branch=main', origin);
    git(origin, 'config', 'user.email', 'test@example.com');
    git(origin, 'config', 'user.name', 'Test');
    writeFileSync(join(origin, 'ota-fingerprint.json'), JSON.stringify(tagged));
    git(origin, 'add', '.');
    git(origin, 'commit', '--quiet', '-m', 'release');
    git(origin, 'tag', 'v19.0.0');
    writeFileSync(
      join(origin, 'ota-fingerprint.json'),
      JSON.stringify({ ...tagged, android: 'c' }),
    );
    git(origin, 'commit', '--quiet', '-am', 'native change');
    git(origin, 'commit', '--quiet', '--allow-empty', '-m', 'later');
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  test('reads the record at the tag of a full checkout', () => {
    const clone = join(dir, 'full');
    git(dir, 'clone', '--quiet', origin, clone);
    expect(recordAtTag(clone, '19.0.0')).toEqual(tagged);
    expect(recordAtTag(clone, '19.1.0')).toBeNull();
  });

  test("fetches the tag's commit into a shallow checkout without tags", () => {
    const clone = join(dir, 'shallow');
    git(
      dir,
      'clone',
      '--quiet',
      '--depth=1',
      '--no-tags',
      `file://${origin}`,
      clone,
    );
    expect(recordAtTag(clone, '19.0.0')).toEqual(tagged);
    expect(recordAtTag(clone, '19.1.0')).toBeNull();
    // Still shallow: only that commit came in.
    expect(git(clone, 'rev-parse', '--is-shallow-repository').trim()).toBe(
      'true',
    );
  });
});
