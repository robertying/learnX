import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AppState } from 'react-native';

/** How many times a web view is replaced within `REMOUNT_WINDOW_MS`. */
export const REMOUNT_LIMIT = 3;
export const REMOUNT_WINDOW_MS = 60_000;

/**
 * The times of the replacements still counted at `now`, with this one's
 * added, or null when there have been `REMOUNT_LIMIT` already.
 */
export const countRemount = (times: readonly number[], now: number) => {
  const recent = times.filter(at => now - at < REMOUNT_WINDOW_MS);
  return recent.length < REMOUNT_LIMIT ? [...recent, now] : null;
};

/**
 * Brings a web view back after the system ends the process that draws its
 * page, which iOS does to free memory while the app is in the background and
 * Android does when the renderer crashes or is killed. The web view would
 * otherwise stay on screen with nothing in it (iOS) or stop working
 * (Android). Give the web view `key` and spread `handlers` onto it: the key
 * changes, so a new web view loads the source again, as when the screen
 * opens.
 *
 * Each web view keeps its own state, so only the one whose process ended
 * loads again. On iOS, one that ends while the app is in the background waits
 * until the app leaves it: loading a page nobody sees would take back the
 * memory iOS just freed, and makes the app likelier to be ended itself. A dead
 * WKWebView is safe to keep until then. Android's isn't, as anything done
 * with it afterwards may crash, so it's replaced at once.
 *
 * A page whose process ends each time it loads would be loaded again without
 * end, so after `REMOUNT_LIMIT` new web views within `REMOUNT_WINDOW_MS` the
 * next end sets `failed` instead. Show a failure state in place of the web
 * view then (the dead one must go), with a button that calls `retry`.
 */
const useWebViewRecovery = () => {
  const [generation, setGeneration] = useState(0);
  const [failed, setFailed] = useState(false);
  const remounts = useRef<number[]>([]);
  const waitingForApp = useRef(false);

  const remount = () => {
    const counted = countRemount(remounts.current, Date.now());
    if (counted) {
      remounts.current = counted;
      setGeneration(count => count + 1);
    } else {
      setFailed(true);
    }
  };
  const remountOnReturn = useEffectEvent(remount);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (waitingForApp.current && state !== 'background') {
        waitingForApp.current = false;
        remountOnReturn();
      }
    });
    return () => subscription.remove();
  }, []);

  return {
    key: generation,
    failed,
    /** Loads the page in a new web view, counting from none again. */
    retry: () => {
      remounts.current = [];
      setFailed(false);
      setGeneration(count => count + 1);
    },
    handlers: {
      onContentProcessDidTerminate: () => {
        if (AppState.currentState === 'background') {
          waitingForApp.current = true;
        } else {
          remount();
        }
      },
      onRenderProcessGone: remount,
    },
  };
};

export default useWebViewRecovery;
