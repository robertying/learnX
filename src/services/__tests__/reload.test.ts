import { Platform } from 'react-native';
import * as Updates from 'expo-updates';
import type * as Localization from 'expo-localization';
import { kvStorage } from 'data/storage';
import {
  holdReload,
  reloadJs,
  reloadOnLanguageChange,
  resetReloadHolds,
} from 'services/reload';
import { RELOAD_LINKS_KEY, setWindowLink } from 'services/windows';

beforeEach(() => {
  jest.replaceProperty(Updates, 'isEnabled', true);
  resetReloadHolds();
});

describe('reloadJs', () => {
  it('starts the JS again, keeping what each window shows', async () => {
    setWindowLink(undefined, 'learnx://notice/n1');
    jest.mocked(Updates.reloadAsync).mockImplementationOnce(async () => {
      expect(JSON.parse(kvStorage.getItem(RELOAD_LINKS_KEY) as string)).toEqual(
        { '': 'learnx://notice/n1' },
      );
    });

    await expect(reloadJs()).resolves.toBe(true);
  });

  it('carries on when the reload fails, without keeping the links', async () => {
    jest.mocked(Updates.reloadAsync).mockRejectedValueOnce(new Error('no'));

    await expect(reloadJs()).resolves.toBe(false);
    expect(kvStorage.getItem(RELOAD_LINKS_KEY)).toBeNull();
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
    const letGo = holdReload();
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
