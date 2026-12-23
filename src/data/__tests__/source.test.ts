import { AppState, Platform } from 'react-native';
import CookieManager from '@preeternal/react-native-cookie-manager';
import { FailReason } from '@robertying/thu-learn-lib';
import * as SecureStore from 'expo-secure-store';
import { getAuth, initialAuth, useAuthStore } from 'data/auth';
import {
  REFUSED_LOGIN_RETRY_MS,
  getCredentials,
  noteSavedLoginRefused,
  noteSavedLoginUnrecognized,
  getSavedLoginRefusal,
  useCredentialsStore,
} from 'data/credentials';
import {
  defaultMockNetworkConfig,
  mockSource,
  setMockNetworkConfig,
} from 'data/mockSource';
import { watchLoginFailures } from 'data/loginFailures';
import {
  clearSessionCookies,
  dataSource,
  endSession,
  ensureSession,
  loginWithFingerPrint,
  areServerWritesBlocked,
} from 'data/source';
import { setServerWritesAllowed } from 'helpers/serverWrites';

jest.mock('@preeternal/react-native-cookie-manager', () => ({
  get: jest.fn(() => Promise.resolve({})),
  clearByName: jest.fn(),
  setFromResponse: jest.fn(),
  flush: jest.fn(),
  clearAllStores: jest.fn(() => Promise.resolve(true)),
}));
const logLoginFailed = jest.fn();
const mockEnsureSession = jest.fn(() => Promise.resolve());
// The helper's session token, which a login changes.
const mockToken = { current: 'token' };
const mockLogin = jest.fn<Promise<void>, [credential?: unknown]>(() =>
  Promise.resolve(),
);
const mockMarkNotificationRead = jest.fn<Promise<void>, [unknown]>(() =>
  Promise.resolve(),
);
type HelperConfig = {
  provider: () => unknown;
  clearLoginCookies: () => Promise<void>;
  cookieHeader: (url: string) => Promise<string | undefined> | undefined;
};
const mockSubmitHomework = jest.fn<
  Promise<void>,
  [string, { onProgress?: (progress: number) => void }]
>(() => Promise.resolve());
jest.mock('@robertying/thu-learn-lib', () => ({
  ...jest.requireActual('@robertying/thu-learn-lib'),
  Learn2018Helper: class Helper {
    // Kept on the class: the helper is made when data/source loads, before
    // this file's variables exist.
    static config: HelperConfig;
    constructor(config: HelperConfig) {
      Helper.config = config;
    }
    getCSRFToken = () => mockToken.current;
    login = (credential?: unknown) => mockLogin(credential);
    ensureSession = () => mockEnsureSession();
    // These call this file's consts only once a test runs.
    markNotificationRead = (notification: unknown) =>
      mockMarkNotificationRead(notification);
    submitHomework = (...args: Parameters<typeof mockSubmitHomework>) =>
      mockSubmitHomework(...args);
  },
}));

const helperConfig = () =>
  jest.requireMock<{ Learn2018Helper: { config: HelperConfig } }>(
    '@robertying/thu-learn-lib',
  ).Learn2018Helper.config;

const submit = () =>
  dataSource.submitAssignment('homework-id', { content: 'content' });

// No emulated round trips: a test would wait out each one's random time.
beforeEach(() =>
  setMockNetworkConfig({ ...defaultMockNetworkConfig, latency: 'none' }),
);

