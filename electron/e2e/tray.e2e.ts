// The tray (system.ts): closing the window keeps learnX running there, its
// menu brings the window back, runs the background sync now (services/
// background, as the main process's timer does every 15 minutes) and quits.
// The test chooses the menu's items as a click would (mainProcess.ts).
import fs from 'node:fs';
import path from 'node:path';
import { toFileName } from '../fileStore.ts';
import { expect, packagedApp, test } from './fixtures.ts';
import { matchExact } from './maestroEnv.ts';
import { getById } from './steps.ts';

interface SyncRun {
  status: string;
  courses?: Record<string, { fetched: number; total: number }>;
}

/** Why a packaged app skips a test that uses the tray's menu. */
const TRAY_MENU = 'only a dev run lets the test reach the tray’s menu';

/**
 * The background syncs the app saved (data/syncLog), oldest first. Only the
 * app's own storage folder (main.ts) is searched: Chromium's session folders
 * make and delete temporary folders while they're read, which fails the read.
 */
const syncRuns = (dataDir: string): SyncRun[] => {
  const storage = path.join(dataDir, 'userData', 'storage');
  if (!fs.existsSync(storage)) {
    return [];
  }
  const file = fs
    .readdirSync(storage, { recursive: true })
    .map(String)
    .find(name => path.basename(name) === toFileName('syncLog'));
  if (!file) {
    return [];
  }
  const stored = JSON.parse(
    fs.readFileSync(path.join(storage, file), 'utf8'),
  ) as { state: { runs: SyncRun[] } };
  return stored.state.runs;
};

test('keeps running in the tray, and comes back from it', async ({
  window,
  main,
  login,
}) => {
  test.skip(!!packagedApp, TRAY_MENU);
  test.skip(process.platform === 'linux', 'closing quits on Linux');
  await login();
  await expect
    .poll(() => main.trayLabels())
    .toEqual([
      expect.stringMatching(matchExact('T_trayOpen')),
      expect.stringMatching(matchExact('T_trayCheckForNewContent')),
      '',
      expect.stringMatching(matchExact('T_trayQuit')),
    ]);

  await main.closeWindow();
  await expect.poll(() => main.windowVisible()).toBe(false);
  await main.chooseTrayItem(matchExact('T_trayOpen'));
  await expect.poll(() => main.windowVisible()).toBe(true);
  await expect(getById(window, 'today')).toBeVisible();
});

test('syncs in the background from the tray’s Check for New Content', async ({
  main,
  dataDir,
  login,
}) => {
  test.skip(!!packagedApp, TRAY_MENU);
  await login();
  await main.hideWindow();
  await expect.poll(() => main.windowVisible()).toBe(false);

  // The timer's first run is 15 minutes away: this one is Check for New Content.
  expect(syncRuns(dataDir)).toEqual([]);
  await main.chooseTrayItem(matchExact('T_trayCheckForNewContent'));
  await expect
    .poll(() => syncRuns(dataDir).length, { timeout: 30_000 })
    .toBe(1);
  const [run] = syncRuns(dataDir);
  expect(run.status).toBe('synced');
  const courses = Object.values(run.courses ?? {});
  expect(courses).not.toHaveLength(0);
  for (const { fetched, total } of courses) {
    expect(fetched).toBe(total);
  }
  // The window stays in the tray.
  expect(await main.windowVisible()).toBe(false);
});

test('skips the background sync after logging out', async ({
  window,
  main,
  dataDir,
  login,
}) => {
  test.skip(!!packagedApp, TRAY_MENU);
  await login();
  await getById(window, 'tab-settings').click();
  await getById(window, 'settings-logout').click();
  await window.getByRole('button', { name: matchExact('T_logout') }).click();
  await expect(getById(window, 'login-username')).toBeVisible();

  await main.chooseTrayItem(matchExact('T_trayCheckForNewContent'));
  await expect
    .poll(() => syncRuns(dataDir).map(run => run.status), { timeout: 30_000 })
    .toEqual(['skipped']);
});

test('quits when its window closes on Linux', async ({ app, main, login }) => {
  test.skip(process.platform !== 'linux', 'it stays in the tray elsewhere');
  await login();
  const closed = app.waitForEvent('close');
  await main.closeWindow().catch(() => {
    // The app can quit before the call returns.
  });
  await closed;
});

test('quits from the tray', async ({ app, main, login }) => {
  test.skip(!!packagedApp, TRAY_MENU);
  await login();
  const closed = app.waitForEvent('close');
  await main.chooseTrayItem(matchExact('T_trayQuit')).catch(() => {
    // The app can quit before the call returns.
  });
  await closed;
});
