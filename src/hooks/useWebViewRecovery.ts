import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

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
 */
const useWebViewRecovery = () => {
  const [generation, setGeneration] = useState(0);
  const remount = () => setGeneration(count => count + 1);
  const waitingForApp = useRef(false);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (waitingForApp.current && state !== 'background') {
        waitingForApp.current = false;
        setGeneration(count => count + 1);
      }
    });
    return () => subscription.remove();
  }, []);

  return {
    key: generation,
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
