import { FailReason } from '@robertying/thu-learn-lib';
import { getAuth, initialAuth, requestRelogin, useAuthStore } from 'data/auth';
import {
  getCredentials,
  saveCredentials,
  useCredentialsStore,
} from 'data/credentials';
import { getDataOwner, setDataOwner } from 'data/dataOwner';
import { login, loginWithOfflineMode, logout } from 'data/login';
import { mockUserData } from 'data/mock';
import {
  defaultMockNetworkConfig,
  setMockNetworkConfig,
} from 'data/mockSource';
import { getUserData, resetUserData, setArchived } from 'data/userData';
// The fixture helpers/env is mocked with (jest/setup.ts), typed as strings.
import env from 'test-utils/mocks/env';
import { MOCK_FINGER_PRINT } from 'helpers/mock';
import { clearSurfaces } from 'services/surfaces';
import {
  clearSessionCookies,
  dataSource,
  loginWithFingerPrint,
} from 'data/source';
import { queryClient } from 'data/queryClient';
import { openNotice } from 'data/serverActions';
import { REMEMBERED, watchLoginFailures } from 'data/loginFailures';
import { userQuery } from 'data/queries';

const logLoginFailed = jest.fn();
jest.mock('data/source', () => ({
  dataSource: require('data/mockSource').mockSource,
  loginWithFingerPrint: jest.fn(async () => {}),
  clearSessionCookies: jest.fn(async () => {}),
  endSession: jest.fn(),
  areServerWritesBlocked: () => false,
}));
// One attempt, without the backoff.
jest.mock('services/surfaces', () => ({
  clearSurfaces: jest.fn(async () => {}),
}));
jest.mock('services/files/downloads', () => ({
  removeFileDir: jest.fn(async () => {}),
}));
let mockShouldRetry: ((error: unknown) => boolean) | undefined;
jest.mock('helpers/retry', () => ({
  retry: (
    fn: () => Promise<unknown>,
    options?: { shouldRetry?: (error: unknown) => boolean },
  ) => {
    mockShouldRetry = options?.shouldRetry;
    return fn();
  },
}));

const sso = {
  username: 'student',
  password: 'secret',
  fingerPrint: 'fp',
  fingerGenPrint: 'g',
  fingerGenPrint3: 'g3',
};

beforeEach(() => {
  // No emulated round trips: a test would wait out each one's random time.
  setMockNetworkConfig({ ...defaultMockNetworkConfig, latency: 'none' });
  useAuthStore.setState(initialAuth);
  useCredentialsStore.setState({ credentials: null });
  setDataOwner(null);
  resetUserData();
  queryClient.clear();
  // The user's name is fetched after a login; it isn't what's tested here.
  jest.spyOn(queryClient, 'prefetchQuery').mockResolvedValue();
  jest.mocked(loginWithFingerPrint).mockClear();
});

