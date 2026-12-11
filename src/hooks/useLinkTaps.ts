import { useEffect, useEffectEvent } from 'react';
import { Linking } from 'react-native';
import { getUrlTarget } from 'helpers/openTarget';
import useOpenTarget from 'hooks/useOpenTarget';
import { wasOpenedFromOutside } from 'hooks/useLaunchSheet';
import { applyMockNetworkLink } from 'services/launchOptions';
import { isTargetWindow, takeLaunchLink } from 'services/windows';
import { useWindow, useWindowRoot } from 'hooks/useWindow';

/**
 * Opens learnx:// links: those of tapped widget rows (the assignment's detail,
 * or the list) and of calendar events and reminders (an assignment, a course
 * or Today). Handles the link the window opens with (`takeLaunchLink`: the
 * one that launched it, or what it showed before the JS reloaded or the
 * system brought it back) as well as links while it runs, and in debug and
 * E2E builds the mock network link (`applyMockNetworkLink`). Other
 * learnx:// links (the share extension's) are left alone.
 */
const useLinkTaps = () => {
  const open = useEffectEvent(useOpenTarget());
  const { windowId, initialURL, initialURLRestored } = useWindow();
  const root = useWindowRoot();

  useEffect(() => {
    const handle = (url: string, restored = false) => {
      if (applyMockNetworkLink(url)) {
        return;
      }
      const target = getUrlTarget(url);
      if (target) {
        open(target, { restored });
      }
    };

    void takeLaunchLink(
      { windowId, initialURL, initialURLRestored },
      root,
      wasOpenedFromOutside,
    ).then(link => {
      if (link) {
        handle(link.url, link.restored);
      }
    });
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
