import { Linking, PixelRatio, Platform } from 'react-native';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import type { WebViewProps } from 'react-native-webview';
import CookieManager from '@preeternal/react-native-cookie-manager';
import AutoHeightWebView, {
  type AutoHeightWebViewProps,
} from 'components/AutoHeightWebView';
import { recordError } from 'services/crashReporting';
import { getScriptNonce } from 'helpers/webContent';

const { runInNewContext } = require('node:vm');

jest.mock('services/crashReporting', () => ({ recordError: jest.fn() }));
// The native web view, as a view that keeps its props.
let mockMounts = 0;
jest.mock('react-native-webview', () => {
  const { useEffect } = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: function MockWebView(props: object) {
      useEffect(() => {
        mockMounts++;
      }, []);
      return <View testID="webview" {...props} />;
    },
  };
});

const learn = 'https://learn.tsinghua.edu.cn';
const webView = () => screen.getByTestId('webview').props as WebViewProps;
const height = () => (webView().style as { height: number }[]).flat()[0].height;

const renderView = async (props: AutoHeightWebViewProps = {}) => {
  await render(<AutoHeightWebView source={{ html: '<p>Hi</p>' }} {...props} />);
  // Lets the cookie copy finish.
  await act(async () => {});
};

it('loads HTML at the Web Learning root, with the session cookies', async () => {
  jest.mocked(CookieManager.get).mockResolvedValueOnce({
    JSESSIONID: { name: 'JSESSIONID', value: 'abc', sameSite: 'none' },
    XSRF: { name: 'XSRF', value: 'x' },
  } as never);
  await renderView();
  expect(webView().source).toEqual({
    baseUrl: learn,
    headers: { Cookie: 'JSESSIONID=abc; XSRF=x' },
    html: '<p>Hi</p>',
  });
  // A cross-site cookie must be secure for the web view to send it.
  expect(CookieManager.set).toHaveBeenCalledWith(
    learn,
    expect.objectContaining({ name: 'JSESSIONID', secure: true }),
    true,
  );
});

it('records a cookie store failure and loads without cookies', async () => {
  jest.mocked(CookieManager.get).mockRejectedValueOnce(new Error('store'));
  await renderView({ source: { uri: `${learn}/page` } });
  expect(recordError).toHaveBeenCalledWith(new Error('store'));
  expect(webView().source).toEqual({
    baseUrl: undefined,
    headers: { Cookie: '' },
    uri: `${learn}/page`,
  });
});

it('leaves phone numbers in the page as text', async () => {
  await renderView();
  expect(webView().dataDetectorTypes).toBe('none');
});

it('has no room of its own to scroll vertically', async () => {
  await renderView();
  expect(webView().automaticallyAdjustContentInsets).toBe(false);
});

it.each(['loading', 'interactive', 'complete'])(
  "frees the content's heights and reports its height when it starts on a page that is %s",
  async readyState => {
    await renderView();
    const box = { style: { overflowY: 'auto', height: '200px' } };
    const page = {
      getBoundingClientRect: () => ({ height: box.style.height ? 200 : 900 }),
      scrollHeight: 0,
    };
    const listeners: Record<string, () => void> = {};
    const postMessage = jest.fn();
    const observe = jest.fn();
    class ResizeObserver {
      observe = observe;
    }
    runInNewContext(webView().injectedJavaScriptBeforeContentLoaded!, {
      window: {
        ReactNativeWebView: { postMessage },
        ResizeObserver,
        addEventListener: () => {},
      },
      ResizeObserver,
      document: {
        readyState,
        documentElement: page,
        body: page,
        getElementById: () => null,
        querySelectorAll: () => [box],
        addEventListener: (type: string, listener: () => void) => {
          listeners[type] = listener;
        },
      },
    });
    listeners.DOMContentLoaded?.();
    expect(postMessage).toHaveBeenLastCalledWith('900');
    expect(observe).toHaveBeenCalledTimes(2);
  },
);

it('grows to the height the page reports', async () => {
  await renderView();
  expect(height()).toBe(0);
  const message = (data: string) =>
    act(() => webView().onMessage!({ nativeEvent: { data } } as never));
  await message('320');
  expect(height()).toBe(320);
  await message('nonsense');
  await message('0');
  expect(height()).toBe(320);
});

it('stays within the height Compose can lay out on Android', async () => {
  const message = (data: string) =>
    act(() => webView().onMessage!({ nativeEvent: { data } } as never));
  jest.spyOn(PixelRatio, 'get').mockReturnValue(2.75);
  await renderView();
  await message('122355');
  expect(height()).toBe(122355);

  jest.replaceProperty(Platform, 'OS', 'android');
  await message('122356');
  expect(height()).toBe(95324);
  expect(height() * 2.75).toBeLessThan(2 ** 18 - 1);
  await message('500');
  expect(height()).toBe(500);
});

