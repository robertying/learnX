import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import { NavigationContext, useIsFocused } from '@react-navigation/native';
import {
  getTargetUrl,
  type ListTarget,
  type OpenTarget,
} from 'helpers/openTarget';
import { isElectron } from 'helpers/platform';
import {
  registerWindow,
  setWindowLink,
  setWindowTitle,
  usePrimaryWindow,
} from 'services/windows';

/** What the native side hands each window's root (`SceneDelegate.swift`). */
export interface WindowProps {
  /** The window's id: its scene session's. Missing with one window only. */
  windowId?: string;
  /** The learnx:// link the window opened with, if any. */
  initialURL?: string;
  /**
   * Whether that link is only what the window showed before it comes back
   * (after a relaunch, or after iOS disconnected it in the background),
   * rather than a page it was asked to open.
   */
  initialURLRestored?: boolean;
}

const WindowContext = createContext<WindowProps>({});

/** Stands for the app's JS runtime, where no window root says otherwise. */
const RUNTIME_ROOT = {};

/** Stands for one mount of a window's root (`useWindowRoot`). */
const WindowRootContext = createContext<object>(RUNTIME_ROOT);

// A split view's detail pane has a navigation container of its own, whose
// screen stays focused while another tab is selected.
const DetailPaneContext = createContext(false);

/**
 * For every navigation container: the window's name comes from
 * `useWindowTitle`, never React Navigation's page title (the route's name on
 * a screen without one), which would name the Electron app's window too.
 */
export const DOCUMENT_TITLE = { enabled: false } as const;

/** Wraps a split view's detail pane (`useWindowTitle`). */
export const DetailPane: React.FC<PropsWithChildren> = ({ children }) => (
  <DetailPaneContext.Provider value={true}>
    {children}
  </DetailPaneContext.Provider>
);

/** Gives the app inside it its window (`services/windows`). */
export const WindowProvider: React.FC<PropsWithChildren<WindowProps>> = ({
  windowId,
  initialURL,
  initialURLRestored,
  children,
}) => {
  useLayoutEffect(
    () => (windowId ? registerWindow(windowId) : undefined),
    [windowId],
  );
  const value = useMemo(
    () => ({ windowId, initialURL, initialURLRestored }),
    [windowId, initialURL, initialURLRestored],
  );
  const [root] = useState(() => ({}));
  return (
    <WindowContext.Provider value={value}>
      <WindowRootContext.Provider value={root}>
        {children}
      </WindowRootContext.Provider>
    </WindowContext.Provider>
  );
};

/** The window this root draws in, and the link it opened with. */
export const useWindow = () => useContext(WindowContext);

/**
 * Stands for this mount of the window's root: a window that UIKit
 * disconnects in the background, to take back its memory, and connects again
 * later mounts a new root with the same id on the same JS runtime.
 */
export const useWindowRoot = () => useContext(WindowRootContext);

/**
 * Whether this window does the app-wide work (`services/windows`): always
 * with one window; with several, the oldest.
 */
export const useIsPrimaryWindow = () => {
  const { windowId } = useWindow();
  const primary = usePrimaryWindow();
  return windowId === undefined || primary === windowId;
};

/**
 * Remembers what this window shows while the calling screen is focused, so
 * that it reopens there after the JS reloads for an over-the-air update, and
 * after the system ended the app in the background and brings it back
 * (`services/windows`).
 */
export const useWindowRestoration = (target: OpenTarget) => {
  const { windowId } = useWindow();
  const focused = useIsFocused();
  const link = getTargetUrl(target);
  useEffect(() => {
    if (focused) {
      setWindowLink(windowId, link);
    }
  }, [windowId, focused, link]);
};

/**
 * For the login: this window has nothing to reopen while the calling screen
 * shows, so a later launch or login starts at the first tab rather than at
 * what the account that logged out had open.
 */
export const useNoWindowRestoration = () => {
  const { windowId } = useWindow();
  useEffect(() => {
    setWindowLink(windowId, null);
  }, [windowId]);
};

/**
 * For an item's own page: remembers it, as `useWindowRestoration` does, where
 * the page is a screen of its own pushed over its list (phones, and narrow
 * windows). In a split view's detail pane, the list beside it remembers the
 * item it opened instead, so the window comes back at that list.
 */
export const useItemRestoration = (target: ListTarget | undefined) => {
  const { windowId } = useWindow();
  const inDetailPane = useContext(DetailPaneContext);
  // Optional, unlike `useIsFocused`, for screens rendered outside a
  // navigator (as in tests).
  const navigation = useContext(NavigationContext);
  const link = target && getTargetUrl(target);
  useEffect(() => {
    if (!navigation || !link || inDetailPane) {
      return;
    }
    const remember = () => {
      if (navigation.isFocused()) {
        setWindowLink(windowId, link);
      }
    };
    remember();
    return navigation.addListener('focus', remember);
  }, [windowId, navigation, link, inDetailPane]);
};

/**
 * Names this window after what it shows while the calling screen is focused
 * (iPad, Mac and the Electron app): the Mac's Dock and Window menus,
 * iPadOS's App Exposé, and Windows' and Linux's Alt+Tab, taskbar and screen
 * readers name windows by it. In a detail pane it does nothing: the list
 * beside the pane names the window after the item it opened, since only the
 * list knows whether its tab is the one selected.
 */
export const useWindowTitle = (title: string | undefined) => {
  const { windowId } = useWindow();
  const inDetailPane = useContext(DetailPaneContext);
  // Optional, unlike `useIsFocused`, for screens rendered outside a
  // navigator (as in tests).
  const navigation = useContext(NavigationContext);
  useEffect(() => {
    // The Electron app's one window has no id.
    if ((!windowId && !isElectron()) || !navigation || !title || inDetailPane) {
      return;
    }
    const updateTitle = () => {
      if (navigation.isFocused()) {
        setWindowTitle(windowId, title);
      }
    };
    updateTitle();
    return navigation.addListener('focus', updateTitle);
  }, [windowId, navigation, title, inDetailPane]);
};
