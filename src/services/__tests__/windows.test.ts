import { DeviceEventEmitter, Linking } from 'react-native';
import { Windows } from 'modules/windows';
import { MenuBar } from 'modules/menubar';
import { kvStorage } from 'data/storage';
import {
  RELOAD_LINKS_KEY,
  canOpenWindows,
  followMacActivation,
  forgetWindowLinksForReload,
  isTargetWindow,
  keepWindowLinksForReload,
  openWindow,
  registerWindow,
  setWindowLink,
  setWindowTitle,
  resetLaunchLinks,
  takeLaunchLink,
  getTargetWindow,
} from 'services/windows';

jest.mock('modules/menubar', () => ({
  MenuBar: { isActive: jest.fn(async () => null) },
}));

const unregister: (() => void)[] = [];
const open = (id: string) => unregister.push(registerWindow(id));

afterEach(() => {
  unregister.splice(0).forEach(remove => remove());
  jest.mocked(Windows!.targetWindowId).mockReturnValue(null);
  jest.mocked(Windows!.supportsMultipleWindows).mockReturnValue(false);
});

describe('windows', () => {
  it('treats the app as one window when roots have no id', () => {
    expect(getTargetWindow()).toBeUndefined();
    expect(isTargetWindow(undefined)).toBe(true);
  });

  it("targets the key window when it's one of the app's roots", () => {
    open('a');
    open('b');
    jest.mocked(Windows!.targetWindowId).mockReturnValue('b');
    expect(getTargetWindow()).toBe('b');
    expect(isTargetWindow('a')).toBe(false);
    expect(isTargetWindow('b')).toBe(true);
  });

  it('falls back to the oldest window when UIKit names none of them', () => {
    open('a');
    open('b');
    jest.mocked(Windows!.targetWindowId).mockReturnValue('closed');
    expect(getTargetWindow()).toBe('a');
    jest.mocked(Windows!.targetWindowId).mockReturnValue(null);
    expect(getTargetWindow()).toBe('a');
  });

  it('forgets a window once its root unmounts', () => {
    open('a');
    const removeB = registerWindow('b');
    jest.mocked(Windows!.targetWindowId).mockReturnValue('b');
    removeB();
    expect(getTargetWindow()).toBe('a');
  });

  it('passes opening and restoring windows to the native module', () => {
    jest.mocked(Windows!.supportsMultipleWindows).mockReturnValue(true);
    expect(canOpenWindows()).toBe(true);
    openWindow('learnx://notice/n1');
    expect(Windows!.openWindow).toHaveBeenCalledWith('learnx://notice/n1');
    setWindowLink('a', 'learnx://today');
    expect(Windows!.setWindowLink).toHaveBeenCalledWith('a', 'learnx://today');
    setWindowTitle('a', 'Today');
    expect(Windows!.setWindowTitle).toHaveBeenCalledWith('a', 'Today');
  });

  it("keeps a window's place when its root registers again", () => {
    open('a');
    open('b');
    open('a');
    expect(getTargetWindow()).toBe('a');
  });

  it('ignores a window that fails to be named', async () => {
    jest.mocked(Windows!.setWindowTitle).mockRejectedValueOnce(new Error('no'));
    setWindowTitle('a', 'Today');
    await Promise.resolve();
    expect(Windows!.setWindowTitle).toHaveBeenCalledTimes(1);
  });

  it('ignores a window that fails to open', async () => {
    jest.mocked(Windows!.openWindow).mockRejectedValueOnce(new Error('no'));
    openWindow('learnx://notice/n1');
    await Promise.resolve();
    expect(Windows!.openWindow).toHaveBeenCalledTimes(1);
  });
});

