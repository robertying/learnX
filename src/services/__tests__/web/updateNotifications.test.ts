import { Alert } from 'react-native';
import { t } from 'helpers/i18n';
import { initialAuth, useAuthStore } from 'data/auth';
import { useCredentialsStore } from 'data/credentials';
import { resetNotified } from 'data/notified';
import type { Bridge, BridgeUpdate } from 'web/bridge';
import { getPendingUpdate } from 'services/electronUpdates';
import {
  checkForUpdate,
  checksForUpdates,
  watchUpdates,
} from 'services/updateNotifications.web';
import {
  installBridge,
  uninstallBridge,
} from 'test-utils/mocks/electronBridge';

// Loads expo-updates and the Crashlytics module, neither of which Jest can.
jest.mock('services/crashReporting', () => ({ recordError: jest.fn() }));
// data/auth's import, whose cheerio resolves to an ES module in the web
// project.
jest.mock('@robertying/thu-learn-lib', () => ({ FailReason: {} }));

let bridge: Bridge;

/** The main process reports an update (electron/updater.ts). */
const ready = async (update: BridgeUpdate) => {
  getPendingUpdate();
  jest.mocked(bridge.updates.pending).mockReturnValue(update);
  jest.mocked(bridge.updates.onReady).mock.calls[0]?.[0](update);
  await new Promise(resolve => setTimeout(resolve));
};

/** The notification's text, as the main process got it. */
const posted = () =>
  jest.mocked(bridge.notifications.schedule).mock.calls.map(([request]) => ({
    title: request.content.title,
    body: request.content.body,
  }));

const logIn = () =>
  useCredentialsStore.setState({
    credentials: {
      username: 'user',
      password: 'password',
      fingerPrint: 'fp',
      fingerGenPrint: 'fp2',
      fingerGenPrint3: 'fp3',
    },
  });

beforeEach(() => {
  bridge = installBridge();
  resetNotified();
  logIn();
  watchUpdates();
});

afterEach(uninstallBridge);

it('offers New Versions where the app takes updates', () => {
  expect(checksForUpdates()).toBe(true);
  jest.mocked(bridge.updates.checks).mockReturnValue(false);
  expect(checksForUpdates()).toBe(false);
});

it('says when an update has downloaded', async () => {
  await ready({ version: '19.1.0' });
  expect(posted()).toEqual([
    {
      title: t('notifyNewVersion'),
      body: `v19.1.0\n${t('updateNotificationReadyBody')}`,
    },
  ]);
});

it('says when a .deb has downloaded, to open from Settings', async () => {
  await ready({ version: '19.2.0', opensInstaller: true });
  expect(posted()).toEqual([
    expect.objectContaining({
      body: `v19.2.0\n${t('updateNotificationDebBody')}`,
    }),
  ]);
});

it('says so while the window is in front too', async () => {
  jest.spyOn(document, 'hasFocus').mockReturnValue(true);
  await ready({ version: '19.3.0' });
  expect(posted()).toHaveLength(1);
});

it('says an update found before logging in once, after the login', async () => {
  useAuthStore.setState(initialAuth);
  useCredentialsStore.setState({ credentials: null });
  await ready({ version: '19.4.0' });
  expect(posted()).toEqual([]);

  // As data/login logs in: the login saved, then the account's data
  // claimed, which forgets what was said, then through.
  logIn();
  await new Promise(resolve => setTimeout(resolve));
  resetNotified();
  useAuthStore.setState({ loggedIn: true });
  await new Promise(resolve => setTimeout(resolve));
  expect(posted()).toEqual([
    expect.objectContaining({
      body: expect.stringMatching(/^v19\.4\.0\n/),
    }),
  ]);
});

it('says nothing on logging in when the main process has nothing pending', async () => {
  useAuthStore.setState(initialAuth);
  useAuthStore.setState({ loggedIn: true });
  await new Promise(resolve => setTimeout(resolve));
  expect(posted()).toEqual([]);
  // The main process checks on its own timer.
  await expect(checkForUpdate()).resolves.toBeUndefined();
});

describe('an update that Windows blocked on Restart', () => {
  /** Starts watching as a new launch does: `watchUpdates` runs once. */
  const launch = (blocked: boolean) => {
    jest.mocked(bridge.updates.takeBlocked).mockReturnValue(blocked);
    jest.isolateModules(() => {
      const native = require('react-native') as typeof import('react-native');
      native.Alert.alert = alert;
      (
        require('services/updateNotifications.web') as typeof import('services/updateNotifications.web')
      ).watchUpdates();
    });
  };
  const alert = jest.fn<void, Parameters<typeof Alert.alert>>();

  it('is said when learnX opens again', () => {
    launch(false);
    expect(alert).not.toHaveBeenCalled();
    launch(true);
    expect(alert.mock.calls).toEqual([
      [t('updateFailed'), t('updateBlockedMessage')],
    ]);
  });
});
