// .maestro/10-errors.yaml: failures, each after a mock login and a relaunch
// with the failure's launch option (services/launchOptions.ts), as the flow's
// `launchApp` does. No results is in search.e2e.ts.
import {
  expect,
  loginSubmitted,
  mockLogin,
  packagedApp,
  test,
} from './fixtures.ts';
import { exact, text } from './maestroEnv.ts';
import { byId, openCard, openTab, shown } from './steps.ts';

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
    shown(window.getByText(text('T_syncStatusOffline'))),
  ).toBeVisible({ timeout: 30_000 });
  await openTab(window, 'files');
  await openCard(window, 'MOCK_FILE', 'file-detail');
  await expect(byId(window, 'file-error')).toBeVisible({ timeout: 30_000 });
  await shown(
    window.getByRole('button', { name: exact('T_tryAgain') }),
  ).click();
  await expect(byId(window, 'file-error')).toBeVisible({ timeout: 30_000 });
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
    shown(window.getByText(text('T_syncStatusServerError'))),
  ).toBeVisible({ timeout: 30_000 });
  await expect(byId(window, 'sync-status-relogin')).toBeHidden();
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
    shown(window.getByText(text('T_syncStatusUntrustedDevice'))),
  ).toBeVisible({ timeout: 30_000 });
  await expect(byId(window, 'sync-status-relogin')).toBeVisible();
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
    shown(window.getByText(text('T_syncStatusOffline'))),
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    shown(window.getByText(text('T_syncStatusReconnecting'))),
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
  // The lists saved a moment ago are still fresh, so nothing is fetched at
  // launch: the refresh is the request that finds the session expired.
  await shown(window.getByRole('button', { name: exact('T_refresh') })).click();
  await expect(byId(window, 'sync-status-relogin')).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    shown(window.getByText(text('T_syncStatusBadCredential'))),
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
  const relogin = byId(window, 'sync-status-relogin');
  const password = byId(window, 'login-password');
  await expect(relogin).toBeVisible({ timeout: 30_000 });
  await expect(
    shown(window.getByText(text('T_syncStatusBadCredential'))),
  ).toBeVisible();

  // The login page leaves out the turned-down password and doesn't offer the
  // saved login again. A typed password is turned down too. The web build
  // isn't an E2E build (TEST_LOGIN), so its toast leaves out the reason.
  await relogin.click();
  await expect(byId(window, 'login-username')).toBeVisible();
  await expect(password).toHaveValue('');
  await expect(
    window.getByRole('button', { name: exact('T_retryLogin') }),
  ).toBeHidden();
  await password.fill(mockLogin().password);
  await password.press('Enter');
  await expect(
    shown(
      window.getByTestId('toast').getByText(text('T_loginFailedBadCredential')),
    ),
  ).toBeVisible({ timeout: 30_000 });
  await expect(byId(window, 'login-username')).toBeVisible();

  // Offline, then the third login goes through. A typed mock login starts
  // over from the mock data, so the set-up page shows again, as after the
  // first login.
  await shown(
    window.getByRole('button', { name: exact('T_offlineMode') }),
  ).click();
  await expect(relogin).toBeVisible();
  await relogin.click();
  await password.fill(mockLogin().password);
  await password.press('Enter');
  await loginSubmitted(window);
  await expect(window.getByTestId('tab-notices')).toBeVisible();
  await expect(byId(window, 'login-username')).toBeHidden();
  await expect(relogin).toBeHidden();
});
