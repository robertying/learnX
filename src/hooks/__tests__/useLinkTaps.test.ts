import { createElement } from 'react';
import { Linking } from 'react-native';
import { act, render, renderHook } from '@testing-library/react-native';
import { getTargetUrl } from 'helpers/openTarget';
import {
  defaultMockNetworkConfig,
  getMockNetworkConfig,
  setMockNetworkConfig,
} from 'data/mockSource';
import useLinkTaps from 'hooks/useLinkTaps';
import { WindowProvider } from 'hooks/useWindow';
import { resetLaunchLinks } from 'services/windows';
import { Windows } from 'test-utils/mocks/windows';

const mockOpen = jest.fn();
jest.mock('hooks/useOpenTarget', () => () => mockOpen);

const getInitialURL = jest.spyOn(Linking, 'getInitialURL');
const addEventListener = jest.spyOn(Linking, 'addEventListener');
const remove = jest.fn();

beforeEach(() => {
  resetLaunchLinks();
  getInitialURL.mockResolvedValue(null);
  addEventListener.mockReturnValue({ remove } as never);
});

it('opens the link that launched the app, only on the first mount', async () => {
  getInitialURL.mockResolvedValue(
    getTargetUrl({ type: 'assignment', id: 'a1' }),
  );
  const first = await renderHook(() => useLinkTaps());
  await act(async () => {});
  expect(mockOpen).toHaveBeenCalledWith(
    { type: 'assignment', id: 'a1' },
    { restored: false },
  );

  await first.unmount();
  expect(remove).toHaveBeenCalled();
  await renderHook(() => useLinkTaps());
  await act(async () => {});
  expect(getInitialURL).toHaveBeenCalledTimes(1);
  expect(mockOpen).toHaveBeenCalledTimes(1);
});

it('opens widget links while running, ignoring other links', async () => {
  await renderHook(() => useLinkTaps());
  const listener = addEventListener.mock.calls[0][1] as (event: {
    url: string;
  }) => void;
  await act(() => listener({ url: 'learnx://share?files=1' }));
  expect(mockOpen).not.toHaveBeenCalled();
  await act(() => listener({ url: getTargetUrl({ type: 'today' }) }));
  expect(mockOpen).toHaveBeenCalledWith({ type: 'today' }, { restored: false });
});

it('sets the mock network from its link without opening anything', async () => {
  await renderHook(() => useLinkTaps());
  const listener = addEventListener.mock.calls[0][1] as (event: {
    url: string;
  }) => void;
  await act(() => listener({ url: 'learnx://mock-network?latency=slow' }));
  expect(getMockNetworkConfig().latency).toBe('slow');
  expect(mockOpen).not.toHaveBeenCalled();
  setMockNetworkConfig(defaultMockNetworkConfig);
});

describe('with several windows (iPad, Mac)', () => {
  const inWindow =
    (windowId: string, initialURL?: string, initialURLRestored?: boolean) =>
    ({ children }: React.PropsWithChildren) =>
      createElement(
        WindowProvider,
        { windowId, initialURL, initialURLRestored },
        children,
      );

  afterEach(() => {
    Windows.targetWindowId.mockReturnValue(null);
  });

  it('opens the link each window opened with, once per root', async () => {
    const url = getTargetUrl({ type: 'notice', id: 'n1' });
    const Main = () => {
      useLinkTaps();
      return null;
    };
    // The main UI mounts again in the same root after logging in again.
    const root = (showMain: boolean) =>
      createElement(
        WindowProvider,
        { windowId: 'w1', initialURL: url },
        showMain ? createElement(Main) : null,
      );
    const screen = await render(root(true));
    expect(mockOpen).toHaveBeenCalledWith(
      { type: 'notice', id: 'n1' },
      { restored: false },
    );
    expect(getInitialURL).not.toHaveBeenCalled();

    await screen.rerender(root(false));
    await screen.rerender(root(true));
    expect(mockOpen).toHaveBeenCalledTimes(1);
  });

  it('opens its link again in a window connected again', async () => {
    // UIKit disconnected the window in the background and connects it again
    // with what it showed: a new root, with the same id, on the same JS.
    const url = getTargetUrl({ type: 'file', id: 'f2' });
    const first = await renderHook(() => useLinkTaps(), {
      wrapper: inWindow('w4', url),
    });
    await first.unmount();
    await renderHook(() => useLinkTaps(), {
      wrapper: inWindow('w4', url, true),
    });
    expect(mockOpen).toHaveBeenCalledTimes(2);
    expect(mockOpen).toHaveBeenLastCalledWith(
      { type: 'file', id: 'f2' },
      { restored: true },
    );
  });

  it('counts what a window only comes back to as restored', async () => {
    // After a relaunch, the scene says the link is its own restoration.
    await renderHook(() => useLinkTaps(), {
      wrapper: inWindow('w5', getTargetUrl({ type: 'notice', id: 'n1' }), true),
    });
    expect(mockOpen).toHaveBeenCalledWith(
      { type: 'notice', id: 'n1' },
      { restored: true },
    );
  });

  it('opens a link that reached the window before it listened', async () => {
    // The Mac opened the window for a link, which arrived after it connected.
    Windows.takeEarlyLink.mockReturnValueOnce(
      getTargetUrl({ type: 'assignment', id: 'a1' }),
    );
    await renderHook(() => useLinkTaps(), {
      // Asked for, whatever the window comes back to.
      wrapper: inWindow('w6', getTargetUrl({ type: 'file', id: 'f1' }), true),
    });
    expect(Windows.takeEarlyLink).toHaveBeenCalledWith('w6');
    expect(mockOpen).toHaveBeenCalledTimes(1);
    expect(mockOpen).toHaveBeenCalledWith(
      { type: 'assignment', id: 'a1' },
      { restored: false },
    );
  });

  it('opens a link only in the window it was delivered to', async () => {
    await renderHook(() => useLinkTaps(), { wrapper: inWindow('w2') });
    await renderHook(() => useLinkTaps(), { wrapper: inWindow('w3') });
    Windows.targetWindowId.mockReturnValue('w3');
    const url = getTargetUrl({ type: 'file', id: 'f1' });
    await act(() =>
      addEventListener.mock.calls.forEach(([, listener]) =>
        (listener as (event: { url: string }) => void)({ url }),
      ),
    );
    expect(mockOpen).toHaveBeenCalledTimes(1);
  });
});