describe('submitAssignment', () => {
  beforeEach(() => setServerWritesAllowed(true));
  afterEach(() => setServerWritesAllowed(false));

  it('is blocked in debug builds until server writes are allowed', async () => {
    setServerWritesAllowed(false);
    await expect(submit()).rejects.toThrow('Allow Server Writes');
    expect(mockSubmitHomework).not.toHaveBeenCalled();
  });

  it('submits through thu-learn-lib, with the file as React Native uploads it', async () => {
    await dataSource.submitAssignment('homework-id', {
      content: '<p>answer</p>',
      attachment: { uri: 'file:///tmp/answer.pdf', name: 'Answer.pdf' },
      remove: true,
    });
    expect(mockSubmitHomework).toHaveBeenCalledWith('homework-id', {
      content: '<p>answer</p>',
      attachment: {
        filename: 'Answer.pdf',
        content: { uri: 'file:///tmp/answer.pdf', type: 'application/pdf' },
      },
      removeAttachment: true,
      onProgress: undefined,
    });
  });

  it('sends a file of unknown type as bytes, and nothing without one', async () => {
    await dataSource.submitAssignment('homework-id', {
      attachment: { uri: 'file:///tmp/answer', name: 'answer' },
    });
    await submit();
    expect(mockSubmitHomework.mock.calls.map(([, options]) => options)).toEqual(
      [
        expect.objectContaining({
          attachment: {
            filename: 'answer',
            content: {
              uri: 'file:///tmp/answer',
              type: 'application/octet-stream',
            },
          },
          removeAttachment: false,
        }),
        expect.objectContaining({ attachment: undefined }),
      ],
    );
  });

  it('passes on what thu-learn-lib rejects with', async () => {
    const failure = { reason: FailReason.OPERATION_FAILED };
    mockSubmitHomework.mockRejectedValueOnce(failure);
    await expect(submit()).rejects.toBe(failure);
  });

  it("sends the file's bytes in the Electron app, without progress", async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    jest.doMock('expo-file-system', () => ({
      File: class {
        constructor(readonly uri: string) {}
        bytes = async () => new Uint8Array([1, 2, 3]);
      },
    }));
    const onProgress = jest.fn();
    await dataSource.submitAssignment('homework-id', {
      attachment: { uri: 'file:///c/picked/a/Answer.pdf', name: 'Answer.pdf' },
      onProgress,
    });
    const [, options] = mockSubmitHomework.mock.calls[0] as unknown as [
      string,
      { attachment: { content: Blob }; onProgress?: unknown },
    ];
    expect(options.attachment.content).toBeInstanceOf(Blob);
    expect(options.attachment.content.type).toBe('application/pdf');
    expect(options.attachment.content.size).toBe(3);
    expect(options.onProgress).toBeUndefined();
    jest.dontMock('expo-file-system');
  });

  it('reports upload progress rounded to two decimals', async () => {
    const onProgress = jest.fn();
    await dataSource.submitAssignment('homework-id', {
      content: 'a',
      onProgress,
    });
    mockSubmitHomework.mock.calls[0][1].onProgress?.(1 / 3);
    expect(onProgress).toHaveBeenCalledWith(0.33);
  });
});

describe('markNoticeRead', () => {
  const url =
    'https://learn.tsinghua.edu.cn/f/wlxt/kcgg/wlkc_ggb/student/beforeViewXs?wlkcid=c&id=n';

  beforeEach(() => mockMarkNotificationRead.mockClear());

  it("loads a Web Learning notice page through thu-learn-lib's session", async () => {
    await dataSource.markNoticeRead(url);
    expect(mockMarkNotificationRead).toHaveBeenCalledWith({ url });
  });

  it('does not load a page outside Web Learning', async () => {
    await dataSource.markNoticeRead('https://example.com/notice');
    expect(mockMarkNotificationRead).not.toHaveBeenCalled();
  });
});

