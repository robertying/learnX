import { AppState, type AppStateStatus } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import useWebViewRecovery from 'hooks/useWebViewRecovery';

const listeners = new Set<(state: AppStateStatus) => void>();

beforeEach(() => {
  listeners.clear();
  AppState.currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    listeners.add(listener);
    return { remove: () => listeners.delete(listener) } as never;
  });
});

const appBecomes = async (state: AppStateStatus) => {
  AppState.currentState = state;
  await act(async () => listeners.forEach(listener => listener(state)));
};

const ended = async (
  handlers: ReturnType<typeof useWebViewRecovery>['handlers'],
  which: keyof typeof handlers = 'onContentProcessDidTerminate',
) => act(async () => handlers[which]());

it('loads a web view again at once when its page process ends in the foreground', async () => {
  const { result } = await renderHook(() => useWebViewRecovery());
  await ended(result.current.handlers);
  expect(result.current.key).toBe(1);
});

it('waits for the app to leave the background, then loads again once', async () => {
  const { result } = await renderHook(() => useWebViewRecovery());
  await appBecomes('background');
  await ended(result.current.handlers);
  await ended(result.current.handlers);
  expect(result.current.key).toBe(0);
  await appBecomes('active');
  expect(result.current.key).toBe(1);
  await appBecomes('background');
  await appBecomes('active');
  expect(result.current.key).toBe(1);
});

it('loads only the web view whose process ended', async () => {
  const dead = await renderHook(() => useWebViewRecovery());
  const other = await renderHook(() => useWebViewRecovery());
  await appBecomes('background');
  await ended(dead.result.current.handlers);
  await appBecomes('inactive');
  expect(dead.result.current.key).toBe(1);
  expect(other.result.current.key).toBe(0);
});

it('replaces an Android web view at once, even in the background', async () => {
  const { result } = await renderHook(() => useWebViewRecovery());
  await appBecomes('background');
  await ended(result.current.handlers, 'onRenderProcessGone');
  expect(result.current.key).toBe(1);
});

it('stops listening when the web view goes away', async () => {
  const { unmount } = await renderHook(() => useWebViewRecovery());
  expect(listeners.size).toBe(1);
  await act(async () => unmount());
  expect(listeners.size).toBe(0);
});
