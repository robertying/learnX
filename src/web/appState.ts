import type { AppStateStatus } from 'react-native';
import type { Bridge } from 'web/bridge';

type Listener = (state: AppStateStatus) => void;

/**
 * The Electron app's `AppState`, in place of React Native Web's, which only
 * follows the page's visibility: a window behind another app's, or beside
 * it, stayed active there, so what the app does on leaving and on coming
 * back (the login gone stale, a permission changed in the system's settings)
 * never ran, and a background sync counted the app as in use. Here it is
 * `active` while the window has the focus, `inactive` while it shows without
 * it, and `background` while it's hidden (minimized, or in the tray), as an
 * iPad's app beside another's and the Mac's behind one (`followMacActivation`
 * in services/windows). The main process says when the window's focus
 * changes (electron/system.ts).
 */
export const createAppState = (
  learnx: Pick<Bridge, 'system'>,
  page: Pick<Document, 'visibilityState' | 'addEventListener'>,
) => {
  // Until the main process answers: a window opens in front.
  let focused = true;
  const getCurrent = (): AppStateStatus => {
    if (page.visibilityState === 'hidden') {
      return 'background';
    }
    return focused ? 'active' : 'inactive';
  };

  const listeners = new Set<Listener>();
  let reported = getCurrent();
  const report = () => {
    const state = getCurrent();
    if (state !== reported) {
      reported = state;
      // A listener may remove itself, or another, as it's called.
      [...listeners].forEach(listener => {
        if (listeners.has(listener)) {
          listener(state);
        }
      });
    }
  };
  const setFocused = (next: boolean) => {
    focused = next;
    report();
  };

  page.addEventListener('visibilitychange', report);
  learnx.system.onFocus(setFocused);
  // The answer comes after any change sent before it.
  void learnx.system
    .focused()
    .then(setFocused)
    .catch(() => {});

  return {
    currentState: getCurrent,
    /** `change` only: the page gets no memory warnings. */
    addEventListener: (type: string, listener: Listener) => {
      if (type === 'change') {
        listeners.add(listener);
      }
      return {
        remove: () => {
          listeners.delete(listener);
        },
      };
    },
  };
};

/**
 * Makes React Native Web's `AppState` the Electron app's, for everything
 * that imports it from `react-native`. The page without the app around it
 * (a test) keeps React Native Web's.
 */
export const installAppState = (AppState: object) => {
  const learnx = (globalThis as { learnx?: Bridge }).learnx;
  if (!learnx) {
    return;
  }
  const state = createAppState(learnx, document);
  Object.defineProperty(AppState, 'currentState', {
    configurable: true,
    get: state.currentState,
  });
  Object.assign(AppState, { addEventListener: state.addEventListener });
};