describe('picking the server', () => {
  const credentials = (username: string) =>
    useCredentialsStore.setState({
      credentials: {
        username,
        password: 'password',
        fingerPrint: 'fp',
        fingerGenPrint: 'g',
        fingerGenPrint3: 'g3',
      },
    });

  afterEach(() => {
    useCredentialsStore.setState({ credentials: null });
    endSession();
  });

  it('keeps to the server a login started with, whatever login is saved', async () => {
    credentials('2020000000');
    const login = jest.spyOn(mockSource, 'login');
    await loginWithFingerPrint({ username: 'mock-user', password: 'p' });
    expect(login).toHaveBeenCalled();
    // The mock login isn't saved yet; the session is still the mock one's.
    expect(dataSource.getCSRFToken()).toBe(mockSource.getCSRFToken());
    expect(areServerWritesBlocked()).toBe(false);

    // After logout, the saved login decides again.
    endSession();
    expect(dataSource.getCSRFToken()).toBe('token');
    login.mockRestore();
  });

  it('talks to the emulated server while a mock account is logged in', async () => {
    credentials('mock-user');
    const login = jest.spyOn(mockSource, 'login');
    expect(dataSource.getCSRFToken()).toBe(mockSource.getCSRFToken());
    expect(areServerWritesBlocked()).toBe(false);

    await loginWithFingerPrint();
    expect(login).toHaveBeenCalled();
    expect(mockLogin).not.toHaveBeenCalled();
    expect(CookieManager.get).not.toHaveBeenCalled();
    login.mockRestore();
  });

  it('talks to Web Learning otherwise, keeping writes back in debug builds', () => {
    credentials('2020000000');
    expect(dataSource.getCSRFToken()).toBe('token');
    expect(areServerWritesBlocked()).toBe(true);
    setServerWritesAllowed(true);
    expect(areServerWritesBlocked()).toBe(false);
    setServerWritesAllowed(false);
  });

  it('picks by the account a new login names, not the stored one', async () => {
    credentials('mock-user');
    const credential = { username: '2020000000', password: 'p' };
    await loginWithFingerPrint(credential);
    expect(mockLogin).toHaveBeenCalledWith(credential);
  });

  it("has thu-learn-lib clear the SSO page's id.tsinghua.edu.cn cookies from both iOS stores", async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    jest
      .mocked(CookieManager.get)
      .mockImplementation((_url, options) =>
        Promise.resolve(
          (options as unknown as { iosCookieStore?: string })
            ?.iosCookieStore === 'webKit'
            ? ({ JSESSIONID: {}, singleLogin: {} } as never)
            : ({ JSESSIONID: {} } as never),
        ),
      );
    await helperConfig().clearLoginCookies();
    const cleared = jest
      .mocked(CookieManager.clearByName)
      .mock.calls.map(([, name, options]) => [
        name,
        (options as unknown as { iosCookieStore: string }).iosCookieStore,
      ]);
    expect(cleared).toEqual(
      expect.arrayContaining([
        ['JSESSIONID', 'foundation'],
        ['JSESSIONID', 'webKit'],
        ['singleLogin', 'webKit'],
      ]),
    );
    expect(cleared).toHaveLength(3);
    jest
      .mocked(CookieManager.get)
      .mockImplementation(() => Promise.resolve({}));
  });

  it('goes on with the login when WebKit does not answer on iOS, but not without Foundation’s store', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const failing = { store: 'webKit' };
    jest
      .mocked(CookieManager.get)
      .mockImplementation((_url, options) =>
        (options as unknown as { iosCookieStore?: string }).iosCookieStore ===
        failing.store
          ? Promise.reject(new Error('no answer'))
          : Promise.resolve({ JSESSIONID: {} } as never),
      );
    await helperConfig().clearLoginCookies();
    expect(CookieManager.clearByName).toHaveBeenCalledWith(
      'https://id.tsinghua.edu.cn',
      'JSESSIONID',
      { iosCookieStore: 'foundation' },
    );
    failing.store = 'foundation';
    await expect(helperConfig().clearLoginCookies()).rejects.toThrow(
      'no answer',
    );
    jest
      .mocked(CookieManager.get)
      .mockImplementation(() => Promise.resolve({}));
  });

  it('empties the SSO cookies by hand on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest
      .mocked(CookieManager.get)
      .mockResolvedValueOnce({ singleLogin: {} } as never);
    await helperConfig().clearLoginCookies();
    expect(CookieManager.setFromResponse).toHaveBeenCalledWith(
      'https://id.tsinghua.edu.cn',
      'JSESSIONID=; path=/; HttpOnly',
    );
    expect(CookieManager.setFromResponse).toHaveBeenCalledWith(
      'https://id.tsinghua.edu.cn',
      'singleLogin=; path=/; HttpOnly',
    );
    expect(CookieManager.flush).toHaveBeenCalled();
  });

  it.each(['ios', 'android', 'web'] as const)(
    'has cleared them all on %s by the time it is over',
    async os => {
      jest.replaceProperty(Platform, 'OS', os);
      jest
        .mocked(CookieManager.get)
        .mockImplementation(() =>
          Promise.resolve({ JSESSIONID: {}, singleLogin: {} } as never),
        );
      let started = 0;
      let done = 0;
      const later = async () => {
        started += 1;
        await new Promise(resolve => setTimeout(resolve, 0));
        done += 1;
        return true;
      };
      jest.mocked(CookieManager.clearByName).mockImplementation(later);
      jest.mocked(CookieManager.setFromResponse).mockImplementation(later);
      // Android saves the emptied cookies once each is set.
      let unsetAtSave = 0;
      jest.mocked(CookieManager.flush).mockImplementation((() => {
        unsetAtSave = started - done;
        return later();
      }) as never);
      await helperConfig().clearLoginCookies();
      expect(started).toBeGreaterThan(1);
      expect(done).toBe(started);
      expect(unsetAtSave).toBe(0);
      jest
        .mocked(CookieManager.get)
        .mockImplementation(() => Promise.resolve({}));
      jest.mocked(CookieManager.clearByName).mockReset();
      jest.mocked(CookieManager.setFromResponse).mockReset();
      jest.mocked(CookieManager.flush).mockReset();
    },
  );

  it("removes the SSO cookies from the Electron app's session", async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    jest
      .mocked(CookieManager.get)
      .mockResolvedValueOnce({ JSESSIONID: {}, singleLogin: {} } as never);
    await helperConfig().clearLoginCookies();
    expect(
      jest.mocked(CookieManager.clearByName).mock.calls.map(call => call[1]),
    ).toEqual(['JSESSIONID', 'singleLogin']);
    expect(CookieManager.setFromResponse).not.toHaveBeenCalled();
  });

  it('clears every cookie in every store on logout', async () => {
    await clearSessionCookies();
    expect(CookieManager.clearAllStores).toHaveBeenCalledTimes(1);
  });

  it('loads the saved login before making sure of a session', async () => {
    await ensureSession();
    expect(mockEnsureSession).toHaveBeenCalledTimes(1);
  });

  it("hands thu-learn-lib the saved login, blanks for what's missing", () => {
    const provider = helperConfig().provider;
    expect(provider()).toEqual({
      username: undefined,
      password: undefined,
      fingerPrint: '',
      fingerGenPrint: '',
      fingerGenPrint3: '',
    });
    credentials('2020000000');
    expect(provider()).toEqual({
      username: '2020000000',
      password: 'password',
      fingerPrint: 'fp',
      fingerGenPrint: 'g',
      fingerGenPrint3: 'g3',
    });
  });

  it('gives downloads the Web Learning cookies on Android only', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    expect(helperConfig().cookieHeader('https://learn.tsinghua.edu.cn/a')).toBe(
      undefined,
    );
    jest.replaceProperty(Platform, 'OS', 'android');
    jest.mocked(CookieManager.get).mockResolvedValueOnce({
      a: { name: 'JSESSIONID', value: 'session' },
      b: { name: 'XSRF-TOKEN', value: 'token' },
    } as never);
    await expect(
      helperConfig().cookieHeader('https://learn.tsinghua.edu.cn/a'),
    ).resolves.toBe('JSESSIONID=session; XSRF-TOKEN=token');
    expect(CookieManager.get).toHaveBeenCalledWith(
      'https://learn.tsinghua.edu.cn',
    );
  });
});

