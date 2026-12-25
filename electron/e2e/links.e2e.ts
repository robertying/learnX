// .maestro/11-links.yaml: opening screens from outside the app. The Electron
// app registers no learnx:// links; Windows' Jump List opens Today and the
// Schedule instead (`--learnx-open=`), in the launch it starts or, through
// the single instance, in the learnX already running. Links in the app open
// in the browser.
import { expect, test } from './fixtures.ts';
import { matchExact } from './maestroEnv.ts';
import {
  getById,
  openSettings,
  openSettingsPage,
  openTab,
  getShown,
} from './steps.ts';

test('opens the Schedule and Today from the Jump List', async ({
  login,
  relaunch,
}) => {
  await login();
  const { window, main } = await relaunch({
    args: ['--learnx-open=schedule'],
  });
  await expect(getById(window, 'schedule')).toBeVisible();

  // A second launch hands its task to this one.
  await openTab(window, 'notices');
  await main.secondLaunch(['--learnx-open=today']);
  await expect(getById(window, 'today')).toBeVisible();
  await main.secondLaunch(['--learnx-open=schedule']);
  await expect(getById(window, 'schedule')).toBeVisible();
  // Anything else only shows the window.
  await main.hideWindow();
  await expect.poll(() => main.windowVisible()).toBe(false);
  await main.secondLaunch(['--learnx-open=settings']);
  await expect.poll(() => main.windowVisible()).toBe(true);
  await expect(getById(window, 'schedule')).toBeVisible();
});

test('opens links in the browser', async ({ window, main, login }) => {
  await login();
  await openSettings(window);
  await getById(window, 'settings-about').click();
  await getShown(window.getByText(matchExact('T_website'))).click();
  await window.getByText(matchExact('T_sourceCode')).click();
  await window.getByText(matchExact('T_privacyPolicy')).click();
  await expect
    .poll(async () => (await main.record()).openedUrls)
    .toEqual([
      'https://tsinghua.app/learnX',
      'https://github.com/robertying/learnX',
      expect.stringMatching(
        /^https:\/\/github\.com\/robertying\/learnX\/blob\/main\/docs\/PRIVACY_POLICY_(CN|EN)\.md$/,
      ),
    ]);
});

test('opens email links in the mail app', async ({ window, main, login }) => {
  await login();
  await openSettings(window);
  await openSettingsPage(window, 'settings-help', 'help');
  await getShown(
    window.getByText('learnX@ruiying.io', { exact: true }),
  ).click();
  await expect
    .poll(async () => (await main.record()).openedUrls)
    .toEqual(['mailto:learnX@ruiying.io']);
});