describe('window links kept for a reload', () => {
  afterEach(() => forgetWindowLinksForReload());

  it('saves what each open window shows, and drops closed windows', () => {
    open('a');
    const removeB = registerWindow('b');
    setWindowLink('a', 'learnx://today');
    setWindowLink('b', 'learnx://notice/n1');
    removeB();
    keepWindowLinksForReload();
    expect(JSON.parse(kvStorage.getItem(RELOAD_LINKS_KEY) as string)).toEqual({
      a: 'learnx://today',
    });
  });

  it('saves the one window without an id (Android) as the empty id', () => {
    setWindowLink(undefined, 'learnx://assignment/a1');
    expect(Windows!.setWindowLink).toHaveBeenCalledWith(
      '',
      'learnx://assignment/a1',
    );
    keepWindowLinksForReload();
    expect(JSON.parse(kvStorage.getItem(RELOAD_LINKS_KEY) as string)).toEqual(
      expect.objectContaining({ '': 'learnx://assignment/a1' }),
    );
  });

  it('reopens nothing for a window that shows the login', () => {
    setWindowLink(undefined, 'learnx://assignment/a1');
    setWindowLink('a', 'learnx://today');
    setWindowLink(undefined, null);
    expect(Windows!.setWindowLink).toHaveBeenLastCalledWith('', null);
    keepWindowLinksForReload();
    expect(
      JSON.parse(kvStorage.getItem(RELOAD_LINKS_KEY) as string),
    ).not.toHaveProperty(['']);
  });

  it('forgets the links when the reload does not start', () => {
    keepWindowLinksForReload();
    forgetWindowLinksForReload();
    expect(kvStorage.getItem(RELOAD_LINKS_KEY)).toBeNull();
  });

  // A notification tap that brought the app back opens its item while the
  // reload it started is on its way.
  it('saves what a window shows until the reload starts', () => {
    setWindowLink(undefined, 'learnx://assignment');
    keepWindowLinksForReload();
    setWindowLink(undefined, 'learnx://notice/n1');
    expect(JSON.parse(kvStorage.getItem(RELOAD_LINKS_KEY) as string)).toEqual(
      expect.objectContaining({ '': 'learnx://notice/n1' }),
    );
  });

  it('saves nothing more once the reload did not start', () => {
    keepWindowLinksForReload();
    forgetWindowLinksForReload();
    setWindowLink(undefined, 'learnx://notice/n1');
    expect(kvStorage.getItem(RELOAD_LINKS_KEY)).toBeNull();
  });
});

