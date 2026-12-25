import { act, renderHook } from '@testing-library/react-native';
import { toast } from 'components/Toast';
import { initialAuth, useAuthStore } from 'data/auth';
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

  let pull: Promise<void> = Promise.resolve();
  await act(async () => {
    pull = result.current.onRefresh();
  });
  expect(result.current.refreshing).toBe(true);
  await act(async () => {
    finish({ isError: false });
    await pull;
  });
  expect(result.current.refreshing).toBe(false);
});

it('stops spinning when the refresh throws', async () => {
  useAuthStore.setState({ loggedIn: true });
  const { result } = await render(() => Promise.reject(new Error('boom')));
  await act(() => expect(result.current.onRefresh()).rejects.toThrow('boom'));
  expect(result.current.refreshing).toBe(false);
});

it('logs in again without a session, spinning until the login ends', async () => {
  const refresh = jest.fn();
  const { result } = await render(refresh);

  await act(async () => {
    useAuthStore.setState({ loggingIn: true });
    await result.current.onRefresh();
  });
  // A login already running isn't started again.
  expect(login).not.toHaveBeenCalled();

  await act(() => useAuthStore.setState({ loggingIn: false }));
  await act(() => result.current.onRefresh());
  expect(login).toHaveBeenCalledWith({});
  expect(refresh).not.toHaveBeenCalled();
  expect(result.current.refreshing).toBe(true);
  await act(() => useAuthStore.setState({ loggingIn: false }));
  expect(result.current.refreshing).toBe(false);
  // A later login the user didn't pull for shows no spinner.
  await act(() => useAuthStore.setState({ loggingIn: true }));
  expect(result.current.refreshing).toBe(false);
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
