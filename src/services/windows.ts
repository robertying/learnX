import { DeviceEventEmitter, Linking } from 'react-native';
import { create } from 'zustand';
import { Windows } from 'modules/windows';
import { MenuBar } from 'modules/menubar';
import { kvStorage } from 'data/storage';
import { isElectron } from 'helpers/platform';

/**
 * The app's windows on iPad and Mac. Each is its own React root on the one
 * JS runtime, so the stores and the query cache are shared, and each root
 * has its own navigation. A root learns its id from its props
 * (`hooks/useWindow`); elsewhere (iPhone before the native module, Android,
 * the Electron app) there's one window, with no id.
 *
 * What a window can do is for one of two windows:
 * - the target, for what the person does or opens: a link, a menu command,
 *   a notification or Spotlight tap, a toast;
 * - the primary, for what the app does once for all its windows: logging in
 *   again, background fetch, taking a shared file.
 */

/** The ids of the windows whose roots are mounted, oldest first. */
const useWindowsStore = create<{ ids: string[] }>(() => ({ ids: [] }));

/** Adds a window as its root mounts. Returns the call that removes it. */
export const registerWindow = (id: string) => {
  useWindowsStore.setState(({ ids }) => ({
    ids: ids.includes(id) ? ids : [...ids, id],
  }));
  return () => {
    shownLinks.delete(id);
    useWindowsStore.setState(({ ids }) => ({
      ids: ids.filter(other => other !== id),
    }));
  };
};

/** Whether any of the app's windows is open (its root mounted). */
export const hasOpenWindow = () => useWindowsStore.getState().ids.length > 0;

/** The window that does the app-wide work: the oldest one still open. */
export const usePrimaryWindow = () => useWindowsStore(state => state.ids[0]);

/**
 * The window that what the person does or opens is for: the one UIKit says
 * (`targetWindowId`) when it's one of the app's roots, else the oldest one.
 */
export const getTargetWindow = (): string | undefined => {
  const { ids } = useWindowsStore.getState();
  const target = Windows?.targetWindowId();
  return target && ids.includes(target) ? target : ids[0];
};

/** Whether an event is for the window `id`. With no id, it's the only one. */
export const isTargetWindow = (id: string | undefined) =>
  id === undefined || getTargetWindow() === id;

/** Whether "Open in New Window" can be offered: iPad and Mac. */
export const canOpenWindows = () => Windows?.supportsMultipleWindows() ?? false;

/** Opens a new window on a learnx:// link. */
export const openWindow = (link: string) => {
  void Windows?.openWindow(link).catch(() => {});
};

/**
 * The learnx:// link of what each window shows, by id (the empty string with
 * one window), for a reload of the JS (`keepWindowLinksForReload`).
 */
const shownLinks = new Map<string, string>();

/**
 * Whether the links are saved for a reload that is starting. The JS runs on
 * until the reload does, and what a window shows meanwhile is saved too:
 * coming back to the app starts the reload, and a notification or widget tap
 * that brought it back opens its item in that time.
 */
let reloadStarting = false;

/**
 * What the window `id` shows (a tab, and the item open in it): reopened after
 * a reload of the JS on every platform, and after the system ended the app in
 * the background by the window's own restoration: a scene's on iPhone, iPad
 * and Mac, the activity's saved state on Android (`takeRestoredLink`). Null
 * for a window with nothing to reopen: the login, where the last account's
 * item isn't the next login's to come back to.
 */
export const setWindowLink = (id: string | undefined, link: string | null) => {
  if (link === null) {
    shownLinks.delete(id ?? '');
  } else {
    shownLinks.set(id ?? '', link);
  }
  Windows?.setWindowLink(id ?? '', link);
  if (reloadStarting) {
    saveLinksForReload();
  }
};

/**
 * Android: the link the window showed when the system ended the app in the
 * background, once, on the launch where Android brings its task back. None
 * after the user swiped the app away, as there's no task to bring back.
 */
const takeRestoredLink = () => Windows?.takeRestoredLink?.() ?? null;

/**
 * The link delivered to a window before its root listened for links, once.
 * The Mac opens a window when a link brings learnX to the front without one,
 * and the link reaches that window a moment after it connects, as an event
 * its root isn't there to hear yet.
 */
const takeEarlyLink = (id: string) => Windows?.takeEarlyLink?.(id) ?? null;

/** Where the windows' links wait for the JS a reload starts. */
export const RELOAD_LINKS_KEY = 'reloadWindowLinks';

/**
 * Saves what every window shows, just before an over-the-air update reloads
 * the JS, so each window opens there again (`takeReloadLink`) rather than at
 * its first tab. A window's id outlives the reload; its native restoration
 * only runs when the system connects it again, which a reload doesn't.
 */
export const keepWindowLinksForReload = () => {
  reloadStarting = true;
  saveLinksForReload();
};

const saveLinksForReload = () => {
  kvStorage.setItem(
    RELOAD_LINKS_KEY,
    JSON.stringify(Object.fromEntries(shownLinks)),
  );
};

/** Drops the saved links, e.g. when the reload didn't start. */
export const forgetWindowLinksForReload = () => {
  reloadStarting = false;
  kvStorage.removeItem(RELOAD_LINKS_KEY);
};

let reloadLinks: Record<string, unknown> | null = null;