describe('takeLaunchLink', () => {
  const none = () => false;

  beforeEach(() => {
    resetLaunchLinks();
    jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);
  });

  // The first call reads the saved links for the rest of the runtime.
  it('gives each window what it showed before a reload once, ahead of its own link, and deletes the saved links', async () => {
    kvStorage.setItem(
      RELOAD_LINKS_KEY,
      JSON.stringify({ a: 'learnx://today', '': 'learnx://courses' }),
    );
    const root = {};
    await expect(
      takeLaunchLink(
        { windowId: 'a', initialURL: 'learnx://notice/n1' },
        root,
        none,
      ),
    ).resolves.toEqual({ url: 'learnx://today', restored: true });
    expect(kvStorage.getItem(RELOAD_LINKS_KEY)).toBeNull();
    await expect(
      takeLaunchLink({ windowId: 'a' }, root, none),
    ).resolves.toBeNull();
    await expect(takeLaunchLink({}, {}, none)).resolves.toEqual({
      url: 'learnx://courses',
      restored: true,
    });
    await expect(
      takeLaunchLink({ windowId: 'b' }, {}, none),
    ).resolves.toBeNull();
  });

  it("gives a window's root its link once, and a new root of the same window again", async () => {
    const window = {
      windowId: 'a',
      initialURL: 'learnx://today',
      initialURLRestored: true,
    };
    const root = {};
    await expect(takeLaunchLink(window, root, none)).resolves.toEqual({
      url: 'learnx://today',
      restored: true,
    });
    await expect(takeLaunchLink(window, root, none)).resolves.toBeNull();
    await expect(takeLaunchLink(window, {}, none)).resolves.toEqual({
      url: 'learnx://today',
      restored: true,
    });
    expect(Linking.getInitialURL).not.toHaveBeenCalled();
  });

  it('puts a link that reached the window early ahead of the one it opened with', async () => {
    jest
      .mocked(Windows!.takeEarlyLink!)
      .mockReturnValueOnce('learnx://notice/n1');
    await expect(
      takeLaunchLink({ windowId: 'a', initialURL: 'learnx://today' }, {}, none),
    ).resolves.toEqual({ url: 'learnx://notice/n1', restored: false });
  });

  it('gives the one window the link that launched the app once, whichever root asks', async () => {
    jest.mocked(Linking.getInitialURL).mockResolvedValue('learnx://today');
    await expect(takeLaunchLink({}, {}, none)).resolves.toEqual({
      url: 'learnx://today',
      restored: false,
    });
    await expect(takeLaunchLink({}, {}, none)).resolves.toBeNull();
    expect(Linking.getInitialURL).toHaveBeenCalledTimes(1);
  });

  it('gives what Android restores, unless a link launched the app or something opened meanwhile', async () => {
    const restores = () =>
      jest
        .mocked(Windows!.takeRestoredLink!)
        .mockReturnValueOnce('learnx://notice/n1');

    restores();
    await expect(takeLaunchLink({}, {}, none)).resolves.toEqual({
      url: 'learnx://notice/n1',
      restored: true,
    });

    resetLaunchLinks();
    restores();
    await expect(takeLaunchLink({}, {}, () => true)).resolves.toBeNull();
    // On a later mount the window showed it a moment ago, whatever opened
    // earlier.
    restores();
    await expect(takeLaunchLink({}, {}, () => true)).resolves.toEqual({
      url: 'learnx://notice/n1',
      restored: true,
    });

    resetLaunchLinks();
    restores();
    jest.mocked(Linking.getInitialURL).mockResolvedValue('learnx://today');
    await expect(takeLaunchLink({}, {}, none)).resolves.toEqual({
      url: 'learnx://today',
      restored: false,
    });
  });

  it('carries on without the launch link when React Native cannot say', async () => {
    jest.mocked(Linking.getInitialURL).mockRejectedValue(new Error('no'));
    await expect(takeLaunchLink({}, {}, none)).resolves.toBeNull();
  });
});

describe('followMacActivation', () => {
  it("sends the Mac app leaving the front and coming back as React Native's app state event", () => {
    // AppState listens for it on the device event emitter.
    const emit = jest.spyOn(DeviceEventEmitter, 'emit');
    const remove = jest.fn();
    jest.mocked(Windows!.addListener).mockReturnValueOnce({ remove } as never);
    const stop = followMacActivation();
    const changed = jest.mocked(Windows!.addListener).mock
      .calls[0][1] as (event: { active: boolean }) => void;

    changed({ active: false });
    changed({ active: true });
    expect(emit.mock.calls).toEqual([
      ['appStateDidChange', { app_state: 'inactive' }],
      ['appStateDidChange', { app_state: 'active' }],
    ]);

    stop();
    expect(remove).toHaveBeenCalled();
  });

  it('starts out inactive when learnX opens behind another app', async () => {
    const emit = jest.spyOn(DeviceEventEmitter, 'emit');
    jest.mocked(MenuBar!.isActive).mockResolvedValueOnce(false);
    const stop = followMacActivation();
    await Promise.resolve();
    expect(emit.mock.calls).toEqual([
      ['appStateDidChange', { app_state: 'inactive' }],
    ]);
    stop();
  });

  it.each([true, null])(
    'stays as React Native starts when the answer is %p',
    async active => {
      const emit = jest.spyOn(DeviceEventEmitter, 'emit');
      jest.mocked(MenuBar!.isActive).mockResolvedValueOnce(active);
      followMacActivation()();
      await Promise.resolve();
      expect(emit).not.toHaveBeenCalled();
    },
  );
});
