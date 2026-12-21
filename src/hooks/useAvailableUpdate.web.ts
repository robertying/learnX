import { useSyncExternalStore } from 'react';
import type { Release } from 'services/updateFeed';
import {
  getPendingUpdate,
  getReleaseUrl,
  subscribeToUpdates,
} from 'services/electronUpdates';

/**
 * The Electron app's update, once it has downloaded in the background
 * (electron/updater.ts), or null: Settings shows it on top, as the APKs'
 * update, and installing it takes a restart, or for a .deb opens it in the
 * system's installer (`useUpdateInstaller`).
 */
const useAvailableUpdate = (): Release | null => {
  const update = useSyncExternalStore(subscribeToUpdates, getPendingUpdate);
  return update
    ? { version: update.version, url: getReleaseUrl(update.version) }
    : null;
};

export default useAvailableUpdate;