describe('failed requests', () => {
  beforeEach(() => {
    useCredentialsStore.setState({
      credentials: {
        username: 'mock-user',
        password: 'p',
        fingerPrint: 'fp',
        fingerGenPrint: '',
        fingerGenPrint3: '',
      },
    });
    useAuthStore.setState({ ...initialAuth, loggedIn: true });
  });
  afterEach(() => {
    useCredentialsStore.setState({ credentials: null });
    useAuthStore.setState(initialAuth);
    jest.restoreAllMocks();
  });

  it('end the session when any call finds the password was turned down', async () => {
    const error = { reason: FailReason.BAD_CREDENTIAL };
    jest.spyOn(mockSource, 'addToFavorites').mockRejectedValue(error);

    await expect(
      dataSource.addToFavorites('notification' as never, 'n1'),
    ).rejects.toBe(error);
    expect(getAuth()).toMatchObject({
      loggedIn: false,
      failure: 'badCredential',
    });
  });

  it('leave the session alone for other errors and pass results through', async () => {
    jest
      .spyOn(mockSource, 'removeFromFavorites')
      .mockRejectedValue({ reason: FailReason.UNEXPECTED_STATUS });
    await expect(dataSource.removeFromFavorites('n1')).rejects.toMatchObject({
      reason: FailReason.UNEXPECTED_STATUS,
    });
    expect(getAuth().loggedIn).toBe(true);
    expect(dataSource.getCSRFToken()).toBe(mockSource.getCSRFToken());
  });
});

