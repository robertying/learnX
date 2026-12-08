import * as Updates from 'expo-updates';
import {
  forgetWindowLinksForReload,
  keepWindowLinksForReload,
} from 'services/windows';

/**
 * How long the app has to have been in the background before coming back
 * starts an update that is waiting. The same break makes `hooks/useReLogin`
 * log in again and refresh the lists, so the restart comes when the app is
 * catching up anyway, and once per update.
 */
export const OTA_AWAY_MS = 10 * 60 * 1000;

/** How often the running app asks the server for an update, at the most. */
export const OTA_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/**
 * When the app last asked for an update. The native side asks as the process
 * starts, so a check is due an interval after that.
 */
let lastCheck = Date.now();

/** For tests: as at launch, `at` milliseconds since the epoch. */
export const resetOtaChecks = (at = Date.now()) => {
  lastCheck = at;
};

/**
 * Asks for an update and downloads it, at most every `OTA_CHECK_INTERVAL_MS`;
 * it then starts at the next launch or long enough return
 * (`updateOnReturn`). Called on every return to the app and by the background
 * sync, so an app the system keeps alive for days still gets each update.
 * Errors (offline, server down) are ignored: the next check tries again.
 */
export const fetchOtaUpdate = async () => {
  const now = Date.now();
  if (!Updates.isEnabled || now - lastCheck < OTA_CHECK_INTERVAL_MS) {
    return;
  }
  lastCheck = now;
  try {
    const { isAvailable } = await Updates.checkForUpdateAsync();
    if (isAvailable) {
      await Updates.fetchUpdateAsync();
    }
  } catch {
    // The next check tries again.
  }
};

/**
 * Keeps the JS bundle current without interrupting anyone. The native side
 * checks on every cold launch and downloads in the background; the update then
 * starts with the next launch. Coming back after `OTA_AWAY_MS` or more in the
 * background starts an update that is waiting (as if the system had ended the
 * app meanwhile); any other return checks for one in the background
 * (`fetchOtaUpdate`). Resolves true when an update is starting:
 * `hooks/useReLogin`, which handles coming back, then leaves the session and
 * the lists to the app the update starts, rather than begin a login and
 * fetches that the reload would cut off. Each window opens again at the tab
 * and item it showed (`keepWindowLinksForReload`).
 */
export const updateOnReturn = async (
  awayMs: number,
  updatePending: boolean,
) => {
  if (!Updates.isEnabled) {
    return false;
  }
  if (!updatePending || awayMs < OTA_AWAY_MS) {
    void fetchOtaUpdate();
    return false;
  }
  keepWindowLinksForReload();
  try {
    await Updates.reloadAsync();
    return true;
  } catch {
    // Carry on with the running bundle; the update starts at the next launch.
    forgetWindowLinksForReload();
    return false;
  }
};
