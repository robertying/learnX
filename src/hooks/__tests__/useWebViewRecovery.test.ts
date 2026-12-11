import { AppState, type AppStateStatus } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import useWebViewRecovery, {
  countRemount,
  REMOUNT_LIMIT,
  REMOUNT_WINDOW_MS,
} from 'hooks/useWebViewRecovery';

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

it('counts only the replacements of the last while', () => {
  expect(countRemount([], 1000)).toEqual([1000]);
  const full = Array.from({ length: REMOUNT_LIMIT }, (_, i) => 1000 + i);
  expect(countRemount(full, 2000)).toBeNull();
  // The oldest has aged out.
  expect(countRemount(full, 1000 + REMOUNT_WINDOW_MS)).toEqual([
    ...full.slice(1),
    1000 + REMOUNT_WINDOW_MS,
  ]);
});

// A page whose process ends every time it loads.
it('gives up on a page that keeps ending, until asked to try again', async () => {
  const { result } = await renderHook(() => useWebViewRecovery());
  for (let i = 0; i < REMOUNT_LIMIT; i++) {
    await ended(result.current.handlers, 'onRenderProcessGone');
  }
  expect(result.current.key).toBe(REMOUNT_LIMIT);
  expect(result.current.failed).toBe(false);

  await ended(result.current.handlers);
  expect(result.current.key).toBe(REMOUNT_LIMIT);
  expect(result.current.failed).toBe(true);

  await act(async () => result.current.retry());
  expect(result.current.failed).toBe(false);
  expect(result.current.key).toBe(REMOUNT_LIMIT + 1);
  // Counted from none again.
  await ended(result.current.handlers);
  expect(result.current.key).toBe(REMOUNT_LIMIT + 2);
  expect(result.current.failed).toBe(false);
});

it('counts a web view replaced on return from the background too', async () => {
  const { result } = await renderHook(() => useWebViewRecovery());
  for (let i = 0; i < REMOUNT_LIMIT; i++) {
    await ended(result.current.handlers);
  }
  await appBecomes('background');
  await ended(result.current.handlers);
  await appBecomes('active');
  expect(result.current.key).toBe(REMOUNT_LIMIT);
  expect(result.current.failed).toBe(true);
});
