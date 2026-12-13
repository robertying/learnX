import * as Updates from 'expo-updates';
import { reloadHeld, reloadJs } from 'services/reload';

/**
 * How long the app has to have been in the background before coming back
 * starts an update that is waiting. The same break makes `hooks/useReLogin`
 * log in again and refresh the lists, so the restart comes when the app is
 * catching up anyway, and once per update.
 */
export const OTA_AWAY_MS = 10 * 60 * 1000;

/** The break `updateOnReturn` waits for: `OTA_AWAY_MS` but in tests. */
let awayMs = OTA_AWAY_MS;

/**
 * Sets the break after which coming back starts a waiting update, for the
 * update flow (`otaAwayMs` launch argument, `services/launchOptions`), which
 * can't wait ten minutes; `undefined` goes back to `OTA_AWAY_MS`.
 */
export const setOtaAwayMs = (ms?: number) => {
  awayMs = ms ?? OTA_AWAY_MS;
};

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
 * Errors (offline, server down) are ignored, and the next call asks again
 * without waiting out the interval: coming back to the app often comes
 * before the network does.
 */
export const fetchOtaUpdate = async () => {
  const now = Date.now();
  if (!Updates.isEnabled || now - lastCheck < OTA_CHECK_INTERVAL_MS) {
    return;
  }
  const previousCheck = lastCheck;
  lastCheck = now;
  try {
    const { isAvailable } = await Updates.checkForUpdateAsync();
    if (isAvailable) {
      await Updates.fetchUpdateAsync();
    }
  } catch {
    if (lastCheck === now) {
      lastCheck = previousCheck;
    }
  }
};

/**
 * Keeps the JS bundle current without interrupting anyone. The native side
 * checks on every cold launch and downloads in the background; the update then
 * starts with the next launch. Coming back after `OTA_AWAY_MS` or more in the
 * background starts an update that is waiting (as if the system had ended the
 * app meanwhile), unless something holds the reload (`holdReload` in
 * `services/reload`); any other return checks for one in the background
 * (`fetchOtaUpdate`). Resolves true when an update is starting:
 * `hooks/useReLogin`, which handles coming back, then leaves the session and
 * the lists to the app the update starts, rather than begin a login and
 * fetches that the reload would cut off. Each window opens again at the tab
 * and item it showed (`reloadJs`).
 */
export const updateOnReturn = async (away: number, updatePending: boolean) => {
  if (!Updates.isEnabled) {
    return false;
  }
  if (!updatePending || away < awayMs || reloadHeld()) {
    void fetchOtaUpdate();
    return false;
  }
  return reloadJs();
};
