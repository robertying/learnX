// .maestro/10-errors.yaml: failures, each after a mock login and a relaunch
// with the failure's launch option (services/launchOptions.ts), as the flow's
// `launchApp` does. No results is in search.e2e.ts.
import {
  expect,
  finishLogin,
  mockLogin,
  packagedApp,
  test,
} from './fixtures.ts';
import { matchExact, matchText } from './maestroEnv.ts';
import { getById, openCard, openTab, getShown } from './steps.ts';

test.skip(!!packagedApp, 'a packaged app takes no launch options');

test('shows the offline status and a file that can’t download', async ({
  login,
  relaunch,
}) => {
  await login();
  const { window } = await relaunch({
    launchOptions: { mockLatency: 'none', mockFailure: 'offline' },
  });
  await expect(
    getShown(window.getByText(matchText('T_syncStatusOffline'))),
  ).toBeVisible({ timeout: 30_000 });
  await openTab(window, 'files');
  await openCard(window, 'MOCK_FILE', 'file-detail');
  await expect(getById(window, 'file-error')).toBeVisible({ timeout: 30_000 });
  await getShown(
    window.getByRole('button', { name: matchExact('T_tryAgain') }),
  ).click();
  await expect(getById(window, 'file-error')).toBeVisible({ timeout: 30_000 });
});

test('says a server error and retries by itself, without a button', async ({
  login,
  relaunch,
}) => {
  await login();
  const { window } = await relaunch({
    launchOptions: { mockLatency: 'none', mockFailure: 'serverError' },
  });
  await expect(
    getShown(window.getByText(matchText('T_syncStatusServerError'))),
  ).toBeVisible({ timeout: 30_000 });
  await expect(getById(window, 'sync-status-relogin')).toBeHidden();
});

test('says when a refresh misses some courses', async ({ login, relaunch }) => {
  await login();
  const { window } = await relaunch({
    launchOptions: { mockLatency: 'none', mockFailure: 'oneCourse' },
  });
  await openTab(window, 'notices');
  await getShown(
    window.getByRole('button', { name: matchExact('T_refresh') }),
  ).click();
  await expect(
    getShown(
      window.getByTestId('toast').getByText(matchText('T_refreshPartial')),
    ),
  ).toBeVisible({ timeout: 30_000 });
  await expect(getById(window, 'sync-status')).toBeHidden();
});

test('offers to log in again when the trusted browser expired', async ({
  login,
  relaunch,
}) => {
  await login();
  const { window } = await relaunch({
    launchOptions: { mockLatency: 'none', mockFailure: 'untrustedDevice' },
  });
  await expect(
    getShown(window.getByText(matchText('T_syncStatusUntrustedDevice'))),
  ).toBeVisible({ timeout: 30_000 });
  await expect(getById(window, 'sync-status-relogin')).toBeVisible();
});

test('goes offline after a timeout, then reconnects', async ({
  login,
  relaunch,
}) => {
  // The mock server times out after 20 s and the quiet retry comes 30 s
  // later, both scaled down to a fifth (quickTimeout).
  await login();
  const { window } = await relaunch({
    launchOptions: {
      mockLatency: 'none',
      mockFailure: 'quickTimeout',
    },
  });
  await expect(
    getShown(window.getByText(matchText('T_syncStatusOffline'))),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    getShown(window.getByText(matchText('T_syncStatusReconnecting'))),
  ).toBeVisible({ timeout: 15_000 });
});

test('offers to log in again after the password changed', async ({
  login,
  relaunch,
}) => {
  await login();
  const { window } = await relaunch({
    launchOptions: {
      mockLatency: 'none',
      mockFailure: 'none',
      mockSessionExpiry: 'passwordChanged',
    },
  });
  await expect(getById(window, 'sync-status-relogin')).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    getShown(window.getByText(matchText('T_syncStatusBadCredential'))),
  ).toBeVisible();
});

test('logs in again after rejected logins', async ({ login, relaunch }) => {
  await login();
  const { window } = await relaunch({
    launchOptions: {
      mockLatency: 'none',
      mockFailure: 'none',
      mockLoginFails: '2',
    },
  });
  const relogin = getById(window, 'sync-status-relogin');
  const password = getById(window, 'login-password');
  await expect(relogin).toBeVisible({ timeout: 30_000 });
  await expect(
    getShown(window.getByText(matchText('T_syncStatusBadCredential'))),
  ).toBeVisible();

  // The login page leaves out the turned-down password and doesn't offer the
  // saved login again. A typed password is turned down too. The web build
  // isn't an E2E build (TEST_LOGIN), so its toast leaves out the reason.
  await relogin.click();
  await expect(getById(window, 'login-username')).toBeVisible();
  await expect(password).toHaveValue('');
  await expect(
    window.getByRole('button', { name: matchExact('T_logInWithSavedAccount') }),
  ).toBeHidden();
  await password.fill(mockLogin().password);
  await password.press('Enter');
  await expect(
    getShown(
      window
        .getByTestId('toast')
        .getByText(matchText('T_loginFailedBadCredential')),
    ),
  ).toBeVisible({ timeout: 30_000 });
  await expect(getById(window, 'login-username')).toBeVisible();

  // Offline, then the third login goes through. A typed mock login starts
  // over from the mock data, so the set-up page shows again, as after the
  // first login.
  await getShown(
    window.getByRole('button', { name: matchExact('T_continueOffline') }),
  ).click();
  await expect(relogin).toBeVisible();
  await relogin.click();
  await password.fill(mockLogin().password);
  await password.press('Enter');
  await finishLogin(window);
  await expect(window.getByTestId('tab-notices')).toBeVisible();
  await expect(getById(window, 'login-username')).toBeHidden();
  await expect(relogin).toBeHidden();
});