describe('login', () => {
  it('starts logged out', () => {
    expect(getAuth()).toEqual({
      loggingIn: false,
      ssoInProgress: false,
      loggedIn: false,
      error: null,
      errorDetail: null,
      failure: null,
      reloginRequested: false,
      sessionToken: '',
    });
  });

  it('fails a login SSO captured without its fingerprint, keeping the saved one', async () => {
    useCredentialsStore.setState({
      credentials: { ...sso, username: 'saved' },
    });
    await login({ ...sso, fingerPrint: '' });
    expect(loginWithFingerPrint).not.toHaveBeenCalled();
    expect(getAuth()).toMatchObject({
      loggingIn: false,
      loggedIn: false,
      error: FailReason.NO_CREDENTIAL,
      failure: 'failed',
    });
    expect(getCredentials()?.username).toBe('saved');
  });

  it('marks the login in progress, then done, and saves an SSO login', async () => {
    useAuthStore.setState({ error: FailReason.BAD_CREDENTIAL });
    const done = login(sso);
    expect(getAuth()).toMatchObject({ loggingIn: true, error: null });
    await done;

    expect(getAuth()).toMatchObject({
      loggingIn: false,
      loggedIn: true,
      error: null,
    });
    expect(loginWithFingerPrint).toHaveBeenCalledWith(sso);
    expect(getCredentials()).toEqual(sso);
    expect(queryClient.prefetchQuery).toHaveBeenCalledWith(userQuery);
  });

  it('records a login the server failed with an error as a server error', async () => {
    jest
      .mocked(loginWithFingerPrint)
      .mockRejectedValueOnce({ reason: FailReason.ERROR_FETCH_FROM_ID });
    await login(sso);
    expect(getAuth()).toMatchObject({
      loggingIn: false,
      loggedIn: false,
      error: FailReason.ERROR_FETCH_FROM_ID,
      failure: 'serverError',
    });
  });

  it('records a wrong password at once, without retrying', async () => {
    jest
      .mocked(loginWithFingerPrint)
      .mockRejectedValueOnce({ reason: FailReason.BAD_CREDENTIAL });
    await login(sso);
    expect(loginWithFingerPrint).toHaveBeenCalledTimes(1);
    expect(getAuth()).toMatchObject({
      loggedIn: false,
      error: FailReason.BAD_CREDENTIAL,
      failure: 'badCredential',
    });
  });

  it('records a device the SSO server no longer trusts at once, without retrying', async () => {
    jest
      .mocked(loginWithFingerPrint)
      .mockRejectedValueOnce({ reason: FailReason.DEVICE_NOT_TRUSTED });
    await login({});
    expect(loginWithFingerPrint).toHaveBeenCalledTimes(1);
    expect(getAuth()).toMatchObject({
      error: FailReason.DEVICE_NOT_TRUSTED,
      failure: 'untrustedDevice',
    });
  });

  it('records an answer the SSO server is not known to give, without retrying at once', async () => {
    jest
      .mocked(loginWithFingerPrint)
      .mockRejectedValueOnce({ reason: FailReason.UNEXPECTED_ID_RESPONSE });
    await login({});
    expect(getAuth()).toMatchObject({
      error: FailReason.UNEXPECTED_ID_RESPONSE,
      failure: 'unrecognized',
    });
    expect(
      mockShouldRetry?.({ reason: FailReason.UNEXPECTED_ID_RESPONSE }),
    ).toBe(false);
  });

  it('counts a failed login for its account, but not an answer remembered from before', async () => {
    watchLoginFailures(logLoginFailed);
    const error = { reason: FailReason.ERROR_ROAMING, extra: { status: 403 } };
    jest.mocked(loginWithFingerPrint).mockRejectedValueOnce(error);
    await login(sso);
    expect(logLoginFailed).toHaveBeenCalledWith(error, sso.username, 'new');

    logLoginFailed.mockClear();
    useCredentialsStore.setState({
      credentials: { ...sso, username: 'saved' },
    });
    jest.mocked(loginWithFingerPrint).mockRejectedValueOnce(error);
    await login({});
    expect(logLoginFailed).toHaveBeenCalledWith(error, 'saved', 'saved');

    logLoginFailed.mockClear();
    jest.mocked(loginWithFingerPrint).mockRejectedValueOnce({
      reason: FailReason.BAD_CREDENTIAL,
      extra: REMEMBERED,
    });
    await login({});
    expect(logLoginFailed).not.toHaveBeenCalled();
  });

  it('records a login failing outside the server as failed', async () => {
    jest
      .mocked(loginWithFingerPrint)
      .mockRejectedValueOnce({ reason: FailReason.ERROR_SETTING_COOKIES });
    await login({});
    expect(getAuth()).toMatchObject({ failure: 'failed' });
  });

  it('keeps what the server answered to a turned-down login, until the next try', async () => {
    // A wrong password isn't retried, so each login makes one attempt.
    jest.mocked(loginWithFingerPrint).mockRejectedValueOnce({
      reason: FailReason.BAD_CREDENTIAL,
      extra: { code: 401, text: 'Unauthorized' },
    });
    await login(sso);
    expect(getAuth()).toMatchObject({
      error: FailReason.BAD_CREDENTIAL,
      errorDetail: '{"code":401,"text":"Unauthorized"}',
    });

    jest.mocked(loginWithFingerPrint).mockRejectedValueOnce({
      reason: FailReason.BAD_CREDENTIAL,
      extra: 'Wrong password',
    });
    const done = login(sso);
    expect(getAuth().errorDetail).toBeNull();
    await done;
    expect(getAuth().errorDetail).toBe('Wrong password');
  });

  it('shows no detail for an answer it cannot write out', async () => {
    const extra: Record<string, unknown> = {};
    extra.self = extra;
    jest
      .mocked(loginWithFingerPrint)
      .mockRejectedValueOnce({ reason: FailReason.ERROR_FETCH_FROM_ID, extra });
    await login(sso);
    expect(getAuth()).toMatchObject({
      failure: 'serverError',
      errorDetail: null,
    });
  });

  it('retries only a failure that may pass', async () => {
    await login(sso);
    expect(mockShouldRetry?.({ reason: FailReason.ERROR_FETCH_FROM_ID })).toBe(
      true,
    );
    expect(mockShouldRetry?.({ reason: FailReason.NETWORK_ERROR })).toBe(false);
    expect(mockShouldRetry?.({ reason: FailReason.BAD_CREDENTIAL })).toBe(
      false,
    );
    expect(mockShouldRetry?.({ reason: FailReason.DEVICE_NOT_TRUSTED })).toBe(
      false,
    );
    expect(mockShouldRetry?.(new Error('bug'))).toBe(false);
  });

  it('stays logged in for the session when the login cannot be saved', async () => {
    const SecureStore = require('expo-secure-store');
    jest
      .spyOn(SecureStore, 'setItemAsync')
      .mockRejectedValueOnce(new Error('keychain'));
    await login(sso);
    expect(getAuth().loggedIn).toBe(true);
    expect(getCredentials()).toEqual(sso);
  });

  it('does not wait for the keychain to save the login', async () => {
    const SecureStore = require('expo-secure-store');
    jest
      .spyOn(SecureStore, 'setItemAsync')
      .mockReturnValueOnce(new Promise(() => {}));
    await login(sso);
    expect(getAuth().loggedIn).toBe(true);
    expect(getCredentials()).toEqual(sso);
  });

  it('records a login that got no answer as offline', async () => {
    jest.mocked(loginWithFingerPrint).mockRejectedValueOnce({
      reason: FailReason.NETWORK_ERROR,
      extra: new TypeError('Network request failed'),
    });
    await login({});
    expect(getAuth()).toMatchObject({
      loggedIn: false,
      error: FailReason.NETWORK_ERROR,
      failure: 'offline',
    });
  });

  it('records a timed-out login as offline', async () => {
    jest
      .mocked(loginWithFingerPrint)
      .mockRejectedValueOnce({ reason: FailReason.REQUEST_TIMEOUT });
    await login({});
    expect(getAuth()).toMatchObject({ failure: 'offline' });
  });

  it('clears the failure and the login screen once a login works', async () => {
    useAuthStore.setState({
      failure: 'badCredential',
      error: FailReason.BAD_CREDENTIAL,
      reloginRequested: true,
    });
    await login(sso);
    expect(getAuth()).toMatchObject({
      loggedIn: true,
      error: null,
      failure: null,
      reloginRequested: false,
    });
  });

  it('keeps a session the server still accepts when resuming', async () => {
    const ensureSession = jest.spyOn(dataSource, 'ensureSession');
    await login({ resume: true });
    expect(ensureSession).toHaveBeenCalled();
    expect(loginWithFingerPrint).not.toHaveBeenCalled();
    expect(getAuth()).toMatchObject({ loggedIn: true, failure: null });
  });

  it('records a failed resume like a failed login', async () => {
    jest
      .spyOn(dataSource, 'ensureSession')
      .mockRejectedValueOnce({ reason: FailReason.BAD_CREDENTIAL });
    await login({ resume: true });
    expect(getAuth()).toMatchObject({
      loggedIn: false,
      failure: 'badCredential',
    });
  });

  it('does not start a second login with the saved one', async () => {
    useAuthStore.setState({ loggingIn: true });
    await login({});
    expect(loginWithFingerPrint).not.toHaveBeenCalled();
  });

  it('goes back from the login screen to the cached data', () => {
    useAuthStore.setState({ reloginRequested: true, failure: 'badCredential' });
    loginWithOfflineMode();
    expect(getAuth()).toMatchObject({
      reloginRequested: false,
      loggedIn: false,
    });
  });

  it('logs out and forgets the login', async () => {
    await login(sso);
    const order: string[] = [];
    jest.spyOn(dataSource, 'logout').mockImplementationOnce(async () => {
      order.push('server logout');
    });
    jest.mocked(clearSessionCookies).mockImplementationOnce(async () => {
      order.push('cookies');
    });
    await logout();
    expect(order).toEqual(['server logout', 'cookies']);
    expect(getAuth()).toEqual(initialAuth);
    expect(getCredentials()).toBeNull();
  });

  it('sends what is waiting before it ends the session', async () => {
    await login(sso);
    let sent!: () => void;
    jest.spyOn(dataSource, 'markNoticeRead').mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          sent = resolve;
        }),
    );
    const serverLogout = jest.spyOn(dataSource, 'logout');
    openNotice('n1', 'https://learn.tsinghua.edu.cn/n1');

    const done = logout();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(serverLogout).not.toHaveBeenCalled();
    sent();
    await done;
    expect(serverLogout).toHaveBeenCalled();
  });

  it('keeps the cookies until the server has ended the session', async () => {
    await login(sso);
    let answer!: () => void;
    jest.spyOn(dataSource, 'logout').mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          answer = resolve;
        }),
    );
    const done = logout();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(clearSessionCookies).not.toHaveBeenCalled();
    answer();
    await done;
    expect(clearSessionCookies).toHaveBeenCalled();
  });

  // A request still waiting would log in again with it, and leave new session
  // cookies behind after the logout.
  it('forgets the login before the server answers the logout', async () => {
    await login(sso);
    let duringLogout: unknown = 'not called';
    jest.spyOn(dataSource, 'logout').mockImplementationOnce(async () => {
      await Promise.resolve();
      duringLogout = getCredentials();
    });
    await logout();
    expect(duringLogout).toBeNull();
  });

  it("clears the cookies when the server doesn't answer the logout", async () => {
    await login(sso);
    jest
      .spyOn(dataSource, 'logout')
      .mockImplementationOnce(() => new Promise(() => {}));
    jest.useFakeTimers();
    try {
      const done = logout();
      await jest.advanceTimersByTimeAsync(3_000);
      await done;
    } finally {
      jest.useRealTimers();
    }
    expect(clearSessionCookies).toHaveBeenCalled();
    expect(getCredentials()).toBeNull();
  });
});