describe('the session token', () => {
  beforeEach(() => {
    useCredentialsStore.setState({
      credentials: {
        username: '2020000000',
        password: 'p',
        fingerPrint: 'fp',
        fingerGenPrint: '',
        fingerGenPrint3: '',
      },
    });
  });
  afterEach(() => {
    useCredentialsStore.setState({ credentials: null });
    useAuthStore.setState(initialAuth);
    endSession();
  });

  it('is noted once a login settles, failed or not', async () => {
    await loginWithFingerPrint();
    expect(getAuth().sessionToken).toBe('token');

    useAuthStore.setState(initialAuth);
    mockLogin.mockRejectedValueOnce(new Error('offline'));
    await expect(loginWithFingerPrint()).rejects.toThrow('offline');
    expect(getAuth().sessionToken).toBe('token');
  });

  it("is noted after every call, catching thu-learn-lib's own logins", async () => {
    await dataSource.ensureSession();
    expect(getAuth().sessionToken).toBe('token');

    useAuthStore.setState(initialAuth);
    mockMarkNotificationRead.mockRejectedValueOnce(new Error('offline'));
    await expect(
      dataSource.markNoticeRead('https://learn.tsinghua.edu.cn/n'),
    ).rejects.toThrow('offline');
    expect(getAuth().sessionToken).toBe('token');
  });
});

