import { useEffect, useEffectEvent } from 'react';
import { Linking } from 'react-native';
import { getUrlTarget } from 'helpers/openTarget';
import useOpenTarget from 'hooks/useOpenTarget';
import { wasOpenedFromOutside } from 'hooks/useLaunchSheet';
import { applyMockNetworkLink } from 'services/launchOptions';
import {
  isTargetWindow,
  takeEarlyLink,
  takeReloadLink,
  takeRestoredLink,
} from 'services/windows';
import { useWindow, useWindowRoot } from 'hooks/useWindow';

/**
 * A window's link stays its initial URL for as long as its root is mounted;
 * it's opened once, not again on a later mount of the main UI (e.g. after
 * logging in again). By the window's root (`useWindowRoot`): a window that
 * UIKit disconnected in the background and connects again opens what it
 * comes back with. With one window and no id, the link that launched the app
 * stays React Native's initial URL for as long as the app runs, whichever
 * root asks.
 */
let initialUrlHandled = new WeakSet<object>();

/** For tests: as at launch. */
export const resetLinkTaps = () => {
  initialUrlHandled = new WeakSet();
};

/** Stands for the one window with no id (`initialUrlHandled`). */
const ONLY_WINDOW = {};

/**
 * Opens learnx:// links: those of tapped widget rows (the assignment's detail,
 * or the list) and of calendar events and reminders (an assignment, a course
 * or Today). Handles the link that launched the app as well as links while it
 * runs, and after an over-the-air update reloaded the JS or Android brought
 * back the app's task or made its window anew, what the window showed before
 * (`takeReloadLink`, `takeRestoredLink`), and in debug and E2E builds the mock
 * network link (`applyMockNetworkLink`). Other learnx:// links (the share
 * extension's) are left alone.
 */
const useLinkTaps = () => {
  const open = useEffectEvent(useOpenTarget());
  const { windowId, initialURL, initialURLRestored } = useWindow();
  const root = useWindowRoot();

  useEffect(() => {
    const handle = (url: string | null | undefined, restored = false) => {
      if (url && applyMockNetworkLink(url)) {
        return;
      }
      const target = url ? getUrlTarget(url) : null;
      if (target) {
        open(target, { restored });
      }
    };

    const handledKey = windowId ? root : ONLY_WINDOW;
    const first = !initialUrlHandled.has(handledKey);
    initialUrlHandled.add(handledKey);
    const reloaded = first ? takeReloadLink(windowId) : undefined;
    if (reloaded) {
      handle(reloaded, true);
    } else if (windowId) {
      // A window of its own (iPhone, iPad, Mac) is told its link by the
      // scene delegate, and whether it only comes back to it: React Native
      // only knows the link that launched the app. A link that reached the
      // window after it connected, before this listened, comes first.
      if (first) {
        const early = takeEarlyLink(windowId);
        if (early) {
          handle(early);
        } else {
          handle(initialURL, initialURLRestored);
        }
      }
    } else {
      // A link that launched the app comes before what Android restores,
      // and so does a notification already opened meanwhile. Android also
      // makes the window anew while the app runs (a new text or display
      // size), which mounts this again on the same JS: the launch link is
      // spent by then, and the window showed what Android restores a moment
      // ago, whatever was opened earlier.
      (first ? Linking.getInitialURL() : Promise.resolve(null))
        .then(url => {
          const restored = takeRestoredLink();
          if (url) {
            handle(url);
          } else if (restored && !(first && wasOpenedFromOutside())) {
            handle(restored, true);
          }
        })
        .catch(() => {});
    }
    // Every window hears every link; the one it was delivered to opens it.
    const subscription = Linking.addEventListener('url', ({ url }) => {
      if (isTargetWindow(windowId)) {
        handle(url);
      }
    });
    return () => subscription.remove();
  }, [windowId, initialURL, initialURLRestored, root]);
};

export default useLinkTaps;
