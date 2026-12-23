// Every switch in the app is turned by an E2E test on some platform: a
// Maestro flow, a Playwright test of the Electron app or a UI test. None of
// them has a coverage number that would show a new switch nobody added.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { notificationToggles } from 'helpers/notificationToggles';

const root = join(__dirname, '../..');

const readTracked = (...paths: string[]) =>
  execFileSync('git', ['ls-files', ...paths], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter(path => path && !path.includes('__tests__'))
    .map(path => ({ path, text: readFileSync(join(root, path), 'utf8') }));

/** Switches no E2E test turns, by testID, and why. */
const withoutE2E: Record<string, string> = {
  'debug-allow-server-writes': 'debug builds only',
  'mock-network-login-fails': 'debug builds only',
  'notifications-appUpdates': 'only in builds that update themselves',
  // The page after the first login; the flows leave it with Not Now.
  ...Object.fromEntries(
    [
      ...Object.keys(notificationToggles),
      'schedule',
      'calendar',
      'reminders',
    ].map(key => [`setup-${key}`, 'set-up page']),
  ),
};

/** `notifications-${key}` is one switch for each notification setting. */
const expandKey = (id: string) =>
  id.includes('${key}')
    ? Object.keys(notificationToggles).map(key => id.replace('${key}', key))
    : [id];

const switches = readTracked('src/screens/*.tsx').flatMap(({ path, text }) =>
  [...text.matchAll(/<FormToggle\b[\s\S]*?\/>/g)].map(match => ({
    path,
    ids: expandKey(
      /\btestID=(?:"([^"]+)"|\{`([^`]+)`\})/
        .exec(match[0])
        ?.slice(1)
        .find(Boolean) ?? '',
    ),
  })),
);

// How each kind of test turns a switch: subflows/toggle.yaml's ID, and the
// toggle helpers of the Electron and the Mac tests.
const turned = new Set(
  [
    ...readTracked('.maestro').flatMap(({ text }) => [
      ...text.matchAll(
        /toggle\.yaml\n\s+env:\n(?:\s+\w+: .*\n)*?\s+ID: (\S+)/g,
      ),
    ]),
    ...readTracked('electron/e2e').flatMap(({ text }) => [
      ...text.matchAll(/\btoggle\(\s*[\w.]+,\s*'([^']+)'/g),
    ]),
    ...readTracked('ios/learnXUITests').flatMap(({ text }) => [
      ...text.matchAll(/\btoggle\("([^"]+)"/g),
    ]),
  ].map(match => match[1]),
);

it('finds the switches, each with a testID', () => {
  expect(switches.length).toBeGreaterThan(0);
  expect(switches.filter(({ ids }) => !ids[0])).toEqual([]);
});

it('turns every switch in an E2E test, or says why not', () => {
  const missing = switches
    .flatMap(({ ids }) => ids)
    .filter(id => !turned.has(id) && !(id in withoutE2E));
  expect(missing).toEqual([]);
});

it('lists no switch that an E2E test turns or that is gone', () => {
  const ids = new Set(switches.flatMap(row => row.ids));
  expect(
    Object.keys(withoutE2E).filter(id => turned.has(id) || !ids.has(id)),
  ).toEqual([]);
});