describe('a refused saved login', () => {
  const saved = {
    username: '2020000000',
    password: 'p',
    fingerPrint: 'fp',
    fingerGenPrint: '',
    fingerGenPrint3: '',
  };
  const badCredential = { reason: FailReason.BAD_CREDENTIAL };
  const provider = () => helperConfig().provider();
  const settle = () => new Promise<void>(resolve => setImmediate(resolve));
  /** What the provider throws, if anything. */
  const thrownBy = (run: () => unknown) => {
    try {
      run();
    } catch (e) {
      return e;
    }
    return undefined;
  };

  beforeEach(() => {
    jest.useFakeTimers({ now: 1_000, doNotFake: ['setImmediate'] });
    (AppState as { currentState: string }).currentState = 'active';
    useCredentialsStore.setState({ credentials: saved });
  });
  afterEach(() => {
    mockToken.current = 'token';
    useCredentialsStore.setState({ credentials: null });
    useAuthStore.setState(initialAuth);
    endSession();
  });

  it('is remembered when the server turns it down, from a login or any call', async () => {
    mockLogin.mockRejectedValueOnce(badCredential);
    await expect(loginWithFingerPrint()).rejects.toBe(badCredential);
    await settle();
    expect(getSavedLoginRefusal()).toEqual({
      failure: 'badCredential',
      at: 1_000,
    });

    useCredentialsStore.setState({ credentials: saved });
    mockEnsureSession.mockRejectedValueOnce({
      reason: FailReason.DEVICE_NOT_TRUSTED,
    });
    await expect(dataSource.ensureSession()).rejects.toBeDefined();
    await settle();
    expect(getSavedLoginRefusal()?.failure).toBe('untrustedDevice');
  });

  it("keeps its time while thu-learn-lib rejects with the server's answer again", async () => {
    // thu-learn-lib remembers the refusal, and rejects the logins it would
    // start by itself with the same error.
    const refusal = { reason: FailReason.BAD_CREDENTIAL, extra: 'wrong' };
    mockEnsureSession.mockRejectedValue(refusal);
    await expect(dataSource.ensureSession()).rejects.toBe(refusal);
    await settle();
    jest.setSystemTime(5_000);
    await expect(dataSource.ensureSession()).rejects.toBe(refusal);
    await settle();
    expect(getSavedLoginRefusal()?.at).toBe(1_000);

    // What the server answers to a later login counts from then.
    mockEnsureSession.mockRejectedValue({ ...refusal });
    await expect(dataSource.ensureSession()).rejects.toBeDefined();
    await settle();
    expect(getSavedLoginRefusal()?.at).toBe(5_000);
    mockEnsureSession.mockImplementation(() => Promise.resolve());
  });

  it("isn't remembered for a typed login, another error or a mock session", async () => {
    mockLogin.mockRejectedValueOnce(badCredential);
    await expect(loginWithFingerPrint(saved)).rejects.toBe(badCredential);
    mockEnsureSession.mockRejectedValueOnce({
      reason: FailReason.NETWORK_ERROR,
    });
    await expect(dataSource.ensureSession()).rejects.toBeDefined();

    endSession();
    useCredentialsStore.setState({
      credentials: { ...saved, username: 'mock-user' },
    });
    jest
      .spyOn(mockSource, 'ensureSession')
      .mockRejectedValueOnce(badCredential);
    await expect(dataSource.ensureSession()).rejects.toBe(badCredential);
    await settle();
    expect(getSavedLoginRefusal()).toBeUndefined();
  });

  it('is what every login with it rejects with, without asking the server', async () => {
    await noteSavedLoginRefused('untrustedDevice');
    const error = thrownBy(provider);
    expect(error).toMatchObject({ reason: FailReason.DEVICE_NOT_TRUSTED });

    // Rejecting with it doesn't start its wait over.
    jest.setSystemTime(5_000);
    mockEnsureSession.mockRejectedValueOnce(error as never);
    await expect(dataSource.ensureSession()).rejects.toBe(error);
    await settle();
    expect(getSavedLoginRefusal()?.at).toBe(1_000);
  });

  it('is tried once more a day later, in the foreground only', async () => {
    await noteSavedLoginRefused('badCredential');
    jest.setSystemTime(1_000 + REFUSED_LOGIN_RETRY_MS);
    (AppState as { currentState: string }).currentState = 'background';
    expect(thrownBy(provider)).toMatchObject({
      reason: FailReason.BAD_CREDENTIAL,
    });
    (AppState as { currentState: string }).currentState = 'active';
    expect(provider()).toMatchObject({ username: saved.username });
  });

  it('is forgotten once a login goes through', async () => {
    await noteSavedLoginRefused('badCredential');
    mockLogin.mockImplementationOnce(async () => {
      mockToken.current = 'new token';
    });
    await loginWithFingerPrint();
    await settle();
    expect(getSavedLoginRefusal()).toBeUndefined();

    // A call whose session was still good says nothing about the password.
    await noteSavedLoginRefused('badCredential');
    await dataSource.ensureSession();
    await settle();
    expect(getSavedLoginRefusal()).toBeDefined();

    mockEnsureSession.mockImplementationOnce(async () => {
      mockToken.current = 'newer token';
    });
    await dataSource.ensureSession();
    await settle();
    expect(getSavedLoginRefusal()).toBeUndefined();
  });

  it('is left for the caller to replace when a typed login goes through', async () => {
    await noteSavedLoginRefused('badCredential');
    jest.mocked(SecureStore.setItemAsync).mockClear();
    mockLogin.mockImplementationOnce(async () => {
      mockToken.current = 'new token';
    });
    await loginWithFingerPrint({ ...saved, password: 'new' });
    await settle();
    // The saved login isn't written again, so it can't land after the save
    // of the typed one.
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
    expect(getSavedLoginRefusal()).toBeDefined();
  });
});

beforeEach(() => watchLoginFailures(logLoginFailed));