/**
 * The link the window `id` showed before the JS reloaded, once; undefined
 * after any other start. The saved links are read and deleted at the first
 * call, so a later launch never reopens them.
 */
const takeReloadLink = (id: string | undefined) => {
  if (!reloadLinks) {
    reloadLinks = {};
    try {
      const saved = kvStorage.getItem(RELOAD_LINKS_KEY);
      if (typeof saved === 'string') {
        kvStorage.removeItem(RELOAD_LINKS_KEY);
        const parsed: unknown = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          reloadLinks = parsed as Record<string, unknown>;
        }
      }
    } catch {}
  }
  const key = id ?? '';
  const link = reloadLinks[key];
  delete reloadLinks[key];
  return typeof link === 'string' ? link : undefined;
};

/** The link a window opens with (`takeLaunchLink`). */
export interface LaunchLink {
  url: string;
  /**
   * Whether the link only brings back what the window showed before, rather
   * than a page it was asked to open.
   */
  restored: boolean;
}

/**
 * The window roots that took their launch link. A window's link stays its
 * initial URL for as long as its root is mounted; it's opened once, not again
 * on a later mount of the main UI (e.g. after logging in again). By the
 * window's root (`useWindowRoot` in `hooks/useWindow`): a window that UIKit
 * disconnected in the background and connects again opens what it comes back
 * with. With one window and no id, the link that launched the app stays
 * React Native's initial URL for as long as the app runs, whichever root
 * asks.
 */
let launchLinkTaken = new WeakSet<object>();

/** For tests: as at launch. */
export const resetLaunchLinks = () => {
  shownLinks.clear();
  reloadLinks = null;
  launchLinkTaken = new WeakSet();
};

/** Stands for the one window with no id (`launchLinkTaken`). */
const ONLY_WINDOW = {};

/**
 * The link a window opens with as its main UI mounts, or null for none. The
 * first time for a window's `root`, in this order: what the window showed
 * before the JS reloaded (`takeReloadLink`), a link that reached it before
 * its root listened (`takeEarlyLink`), then the link it was opened with. A
 * later mount for the same root has none, except on Android, which also
 * makes the window anew while the app runs.
 *
 * `openedFromOutside` says whether a notification, widget row or the like
 * already opened something in this run, asked when the answer is needed.
 */
export const takeLaunchLink = async (
  window: {
    windowId?: string;
    initialURL?: string;
    initialURLRestored?: boolean;
  },
  root: object,
  openedFromOutside: () => boolean,
): Promise<LaunchLink | null> => {
  const { windowId } = window;
  const key = windowId ? root : ONLY_WINDOW;
  const first = !launchLinkTaken.has(key);
  launchLinkTaken.add(key);

  const reloaded = first ? takeReloadLink(windowId) : undefined;
  if (reloaded) {
    return { url: reloaded, restored: true };
  }
  if (windowId) {
    // A window of its own (iPhone, iPad, Mac) is told its link by the scene
    // delegate, and whether it only comes back to it: React Native only
    // knows the link that launched the app. A link that reached the window
    // after it connected, before its root listened, comes first.
    if (!first) {
      return null;
    }
    const early = takeEarlyLink(windowId);
    if (early) {
      return { url: early, restored: false };
    }
    return window.initialURL
      ? { url: window.initialURL, restored: window.initialURLRestored ?? false }
      : null;
  }
  // A link that launched the app comes before what Android restores, and so
  // does a notification already opened meanwhile. Android also makes the
  // window anew while the app runs (a new text or display size), which mounts
  // the main UI again on the same JS: the launch link is spent by then, and
  // the window showed what Android restores a moment ago, whatever was
  // opened earlier.
  const url = first ? await Linking.getInitialURL().catch(() => null) : null;
  const restored = takeRestoredLink();
  if (url) {
    return { url, restored: false };
  }
  return restored && !(first && openedFromOutside())
    ? { url: restored, restored: true }
    : null;
};

/**
 * Names a window after what it shows: the window `id` on iPad and Mac, or
 * the Electron app's one window through the page's title, which its main
 * process shows as "<title> - learnX" (electron/main.ts).
 */
export const setWindowTitle = (id: string | undefined, title: string) => {
  if (isElectron()) {
    document.title = title;
  } else if (id) {
    void Windows?.setWindowTitle(id, title).catch(() => {});
  }
};

/**
 * Makes React Native's `AppState` turn inactive when another app comes to the
 * front of the Mac, and active when learnX is back, as it does on iPhone and
 * iPad. UIKit keeps a Mac app active either way, so what's checked again on
 * return (a permission changed in System Settings, a login gone stale) never
 * was. Sent as React Native's own app state event, which the native module
 * also sends; it skips a state it already reported. Returns the call that
 * stops it.
 */
export const followMacActivation = () => {
  const send = (active: boolean) =>
    DeviceEventEmitter.emit('appStateDidChange', {
      app_state: active ? 'active' : 'inactive',
    });
  const subscription = Windows?.addListener('onActiveChange', ({ active }) =>
    send(active),
  );
  // React Native starts out active, also when learnX opens behind another
  // app or as a login item, where nothing says it isn't in front until it
  // has come there once. The answer comes after any change sent before it.
  MenuBar?.isActive()
    .then(active => {
      if (active === false) {
        send(false);
      }
    })
    .catch(() => {});
  return () => subscription?.remove();
};
