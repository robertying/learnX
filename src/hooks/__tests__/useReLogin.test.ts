import { AppState, Platform } from 'react-native';
import type * as Localization from 'expo-localization';
import { act, renderHook } from '@testing-library/react-native';
import * as Updates from 'expo-updates';
import { initialAuth, useAuthStore } from 'data/auth';
import type { LoginFailure } from 'helpers/errors';
import {
  REFUSED_LOGIN_RETRY_MS,
  clearCredentials,
  noteSavedLoginRefused,
  saveCredentials,
} from 'data/credentials';
import { login } from 'data/login';
import { queryClient } from 'data/queryClient';
import {
  defaultMockNetworkConfig,
  setMockNetworkConfig,
} from 'data/mockSource';
import { flushServerActionsWithin } from 'data/serverActions';
import useReLogin, { resetReLogin } from 'hooks/useReLogin';
import env from 'test-utils/mocks/env';
import { resetOtaChecks } from 'services/ota';
import { toast } from 'components/Toast';

jest.mock('components/Toast', () => ({ toast: jest.fn() }));
jest.mock('data/login', () => ({ login: jest.fn(async () => {}) }));
jest.mock('data/serverActions', () => ({
  flushServerActionsWithin: jest.fn(async () => {}),
}));

const credentials = {
  username: 'student',
  password: 'secret',
  fingerPrint: 'fp',
  fingerGenPrint: '',
  fingerGenPrint3: '',
};

beforeEach(async () => {
  jest.useFakeTimers();
  // The preset's AppState has no state of its own.
  (AppState as { currentState: string }).currentState = 'active';
  useAuthStore.setState(initialAuth);
  resetReLogin();
  resetOtaChecks();
  await saveCredentials(credentials);
});

afterEach(async () => {
  await clearCredentials();
  setMockNetworkConfig(defaultMockNetworkConfig);
});

/** Renders the hook and lets its launch login through. */
const launch = async () => {
  await renderHook(useReLogin);
  expect(login).toHaveBeenCalledTimes(1);
  jest.mocked(login).mockClear();
};

const fail = (failure: LoginFailure) =>
  act(() => {
    useAuthStore.setState({ loggingIn: false, loggedIn: false, failure });
  });

/** Moves the app to the background and back, after the given minutes. */
const leaveAndComeBack = async (minutes: number) => {
  const onChange = jest
    .mocked(AppState.addEventListener)
    .mock.calls.at(-1)![1] as (state: string) => void;
  await act(() => onChange('background'));
  await act(() => jest.advanceTimersByTime(minutes * 60 * 1000));
  await act(() => onChange('active'));
};

