import { act, renderHook } from '@testing-library/react-native';
import { toast } from 'components/Toast';
import { initialAuth, useAuthStore, useLoggedIn } from 'data/auth';
import { login } from 'data/login';
import { t } from 'helpers/i18n';
import { PartialRefreshError } from 'helpers/errors';
import usePullToRefresh, { getWorstResult } from 'hooks/usePullToRefresh';

jest.mock('components/Toast', () => ({ toast: jest.fn() }));
// Like the real one, it marks the login running before it resolves.
jest.mock('data/login', () => ({
  login: jest.fn(async () => {
    require('data/auth').useAuthStore.setState({ loggingIn: true });
  }),
}));

afterEach(() => {
  useAuthStore.setState(initialAuth);
});

const render = (refresh: Parameters<typeof usePullToRefresh>[0]) =>
  renderHook(() => usePullToRefresh(refresh));

/** Pulls, and tells whether `onRefresh`'s promise has settled. */
const pull = async (result: {
  current: ReturnType<typeof usePullToRefresh>;
}) => {
  const pulled = { ended: false };
  await act(async () => {
    void result.current.onRefresh().then(() => {
      pulled.ended = true;
    });
  });
  return pulled;
};

it('refetches while logged in, saying so when it fails', async () => {
  useAuthStore.setState({ loggedIn: true });
  const refresh = jest
    .fn<Promise<{ isError: boolean }>, []>()
    .mockResolvedValueOnce({ isError: false })
    .mockResolvedValueOnce({ isError: true });
  const { result } = await render(refresh);

  await act(() => result.current.onRefresh());
  expect(toast).not.toHaveBeenCalled();
  await act(() => result.current.onRefresh());
  expect(toast).toHaveBeenCalledWith(t('refreshFailed'), 'error');
  expect(login).not.toHaveBeenCalled();
});

it('says when only some courses failed', async () => {
  useAuthStore.setState({ loggedIn: true });
  const error = new PartialRefreshError(new Error('server error'));
  const { result } = await render(async () => ({ isError: true, error }));

  await act(() => result.current.onRefresh());

  expect(toast).toHaveBeenCalledTimes(1);
  expect(toast).toHaveBeenCalledWith(t('refreshPartial'), 'warning');
});

it('takes the worst of several lists refreshed together', () => {
  const ok = { isError: false };
  const partial = { isError: true, error: new PartialRefreshError(undefined) };
  const failed = { isError: true, error: new Error('server error') };
  expect(getWorstResult([ok, ok])).toEqual({ isError: false });
  expect(getWorstResult([ok, partial])).toBe(partial);
  expect(getWorstResult([partial, failed, ok])).toBe(failed);
  // The timetable says only that it failed.
  expect(getWorstResult([partial, { isError: true }])).toEqual({
    isError: true,
  });
});

it('spins only while a refresh the user started runs', async () => {
  useAuthStore.setState({ loggedIn: true });
  let finish: (value: { isError: boolean }) => void = () => {};
  const refresh = jest.fn(
    () =>
      new Promise<{ isError: boolean }>(resolve => {
        finish = resolve;
      }),
  );
  const { result } = await render(refresh);
  expect(result.current.refreshing).toBe(false);

  let pulled: Promise<void> = Promise.resolve();
  await act(async () => {
    pulled = result.current.onRefresh();
  });
  expect(result.current.refreshing).toBe(true);
  await act(async () => {
    finish({ isError: false });
    await pulled;
  });
  expect(result.current.refreshing).toBe(false);
});

it('stops spinning when the refresh throws', async () => {
  useAuthStore.setState({ loggedIn: true });
  const { result } = await render(() => Promise.reject(new Error('boom')));
  await act(() => expect(result.current.onRefresh()).rejects.toThrow('boom'));
  expect(result.current.refreshing).toBe(false);
});

it('logs in without a session, spinning until the refresh after it ends', async () => {
  let finish: (value: { isError: boolean }) => void = () => {};
  const refresh = jest.fn(
    () =>
      new Promise<{ isError: boolean }>(resolve => {
        finish = resolve;
      }),
  );
  const { result } = await render(refresh);

  const pulled = await pull(result);
  expect(login).toHaveBeenCalledWith({});
  expect(refresh).not.toHaveBeenCalled();
  expect(result.current.refreshing).toBe(true);

  await act(() => useAuthStore.setState({ loggingIn: false, loggedIn: true }));
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(result.current.refreshing).toBe(true);
  expect(pulled.ended).toBe(false);
  await act(async () => finish({ isError: true }));
  expect(pulled.ended).toBe(true);
  expect(toast).toHaveBeenCalledWith(t('refreshFailed'), 'error');
  expect(result.current.refreshing).toBe(false);
  expect(refresh).toHaveBeenCalledTimes(1);
});

// A refused login under way (its daily retry) keeps the failure until it ends.
it.each([null, 'badCredential'] as const)(
  'waits for the login under way, then refreshes (last failure: %s)',
  async failure => {
    useAuthStore.setState({ loggingIn: true, failure });
    // As the lists' own refreshes do, it only fetches with a session.
    const fetchList = jest.fn();
    const { result } = await renderHook(() => {
      const loggedIn = useLoggedIn();
      return usePullToRefresh(() => (loggedIn ? fetchList() : undefined));
    });

    // A second pull meanwhile waits with the first.
    const pulls = [await pull(result), await pull(result)];
    expect(login).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    expect(result.current.refreshing).toBe(true);
    expect(pulls).toEqual([{ ended: false }, { ended: false }]);

    await act(() =>
      useAuthStore.setState({
        loggingIn: false,
        loggedIn: true,
        failure: null,
      }),
    );
    expect(fetchList).toHaveBeenCalledTimes(1);
    expect(pulls).toEqual([{ ended: true }, { ended: true }]);
    expect(result.current.refreshing).toBe(false);
  },
);

it('stops spinning without a refresh when the login fails', async () => {
  useAuthStore.setState({ loggingIn: true });
  const refresh = jest.fn();
  const { result } = await render(refresh);
  const pulled = await pull(result);

  await act(() =>
    useAuthStore.setState({ loggingIn: false, failure: 'offline' }),
  );
  expect(result.current.refreshing).toBe(false);
  expect(pulled.ended).toBe(true);

  // A later login the user didn't pull for neither spins nor refreshes.
  await act(() => useAuthStore.setState({ loggingIn: true }));
  expect(result.current.refreshing).toBe(false);
  await act(() => useAuthStore.setState({ loggingIn: false, loggedIn: true }));
  expect(refresh).not.toHaveBeenCalled();
});

it.each([
  ['badCredential', 'loginFailedBadCredential'],
  ['untrustedDevice', 'loginFailedUntrustedDevice'],
] as const)(
  'says why instead of trying a %s login again',
  async (failure, message) => {
    useAuthStore.setState({ failure });
    const { result } = await render(jest.fn());
    await act(() => result.current.onRefresh());
    expect(login).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(t(message), 'error');
    expect(result.current.refreshing).toBe(false);
  },
);