describe('switching accounts', () => {
  const cachedKey = ['courses', 'semester'];

  /** Data the previous account left behind. */
  const leaveData = () => {
    setArchived('notice', ['old-notice'], true);
    queryClient.setQueryData(cachedKey, ['old-course']);
  };

  const dataKept = () =>
    getUserData().archived.notice.includes('old-notice') &&
    queryClient.getQueryData(cachedKey) !== undefined;

  it('drops the mock account’s data on a real login', async () => {
    await login({
      username: env.DUMMY_USERNAME,
      password: env.DUMMY_PASSWORD,
      fingerPrint: MOCK_FINGER_PRINT,
    });
    expect(getUserData()).toEqual(mockUserData);
    leaveData();

    await login(sso);

    expect(getAuth().loggedIn).toBe(true);
    expect(dataKept()).toBe(false);
    expect(getUserData().archived.notice).toEqual([]);
    expect(getUserData().currentSemester).toBeNull();
    expect(getDataOwner()).toBe('student');
  });

  it('drops the data when "Log in again" signs in as someone else', async () => {
    await login(sso);
    leaveData();
    useAuthStore.setState({ loggedIn: false, failure: 'badCredential' });
    requestRelogin();

    await login({ ...sso, username: 'someone-else' });

    expect(dataKept()).toBe(false);
    expect(getDataOwner()).toBe('someone-else');
    expect(getCredentials()?.username).toBe('someone-else');
  });

  it('keeps the data when the same user logs in again', async () => {
    await login(sso);
    leaveData();
    useAuthStore.setState({ loggedIn: false, failure: 'badCredential' });
    requestRelogin();

    await login(sso);
    expect(dataKept()).toBe(true);

    // A relaunch or a resume signs in with the saved login.
    await login({});
    await login({ resume: true });
    expect(dataKept()).toBe(true);
    expect(getDataOwner()).toBe('student');
  });

  it('starts the mock account over from its data when it is typed in, and keeps it on relaunch', async () => {
    leaveData();
    await login({
      username: env.DUMMY_USERNAME,
      password: env.DUMMY_PASSWORD,
      fingerPrint: MOCK_FINGER_PRINT,
    });
    expect(dataKept()).toBe(false);
    expect(getUserData()).toEqual(mockUserData);
    expect(getDataOwner()).toBe(env.DUMMY_USERNAME);
    leaveData();

    // A relaunch logs in with the saved login and keeps it.
    useAuthStore.setState(initialAuth);
    await login({});
    expect(dataKept()).toBe(true);
    expect(getCredentials()?.username).toBe(env.DUMMY_USERNAME);
  });

  it('takes data saved before its owner was recorded as the saved login’s', async () => {
    await saveCredentials(sso);
    leaveData();
    await login({});
    expect(dataKept()).toBe(true);
    expect(getDataOwner()).toBe('student');
  });

  it('keeps the data when a login as someone else fails', async () => {
    await login(sso);
    leaveData();
    jest
      .mocked(loginWithFingerPrint)
      .mockRejectedValueOnce({ reason: FailReason.BAD_CREDENTIAL });
    await login({ ...sso, username: 'someone-else' });
    expect(dataKept()).toBe(true);
    expect(getDataOwner()).toBe('student');
  });

  it('forgets the owner on logout', async () => {
    await login(sso);
    await logout();
    expect(getDataOwner()).toBeNull();
  });

  it('deletes the downloaded files on logout', async () => {
    const { removeFileDir } = require('services/files/downloads');
    removeFileDir.mockClear();
    await login(sso);
    await logout();
    expect(removeFileDir).toHaveBeenCalled();
  });
});

