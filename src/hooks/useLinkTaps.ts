import { useEffect, useEffectEvent } from 'react';
import { Linking } from 'react-native';
import { getUrlTarget } from 'helpers/openTarget';
import useOpenTarget from 'hooks/useOpenTarget';
import { wasOpenedFromOutside } from 'hooks/useLaunchSheet';
import { applyMockNetworkLink } from 'services/launchOptions';
import {
  isTargetWindow,
  takeReloadLink,
  takeRestoredLink,
} from 'services/windows';
import { useWindow } from 'hooks/useWindow';

/**
 * The link that launched the app (or a window) stays its initial URL for as
 * long as the app runs; it's opened once, not again on a later mount (e.g.
 * after logging in again). By window id; the empty string where there's only
 * one window.
 */
const initialUrlHandled = new Set<string>();

/** For tests: as at launch. */
export const resetLinkTaps = () => initialUrlHandled.clear();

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
  const { windowId, initialURL } = useWindow();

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

    const first = !initialUrlHandled.has(windowId ?? '');
    initialUrlHandled.add(windowId ?? '');
    const reloaded = first ? takeReloadLink(windowId) : undefined;
    if (reloaded) {
      handle(reloaded, true);
    } else if (windowId) {
      // A window of its own (iPad, Mac) is told its link by the scene
      // delegate: React Native only knows the one that launched the app. The
      // scene doesn't say whether the link was asked for or is its own
      // restoration, so it counts as asked for.
      if (first) {
        handle(initialURL);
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
  }, [windowId, initialURL]);
};

export default useLinkTaps;
