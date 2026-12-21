import * as Updates from 'expo-updates';
import { hasLanguageChanged } from 'helpers/i18n';
import { isAndroid } from 'helpers/platform';
import {
  forgetWindowLinksForReload,
  keepWindowLinksForReload,
} from 'services/windows';

/** What a reload of the JS would cut off or lose right now (`holdReload`). */
const holds = new Set<symbol>();

/**
 * Keeps the JS from starting again on return to the app, for as long as a
 * reload would cut something off or lose it: an upload, a login on the SSO
 * page, a shared file not attached yet. What wanted the reload (a waiting
 * over-the-air update, Android's new language) then gets it at a later
 * return, or the next launch. Returns the call that lets it start again.
 */
export const holdReload = () => {
  const hold = Symbol();
  holds.add(hold);
  return () => {
    holds.delete(hold);
  };
};

/** Whether anything holds a reload right now (`holdReload`). */
export const reloadHeld = () => holds.size > 0;

/** For tests: nothing holds a reload. */
export const resetReloadHolds = () => holds.clear();

/**
 * Starts the JS again, each window at the tab and item it showed
 * (`keepWindowLinksForReload`). Resolves false when it couldn't: the running
 * bundle carries on, and a waiting update starts at the next launch. Debug
 * builds, which load from Metro, can't reload this way.
 */
export const reloadJs = async () => {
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
 * (`hasLanguageChanged`), so nothing stays in the old language. Called when the
 * app comes back and when its window is made anew, which is how Android
 * applies the change. Waits for a later return while something holds a
 * reload (`holdReload`). Resolves true when the reload is starting. Debug
 * builds keep the old language until restarted.
 */
export const reloadOnLanguageChange = async () => {
  if (
    !isAndroid() ||
    !Updates.isEnabled ||
    reloadHeld() ||
    !hasLanguageChanged()
  ) {
    return false;
  }
  return reloadJs();
};
