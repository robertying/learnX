import { Platform } from 'react-native';
import * as Updates from 'expo-updates';
import type * as Localization from 'expo-localization';
import { kvStorage } from 'data/storage';
import {
  OTA_AWAY_MS,
  OTA_CHECK_INTERVAL_MS,
  fetchOtaUpdate,
  holdUpdateStart,
  resetOtaChecks,
  reloadOnLanguageChange,
  resetUpdateHolds,
  updateOnReturn,
} from 'services/ota';
import { RELOAD_LINKS_KEY, setWindowLink } from 'services/windows';

const available = () =>
  jest
    .mocked(Updates.checkForUpdateAsync)
    .mockResolvedValueOnce({ isAvailable: true } as Awaited<
      ReturnType<typeof Updates.checkForUpdateAsync>
    >);

beforeEach(() => {
  jest.replaceProperty(Updates, 'isEnabled', true);
  // The launch check was long enough ago for the next to be due.
  resetOtaChecks(0);
  resetUpdateHolds();
});

describe('fetchOtaUpdate', () => {
  it('downloads an available update', async () => {
    available();

    await fetchOtaUpdate();

    expect(Updates.fetchUpdateAsync).toHaveBeenCalledTimes(1);
    expect(Updates.reloadAsync).not.toHaveBeenCalled();
  });

  it('asks at most once an interval, counting from launch', async () => {
    jest.useFakeTimers({ now: 10 * OTA_CHECK_INTERVAL_MS });
    resetOtaChecks();

    await fetchOtaUpdate();
    expect(Updates.checkForUpdateAsync).not.toHaveBeenCalled();

    jest.advanceTimersByTime(OTA_CHECK_INTERVAL_MS);
    await Promise.all([fetchOtaUpdate(), fetchOtaUpdate()]);
    expect(Updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(OTA_CHECK_INTERVAL_MS - 1);
    await fetchOtaUpdate();
    expect(Updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
  });

  it('keeps running when the server cannot be reached', async () => {
    jest
      .mocked(Updates.checkForUpdateAsync)
      .mockRejectedValueOnce(new Error('offline'));

    await fetchOtaUpdate();

    expect(Updates.fetchUpdateAsync).not.toHaveBeenCalled();
  });

  it('asks again at the next call after a check or a download failed', async () => {
    jest
      .mocked(Updates.checkForUpdateAsync)
      .mockRejectedValueOnce(new Error('offline'));
    await fetchOtaUpdate();

    available();
    jest
      .mocked(Updates.fetchUpdateAsync)
      .mockRejectedValueOnce(new Error('connection lost'));
    await fetchOtaUpdate();
    expect(Updates.checkForUpdateAsync).toHaveBeenCalledTimes(2);

    available();
    await fetchOtaUpdate();
    expect(Updates.fetchUpdateAsync).toHaveBeenCalledTimes(2);

    // That one went through, so the next waits out the interval.
    await fetchOtaUpdate();
    expect(Updates.checkForUpdateAsync).toHaveBeenCalledTimes(3);
  });

  it('does nothing when updates are off (debug builds)', async () => {
    jest.replaceProperty(Updates, 'isEnabled', false);

    await fetchOtaUpdate();

    expect(Updates.checkForUpdateAsync).not.toHaveBeenCalled();
  });
});

describe('updateOnReturn', () => {
  it('checks for an update on return when none is waiting', async () => {
    available();

    await expect(updateOnReturn(OTA_AWAY_MS, false)).resolves.toBe(false);
    await Promise.resolve();

    expect(Updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
    expect(Updates.fetchUpdateAsync).toHaveBeenCalledTimes(1);
    expect(Updates.reloadAsync).not.toHaveBeenCalled();
  });

  it('keeps a waiting update for later after a short break, and checks for a newer one', async () => {
    await expect(updateOnReturn(OTA_AWAY_MS - 1000, true)).resolves.toBe(false);

    expect(Updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
    expect(Updates.reloadAsync).not.toHaveBeenCalled();
  });

  it('starts a downloaded update after a break, keeping what the window shows', async () => {
    setWindowLink(undefined, 'learnx://notice/n1');
    jest.mocked(Updates.reloadAsync).mockImplementationOnce(async () => {
      expect(JSON.parse(kvStorage.getItem(RELOAD_LINKS_KEY) as string)).toEqual(
        { '': 'learnx://notice/n1' },
      );
    });

    await expect(updateOnReturn(OTA_AWAY_MS, true)).resolves.toBe(true);

    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1);
    expect(Updates.checkForUpdateAsync).not.toHaveBeenCalled();
  });

  it('keeps a downloaded update for a later return while anything holds it', async () => {
    const letFirstGo = holdUpdateStart();
    const letSecondGo = holdUpdateStart();

    await expect(updateOnReturn(OTA_AWAY_MS, true)).resolves.toBe(false);
    letFirstGo();
    // Letting go twice doesn't let go of another's hold.
    letFirstGo();
    await expect(updateOnReturn(OTA_AWAY_MS, true)).resolves.toBe(false);
    expect(Updates.reloadAsync).not.toHaveBeenCalled();
    // A newer update is still asked for meanwhile.
    expect(Updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);

    letSecondGo();
    await expect(updateOnReturn(OTA_AWAY_MS, true)).resolves.toBe(true);
    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1);
  });

  it('carries on when the update cannot start, without keeping the links', async () => {
    jest
      .mocked(Updates.reloadAsync)
      .mockRejectedValueOnce(new Error('no update'));

    await expect(updateOnReturn(OTA_AWAY_MS, true)).resolves.toBe(false);
    expect(kvStorage.getItem(RELOAD_LINKS_KEY)).toBeNull();
  });

  it('does nothing when updates are off (debug builds)', async () => {
    jest.replaceProperty(Updates, 'isEnabled', false);

    await expect(updateOnReturn(OTA_AWAY_MS, true)).resolves.toBe(false);

    expect(Updates.checkForUpdateAsync).not.toHaveBeenCalled();
    expect(Updates.reloadAsync).not.toHaveBeenCalled();
  });
});

describe('reloadOnLanguageChange', () => {
  /** The system's language now; the JS started in English. */
  const systemLanguage = (languageTag: string) =>
    jest
      .spyOn(
        jest.requireMock<typeof Localization>('expo-localization'),
        'getLocales',
      )
      .mockReturnValue([{ languageTag }] as never as ReturnType<
        typeof Localization.getLocales
      >);

  beforeEach(() => {
    jest.replaceProperty(Platform, 'OS', 'android');
  });

  it('starts the JS again in the new language, each window where it was', async () => {
    systemLanguage('zh-CN');
    setWindowLink(undefined, 'learnx://notice/n1');

    await expect(reloadOnLanguageChange()).resolves.toBe(true);

    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1);
    expect(
      JSON.parse(kvStorage.getItem(RELOAD_LINKS_KEY) as string),
    ).toMatchObject({ '': 'learnx://notice/n1' });
  });

  it('leaves the app running in the language it has', async () => {
    systemLanguage('en-GB');
    await expect(reloadOnLanguageChange()).resolves.toBe(false);
    expect(Updates.reloadAsync).not.toHaveBeenCalled();
  });

  it('waits for a later return while a reload would lose something', async () => {
    systemLanguage('zh-CN');
    const letGo = holdUpdateStart();
    await expect(reloadOnLanguageChange()).resolves.toBe(false);
    expect(Updates.reloadAsync).not.toHaveBeenCalled();
    letGo();
    await expect(reloadOnLanguageChange()).resolves.toBe(true);
  });

  it('carries on in the old language when the reload fails', async () => {
    systemLanguage('zh-CN');
    jest.mocked(Updates.reloadAsync).mockRejectedValueOnce(new Error('no'));
    await expect(reloadOnLanguageChange()).resolves.toBe(false);
    expect(kvStorage.getItem(RELOAD_LINKS_KEY)).toBeNull();
  });

  // iOS and the Mac end the app to change its language, and the Electron
  // app's own language takes a restart it asks for itself.
  it('is only for Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    systemLanguage('zh-CN');
    await expect(reloadOnLanguageChange()).resolves.toBe(false);
    expect(Updates.reloadAsync).not.toHaveBeenCalled();
  });

  it('does nothing in a debug build, which has no reload', async () => {
    jest.replaceProperty(Updates, 'isEnabled', false);
    systemLanguage('zh-CN');
    await expect(reloadOnLanguageChange()).resolves.toBe(false);
  });
});