describe('a login that replaces data', () => {
  it('shows the main UI only once the login is saved and the old data is gone', async () => {
    await saveCredentials(sso);
    setDataOwner('student');
    queryClient.setQueryData(['courses', 'semester'], ['old-course']);
    requestRelogin();
    const seen: unknown[] = [];
    const unsubscribe = useAuthStore.subscribe(state => {
      if (state.loggedIn) {
        seen.push([
          getCredentials()?.username,
          queryClient.getQueryData(['courses', 'semester']),
        ]);
      }
    });

    await login({
      username: env.DUMMY_USERNAME,
      password: env.DUMMY_PASSWORD,
      fingerPrint: MOCK_FINGER_PRINT,
    });
    unsubscribe();

    expect(seen[0]).toEqual([env.DUMMY_USERNAME, undefined]);
    expect(getAuth().reloginRequested).toBe(false);
  });

  it('does not wait for the system to clear the old data', async () => {
    // Spotlight can take minutes to answer, e.g. after a restart.
    jest.mocked(clearSurfaces).mockReturnValueOnce(new Promise(() => {}));
    await login({
      username: env.DUMMY_USERNAME,
      password: env.DUMMY_PASSWORD,
      fingerPrint: MOCK_FINGER_PRINT,
    });
    expect(clearSurfaces).toHaveBeenCalled();
    expect(getAuth().loggedIn).toBe(true);
    expect(getDataOwner()).toBe(env.DUMMY_USERNAME);
  });

  it('keeps the data when the mock login fails', async () => {
    await login(sso);
    queryClient.setQueryData(['courses', 'semester'], ['old-course']);
    jest
      .mocked(loginWithFingerPrint)
      .mockRejectedValueOnce({ reason: FailReason.NOT_LOGGED_IN });
    await login({
      username: env.DUMMY_USERNAME,
      password: env.DUMMY_PASSWORD,
      fingerPrint: MOCK_FINGER_PRINT,
    });
    expect(queryClient.getQueryData(['courses', 'semester'])).toEqual([
      'old-course',
    ]);
    expect(getDataOwner()).toBe('student');
  });
});