describe('useReLogin', () => {
  it('logs in at launch', async () => {
    await renderHook(useReLogin);
    expect(login).toHaveBeenCalledWith({});
  });

  it('lets the next window carry on without logging in again', async () => {
    const first = await renderHook(useReLogin);
    await first.unmount();
    jest.mocked(login).mockClear();

    await renderHook(useReLogin);
    expect(login).not.toHaveBeenCalled();
  });

  it('retries less and less often while offline', async () => {
    await launch();
    await fail('offline');

    await act(() => jest.advanceTimersByTime(29 * 1000));
    expect(login).not.toHaveBeenCalled();
    await act(() => jest.advanceTimersByTime(1000));
    expect(login).toHaveBeenCalledTimes(1);

    // The retry starts a login, which fails again.
    await act(() => useAuthStore.setState({ loggingIn: true }));
    await fail('offline');
    await act(() => jest.advanceTimersByTime(59 * 1000));
    expect(login).toHaveBeenCalledTimes(1);
    await act(() => jest.advanceTimersByTime(1000));
    expect(login).toHaveBeenCalledTimes(2);
  });

  it('retries the mock account five times sooner with quickTimeout', async () => {
    await saveCredentials({ ...credentials, username: env.DUMMY_USERNAME! });
    setMockNetworkConfig({ failure: 'quickTimeout' });
    await launch();
    await fail('offline');

    await act(() => jest.advanceTimersByTime(5999));
    expect(login).not.toHaveBeenCalled();
    await act(() => jest.advanceTimersByTime(1));
    expect(login).toHaveBeenCalledTimes(1);
  });

  it('retries a server error after 1, 5 and 15 minutes, then every 30', async () => {
    await launch();
    const retriesAfter = async (minutes: number) => {
      await fail('serverError');
      await act(() => jest.advanceTimersByTime(minutes * 60 * 1000 - 1000));
      expect(login).not.toHaveBeenCalled();
      await act(() => jest.advanceTimersByTime(1000));
      expect(login).toHaveBeenCalledTimes(1);
      jest.mocked(login).mockClear();
      await act(() => useAuthStore.setState({ loggingIn: true }));
    };
    await retriesAfter(1);
    await retriesAfter(5);
    await retriesAfter(15);
    await retriesAfter(30);
    await retriesAfter(30);
  });

  it('retries an unrecognized answer after 30 minutes, 1 and 2 hours, then every 4', async () => {
    await launch();
    const retriesAfter = async (minutes: number) => {
      await fail('unrecognized');
      await act(() => jest.advanceTimersByTime(minutes * 60 * 1000 - 1000));
      expect(login).not.toHaveBeenCalled();
      await act(() => jest.advanceTimersByTime(1000));
      expect(login).toHaveBeenCalledTimes(1);
      jest.mocked(login).mockClear();
      await act(() => useAuthStore.setState({ loggingIn: true }));
    };
    await retriesAfter(30);
    await retriesAfter(60);
    await retriesAfter(120);
    await retriesAfter(240);
    await retriesAfter(240);
  });

  it('starts over at the shortest wait when the failure changes', async () => {
    await launch();
    await fail('serverError');
    await act(() => jest.advanceTimersByTime(60 * 1000));
    await act(() => useAuthStore.setState({ loggingIn: true }));
    jest.mocked(login).mockClear();
    await fail('offline');
    await act(() => jest.advanceTimersByTime(30 * 1000));
    expect(login).toHaveBeenCalledTimes(1);
  });

  it.each(['badCredential', 'untrustedDevice'] as const)(
    'never retries a %s login by itself, also not on coming back',
    async failure => {
      await launch();
      await fail(failure);
      await act(() => jest.advanceTimersByTime(60 * 60 * 1000));
      await leaveAndComeBack(2);
      await leaveAndComeBack(11);
      expect(login).not.toHaveBeenCalled();
    },
  );

  it('tries a refused login once more on coming back a day after it was refused', async () => {
    await launch();
    await fail('badCredential');
    await noteSavedLoginRefused('badCredential');
    await leaveAndComeBack(11);
    expect(login).not.toHaveBeenCalled();
    await leaveAndComeBack(REFUSED_LOGIN_RETRY_MS / 60_000);
    expect(login).toHaveBeenCalledWith({});
  });

  it('says it logs in only when the server is asked', async () => {
    await noteSavedLoginRefused('badCredential');
    await launch();
    // The remembered refusal fails at once, without a request.
    expect(toast).not.toHaveBeenCalled();

    await act(() => jest.advanceTimersByTime(REFUSED_LOGIN_RETRY_MS));
    await fail('badCredential');
    await leaveAndComeBack(11);
    expect(login).toHaveBeenCalledWith({});
    expect(toast).toHaveBeenCalledWith('Logging in…', 'none', {
      duration: 1000,
    });
  });

  it('does not retry a failed login on a timer', async () => {
    await launch();
    await fail('failed');
    await act(() => jest.advanceTimersByTime(60 * 60 * 1000));
    expect(login).not.toHaveBeenCalled();
  });

  it('does not retry while the login screen is shown', async () => {
    await launch();
    await act(() => useAuthStore.setState({ reloginRequested: true }));
    await fail('offline');
    await act(() => jest.advanceTimersByTime(60 * 60 * 1000));
    expect(login).not.toHaveBeenCalled();
  });

  it('does not retry while the SSO page is open', async () => {
    await launch();
    await act(() => useAuthStore.setState({ ssoInProgress: true }));
    await fail('offline');
    await act(() => jest.advanceTimersByTime(60 * 60 * 1000));
    expect(login).not.toHaveBeenCalled();
  });

  it('does not retry on a timer while the app is in the background', async () => {
    await launch();
    await fail('offline');
    const onChange = jest
      .mocked(AppState.addEventListener)
      .mock.calls.at(-1)![1] as (state: string) => void;
    await act(() => onChange('background'));
    await act(() => jest.advanceTimersByTime(5 * 60 * 1000));
    expect(login).not.toHaveBeenCalled();
  });

  it('refetches the open lists after a short break', async () => {
    const refetch = jest
      .spyOn(queryClient, 'refetchQueries')
      .mockResolvedValue();
    await launch();
    await act(() => useAuthStore.setState({ loggedIn: true }));
    await leaveAndComeBack(2);
    expect(login).not.toHaveBeenCalled();
    expect(refetch).toHaveBeenCalledWith(
      { type: 'active', stale: true },
      { cancelRefetch: false },
    );
  });

  it('checks the session after a long break, then refetches', async () => {
    const refetch = jest
      .spyOn(queryClient, 'refetchQueries')
      .mockResolvedValue();
    await launch();
    await act(() => useAuthStore.setState({ loggedIn: true }));
    refetch.mockClear();
    jest.mocked(login).mockImplementationOnce(async () => {});
    await leaveAndComeBack(11);
    expect(login).toHaveBeenCalledWith({ resume: true });
    expect(refetch).toHaveBeenCalled();
  });

  it('checks the session after exactly 10 minutes away', async () => {
    await launch();
    await act(() => useAuthStore.setState({ loggedIn: true }));
    await leaveAndComeBack(10);
    expect(login).toHaveBeenCalledWith({ resume: true });
  });

  it('refetches nothing when the session check ends the session', async () => {
    const refetch = jest
      .spyOn(queryClient, 'refetchQueries')
      .mockResolvedValue();
    await launch();
    await act(() => useAuthStore.setState({ loggedIn: true }));
    let answer!: () => void;
    jest.mocked(login).mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          answer = () => {
            useAuthStore.setState({ loggedIn: false, failure: 'failed' });
            resolve();
          };
        }),
    );
    await leaveAndComeBack(11);
    // Still logged in as far as the app knows: the check hasn't answered.
    expect(refetch).not.toHaveBeenCalled();
    await act(async () => answer());
    expect(flushServerActionsWithin).not.toHaveBeenCalled();
    expect(refetch).not.toHaveBeenCalled();
  });

  it('holds the refetch until the waiting actions are sent', async () => {
    const refetch = jest
      .spyOn(queryClient, 'refetchQueries')
      .mockResolvedValue();
    await launch();
    await act(() => useAuthStore.setState({ loggedIn: true }));
    let sent!: () => void;
    jest.mocked(flushServerActionsWithin).mockReturnValueOnce(
      new Promise<void>(resolve => {
        sent = resolve;
      }),
    );
    await leaveAndComeBack(2);
    expect(refetch).not.toHaveBeenCalled();
    await act(async () => sent());
    expect(refetch).toHaveBeenCalled();
  });

  it('starts a downloaded update after a break, and leaves the session to it', async () => {
    jest.replaceProperty(Updates, 'isEnabled', true);
    jest.mocked(Updates.useUpdates).mockReturnValue({
      isUpdatePending: true,
    } as ReturnType<typeof Updates.useUpdates>);
    const refetch = jest.spyOn(queryClient, 'refetchQueries');
    await launch();
    await act(() => useAuthStore.setState({ loggedIn: true }));
    refetch.mockClear();

    await leaveAndComeBack(10);

    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1);
    expect(login).not.toHaveBeenCalled();
    expect(flushServerActionsWithin).not.toHaveBeenCalled();
    expect(refetch).not.toHaveBeenCalled();
  });

  describe('at launch', () => {
    beforeEach(() => {
      jest.replaceProperty(Updates, 'isEnabled', true);
      jest.mocked(Updates.useUpdates).mockReturnValue({
        isUpdatePending: true,
      } as ReturnType<typeof Updates.useUpdates>);
    });

    const turnActive = async () => {
      const onChange = jest
        .mocked(AppState.addEventListener)
        .mock.calls.at(-1)![1] as (state: string) => void;
      await act(() => onChange('active'));
    };

    it('keeps an update downloaded before the app first turns active', async () => {
      (AppState as { currentState: string }).currentState = 'inactive';
      await launch();

      await turnActive();

      expect(Updates.reloadAsync).not.toHaveBeenCalled();
      expect(login).not.toHaveBeenCalled();
    });

    it('starts it on coming back to an app launched in the background', async () => {
      (AppState as { currentState: string }).currentState = 'background';
      await launch();

      await turnActive();

      expect(Updates.reloadAsync).toHaveBeenCalledTimes(1);
    });
  });

  describe('when Android changed the language under the app', () => {
    beforeEach(() => {
      jest.replaceProperty(Platform, 'OS', 'android');
      jest.replaceProperty(Updates, 'isEnabled', true);
      jest
        .spyOn(
          jest.requireMock<typeof Localization>('expo-localization'),
          'getLocales',
        )
        .mockReturnValue([{ languageTag: 'zh-CN' }] as never as ReturnType<
          typeof Localization.getLocales
        >);
    });

    it('starts the JS again on return, and leaves the session to it', async () => {
      await launch();
      await act(() => useAuthStore.setState({ loggedIn: true }));

      await leaveAndComeBack(1);

      expect(Updates.reloadAsync).toHaveBeenCalledTimes(1);
      expect(login).not.toHaveBeenCalled();
      expect(flushServerActionsWithin).not.toHaveBeenCalled();
    });

    // The activity is made anew for the language, and its return came
    // before the new root mounted.
    it('starts the JS again when the window is made anew', async () => {
      const first = await renderHook(useReLogin);
      expect(Updates.reloadAsync).not.toHaveBeenCalled();
      await act(() => first.unmount());

      await renderHook(useReLogin);
      await act(async () => {});
      expect(Updates.reloadAsync).toHaveBeenCalledTimes(1);
    });
  });

  it('keeps a downloaded update for a longer break', async () => {
    jest.replaceProperty(Updates, 'isEnabled', true);
    jest.mocked(Updates.useUpdates).mockReturnValue({
      isUpdatePending: true,
    } as ReturnType<typeof Updates.useUpdates>);
    await launch();
    await act(() => useAuthStore.setState({ loggedIn: true }));

    await leaveAndComeBack(9);

    expect(Updates.reloadAsync).not.toHaveBeenCalled();
  });

  it('checks the session as usual when no update is waiting', async () => {
    jest.replaceProperty(Updates, 'isEnabled', true);
    jest.mocked(Updates.useUpdates).mockReturnValue({
      isUpdatePending: false,
    } as ReturnType<typeof Updates.useUpdates>);
    await launch();
    await act(() => useAuthStore.setState({ loggedIn: true }));

    await leaveAndComeBack(60);

    expect(Updates.reloadAsync).not.toHaveBeenCalled();
    expect(Updates.checkForUpdateAsync).toHaveBeenCalledTimes(1);
    expect(login).toHaveBeenCalledWith({ resume: true });
  });

  it('sends the waiting actions after the session check and before the refetch', async () => {
    const order: string[] = [];
    jest.spyOn(queryClient, 'refetchQueries').mockImplementation(async () => {
      order.push('refetch');
    });
    jest.mocked(flushServerActionsWithin).mockImplementation(async () => {
      order.push('flush');
    });
    await launch();
    await act(() => useAuthStore.setState({ loggedIn: true }));
    jest.mocked(login).mockImplementationOnce(async () => {
      order.push('session');
    });
    await leaveAndComeBack(11);
    expect(order).toEqual(['session', 'flush', 'refetch']);
  });

  it("doesn't send the waiting actions without a session", async () => {
    await launch();
    jest.mocked(flushServerActionsWithin).mockClear();
    await fail('failed');
    await leaveAndComeBack(2);
    expect(flushServerActionsWithin).not.toHaveBeenCalled();
  });

  it('tries again quietly after a short break without a session', async () => {
    await launch();
    await fail('failed');
    await leaveAndComeBack(2);
    expect(login).toHaveBeenCalledWith({});
  });

  it('does nothing after a short break when never logged in', async () => {
    await launch();
    await act(() => useAuthStore.setState({ loggingIn: false }));
    await leaveAndComeBack(2);
    expect(login).not.toHaveBeenCalled();
  });

  it('leaves the session alone without saved credentials', async () => {
    await clearCredentials();
    await renderHook(useReLogin);
    expect(login).not.toHaveBeenCalled();
  });

  it("doesn't refetch after a long break when the session didn't come back", async () => {
    const refetch = jest
      .spyOn(queryClient, 'refetchQueries')
      .mockResolvedValue();
    await launch();
    await leaveAndComeBack(11);
    expect(login).toHaveBeenCalledWith({});
    expect(refetch).not.toHaveBeenCalled();
  });
});
