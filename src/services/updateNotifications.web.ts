import { Alert } from 'react-native';
import { t } from 'helpers/i18n';
import { getBridge } from 'web/bridge';
import { getPendingUpdate, subscribeToUpdates } from 'services/electronUpdates';
import { notifyOnLogin, notifyUpdate } from 'services/updateNotice';

/**
 * Whether this run of the Electron app takes updates (electron/updater.ts):
 * a packaged Windows or Linux build.
 */
export const checksForUpdates = () => getBridge().updates.checks();

let watching = false;

/**
 * Says when the main process has a new version ready (`notifyUpdate`):
 * downloaded and installing on quit, or for a .deb, to open from Settings. The
 * main process checks every few hours (electron/updater.ts), also while the
 * window is closed to the tray, where this page keeps running. Also says why
 * a Restart opened the old version again, when Windows blocked it. Runs from
 * `index.js`; safe to call more than once.
 */
export const watchUpdates = () => {
  if (watching) {
    return;
  }
  watching = true;
  const notifyPending = () => {
    const update = getPendingUpdate();
    if (update) {
      void notifyUpdate({
        version: update.version,
        body: update.opensInstaller
          ? t('updateNotificationDebBody')
          : t('updateNotificationReadyBody'),
      });
    }
  };
  subscribeToUpdates(notifyPending);
  // An update found before logging in, said once someone does. It installs
  // on quit either way.
  notifyOnLogin(notifyPending);
  if (getBridge().updates.takeBlocked()) {
    Alert.alert(t('updateFailed'), t('updateBlockedMessage'));
  }
};

/** The main process checks on its own timer (electron/updater.ts). */
export const checkForUpdate = async () => {};