it('waits for the session cookies before loading', async () => {
  let resolve!: (cookies: object) => void;
  jest
    .mocked(CookieManager.get)
    .mockReturnValueOnce(new Promise(r => (resolve = r)) as never);
  await render(<AutoHeightWebView source={{ html: '<p>Hi</p>' }} />);
  expect(screen.queryByTestId('webview')).toBeNull();
  await act(async () => resolve({}));
  expect(webView().source).toMatchObject({ headers: { Cookie: '' } });
});

it('is ready once the content has a height, or once loading ends', async () => {
  const onReady = jest.fn();
  const onLoadEnd = jest.fn();
  await renderView({ onReady, onLoadEnd } as WebViewProps);
  expect(onReady).not.toHaveBeenCalled();
  await act(() =>
    webView().onMessage!({ nativeEvent: { data: '0' } } as never),
  );
  expect(onReady).not.toHaveBeenCalled();
  await act(() =>
    webView().onMessage!({ nativeEvent: { data: '120' } } as never),
  );
  expect(onReady).toHaveBeenCalledTimes(1);
  await act(() => webView().onLoadEnd!({} as never));
  expect(onReady).toHaveBeenCalledTimes(1);
  expect(onLoadEnd).toHaveBeenCalled();

  // A page that never reports a height, such as one that failed.
  const failed = jest.fn();
  await renderView({ onReady: failed } as WebViewProps);
  await act(() => webView().onLoadEnd!({} as never));
  expect(failed).toHaveBeenCalledTimes(1);
});

describe('loads', () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  const shouldLoad = (request: object) =>
    webView().onShouldStartLoadWithRequest!({
      isTopFrame: true,
      ...request,
    } as never);

  it('keeps its own page on iOS and opens tapped web and mail links outside', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await renderView();
    expect(shouldLoad({ url: 'about:blank', navigationType: 'other' })).toBe(
      true,
    );
    expect(shouldLoad({ url: `${learn}/#top`, navigationType: 'other' })).toBe(
      true,
    );
    expect(
      shouldLoad({ url: 'https://evil.example', navigationType: 'other' }),
    ).toBe(false);
    expect(open).not.toHaveBeenCalled();

    expect(
      shouldLoad({ url: 'https://example.com', navigationType: 'click' }),
    ).toBe(false);
    expect(open).toHaveBeenCalledWith('https://example.com');
    shouldLoad({ url: 'intent://scan', navigationType: 'click' });
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('refuses every load the page starts on Android and opens nothing', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await renderView();
    // Android reports no taps: this may be a refresh in the content.
    expect(shouldLoad({ url: 'https://evil.example' })).toBe(false);
    expect(shouldLoad({ url: 'mailto:ta@example.com' })).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it("opens the web and mail links the page's script reports as tapped", async () => {
    await renderView();
    const tapped = (fields: object) =>
      act(() =>
        webView().onMessage!({
          nativeEvent: {
            data: JSON.stringify({
              type: 'link',
              key: getScriptNonce(),
              ...fields,
            }),
          },
        } as never),
      );
    await tapped({ url: 'mailto:ta@example.com' });
    expect(open).toHaveBeenCalledWith('mailto:ta@example.com');
    await tapped({ url: 'intent://scan' });
    // A frame inside the content doesn't know the key.
    await tapped({ url: 'https://evil.example', key: 'guess' });
    expect(open).toHaveBeenCalledTimes(1);
    expect(height()).toBe(0);
  });

  it('leaves frames inside the page alone', async () => {
    await renderView();
    expect(
      shouldLoad({ url: 'https://video.example', isTopFrame: false }),
    ).toBe(true);
  });
});

it('loads the content again in a new web view after its page process ended', async () => {
  await renderView();
  const mounts = mockMounts;
  await act(async () => webView().onContentProcessDidTerminate?.({} as never));
  await act(async () => webView().onRenderProcessGone?.({} as never));
  expect(mockMounts).toBe(mounts + 2);
  expect(webView().source).toMatchObject({ html: '<p>Hi</p>' });
});

it('shows a failure with Try Again once the content keeps ending its process', async () => {
  const onReady = jest.fn();
  await renderView({ onReady });
  for (let i = 0; i < 4; i++) {
    await act(async () => webView().onRenderProcessGone?.({} as never));
  }
  expect(screen.queryByTestId('webview')).toBeNull();
  expect(screen.getByTestId('page-failed')).toBeOnTheScreen();
  // The row around it stops waiting.
  expect(onReady).toHaveBeenCalledTimes(1);

  const mounts = mockMounts;
  await userEvent.setup().press(screen.getByText('Try Again'));
  expect(mockMounts).toBe(mounts + 1);
  expect(webView().source).toMatchObject({ html: '<p>Hi</p>' });
});