describe('an unrecognized answer to the saved login', () => {
  const saved = {
    username: '2020000000',
    password: 'p',
    fingerPrint: 'fp',
    fingerGenPrint: '',
    fingerGenPrint3: '',
  };
  const HALF_HOUR = 30 * 60 * 1000;
  const unrecognized = () => ({ reason: FailReason.UNEXPECTED_ID_RESPONSE });
  const provider = () => helperConfig().provider();
  const settle = () => new Promise<void>(resolve => setImmediate(resolve));

  beforeEach(() => {
    jest.useFakeTimers({ now: 1_000, doNotFake: ['setImmediate'] });
    (AppState as { currentState: string }).currentState = 'active';
    useCredentialsStore.setState({ credentials: saved });
  });
  afterEach(() => {
    mockToken.current = 'token';
    useCredentialsStore.setState({ credentials: null });
    useAuthStore.setState(initialAuth);
    endSession();
  });

  it('is counted each time the server gives it, from a login or any call', async () => {
    mockLogin.mockRejectedValueOnce(unrecognized());
    await expect(loginWithFingerPrint()).rejects.toBeDefined();
    await settle();
    expect(getCredentials()?.unrecognized).toEqual({ at: 1_000, count: 1 });

    jest.setSystemTime(5_000);
    mockEnsureSession.mockRejectedValueOnce(unrecognized());
    await expect(dataSource.ensureSession()).rejects.toBeDefined();
    await settle();
    expect(getCredentials()?.unrecognized).toEqual({ at: 5_000, count: 2 });
  });

  it("isn't counted for a typed login", async () => {
    mockLogin.mockRejectedValueOnce(unrecognized());
    await expect(loginWithFingerPrint(saved)).rejects.toBeDefined();
    await settle();
    expect(getCredentials()?.unrecognized).toBeUndefined();
  });

  it('keeps the password from a login thu-learn-lib starts by itself until the wait is over, in front or not', async () => {
    await noteSavedLoginUnrecognized();
    jest.setSystemTime(1_000 + HALF_HOUR - 1);
    let error: unknown;
    try {
      provider();
    } catch (e) {
      error = e;
    }
    expect(error).toMatchObject({ reason: FailReason.UNEXPECTED_ID_RESPONSE });

    // Rejecting with it isn't another answer from the server.
    mockEnsureSession.mockRejectedValueOnce(error as never);
    await expect(dataSource.ensureSession()).rejects.toBe(error);
    await settle();
    expect(getCredentials()?.unrecognized).toEqual({ at: 1_000, count: 1 });
    await expect(ensureSession()).resolves.toBeUndefined();
    mockEnsureSession.mockRejectedValueOnce(error as never);
    await expect(ensureSession()).rejects.toBe(error);
    expect(logLoginFailed).not.toHaveBeenCalled();

    jest.setSystemTime(1_000 + HALF_HOUR);
    expect(provider()).toMatchObject({ username: saved.username });
  });

  it('is asked again at once by a login the app asks for', async () => {
    await noteSavedLoginUnrecognized();
    let given: unknown;
    mockLogin.mockImplementationOnce(async () => {
      given = provider();
    });
    await loginWithFingerPrint();
    expect(given).toMatchObject({ username: saved.username });
    // Only for that login.
    expect(provider).toThrow(
      expect.objectContaining({ reason: FailReason.UNEXPECTED_ID_RESPONSE }),
    );
  });

  it('is forgotten once a login goes through', async () => {
    await noteSavedLoginUnrecognized();
    mockLogin.mockImplementationOnce(async () => {
      mockToken.current = 'new token';
    });
    await loginWithFingerPrint();
    await settle();
    expect(getCredentials()?.unrecognized).toBeUndefined();
  });
});

describe('ensureSession', () => {
  afterEach(() => {
    useCredentialsStore.setState({ credentials: null });
    endSession();
  });

  it('counts a login the server did not let through, by its account', async () => {
    useCredentialsStore.setState({
      credentials: {
        username: '2020000000',
        password: 'p',
        fingerPrint: 'fp',
        fingerGenPrint: '',
        fingerGenPrint3: '',
      },
    });
    const error = { reason: FailReason.ERROR_ROAMING, extra: { status: 403 } };
    mockEnsureSession.mockRejectedValueOnce(error);
    await expect(ensureSession()).rejects.toBe(error);
    expect(logLoginFailed).toHaveBeenCalledWith(error, '2020000000', 'saved');
  });
});

it("isn't taken for a promise, having no then", async () => {
  await expect(Promise.resolve(dataSource)).resolves.toBe(dataSource);
});
