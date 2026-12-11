import * as Updates from 'expo-updates';
import { languageChanged } from 'helpers/i18n';
import { isAndroid } from 'helpers/platform';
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
 * What a reload of the JS would cut off or lose right now
 * (`holdUpdateStart`).
 */
const holds = new Set<symbol>();

/**
 * Keeps a waiting update from starting on return to the app, for as long as
 * a reload would cut something off or lose it: an upload, a login on the SSO
 * page, a shared file not attached yet. The update then starts at a later
 * return, or the next launch. Returns the call that lets it start again.
 */
export const holdUpdateStart = () => {
  const hold = Symbol();
  holds.add(hold);
  return () => {
    holds.delete(hold);
  };
};

/** For tests: nothing holds an update. */
export const resetUpdateHolds = () => holds.clear();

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
 * app meanwhile), unless something holds it (`holdUpdateStart`); any other
 * return checks for one in the background (`fetchOtaUpdate`). Resolves true
 * when an update is starting:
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
  if (!updatePending || awayMs < OTA_AWAY_MS || holds.size > 0) {
    void fetchOtaUpdate();
    return false;
  }
  return reload();
};

/**
 * Starts the JS again, each window at the tab and item it showed. Resolves
 * false when it couldn't: the running bundle carries on, and a waiting update
 * starts at the next launch.
 */
const reload = async () => {
  keepWindowLinksForReload();
  try {
    await Updates.reloadAsync();
    return true;
  } catch {
    forgetWindowLinksForReload();
    return false;
  }
};

/**
 * Android: starts the JS again when the app's language changed under it
 * (`languageChanged`), so nothing stays in the old language. Called when the
 * app comes back and when its window is made anew, which is how Android
 * applies the change. Waits for a later return while something holds a
 * reload (`holdUpdateStart`). Resolves true when the reload is starting.
 * Debug builds, which have no reload of their own here, keep the old
 * language until restarted.
 */
export const reloadOnLanguageChange = async () => {
  if (
    !isAndroid() ||
    !Updates.isEnabled ||
    holds.size > 0 ||
    !languageChanged()
  ) {
    return false;
  }
  return reload();
};
