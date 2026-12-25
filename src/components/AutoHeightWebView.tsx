import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Linking, PixelRatio } from 'react-native';
import WebView, { WebViewProps } from 'react-native-webview';
import {
  WebViewMessageEvent,
  ShouldStartLoadRequest,
  WebViewSource,
  WebViewSourceHtml,
} from 'react-native-webview/lib/WebViewTypes';
import Urls from 'constants/Urls';
import StatusView from 'components/StatusView';
import { t } from 'helpers/i18n';
import { getTappedLink } from 'helpers/webContent';
import { syncWebViewCookies } from 'services/webViewCookies';
import { isAndroid, isApple } from 'helpers/platform';
import useWebViewRecovery from 'hooks/useWebViewRecovery';

const contentHeight = require('helpers/preval/contentHeight.preval.js');

/** Whether a load is the web view's own page: HTML at Web Learning's root. */
const isOwnPage = (url: string) =>
  url.startsWith('about:') || url.replace(/\/?(#.*)?$/, '') === Urls.learn;

/**
 * The tallest a web view can be on Android, in pixels. Compose, which lays out
 * the form around it, throws on a height of 2^18 - 1 pixels or more ("Can't
 * represent a width of 0 and height of … in Constraints").
 */
const ANDROID_MAX_HEIGHT_PX = 262_142;

/** The height for a page that is `height` tall, as far as the platform can show it. */
const clampHeight = (height: number) =>
  isAndroid()
    ? Math.min(height, Math.floor(ANDROID_MAX_HEIGHT_PX / PixelRatio.get()))
    : height;

/** Opens a tapped link outside the app: only web and mail links, since course content is written by teachers. */
const openLink = (url: string) => {
  if (/^(https?|mailto):/i.test(url)) {
    Linking.openURL(url).catch(() => {});
  }
};

/**
 * Lets the content take its full height, and posts that height to React Native
 * whenever it changes.
 */
const injectedScript = `
  var lastHeight = 0;

  ${contentHeight}

  function postHeight() {
    if (!window.ReactNativeWebView?.postMessage) {
      setTimeout(postHeight, 200);
    } else {
      var height = measureContentHeight(document);
      if (height !== lastHeight) {
        lastHeight = height;
        window.ReactNativeWebView.postMessage(height.toString());
      }
    }
  }

  // Content reflows when the web view is resized (rotation, split view,
  // window resizing) or when images and such finish loading
  function observe() {
    if (!window.ResizeObserver) {
      return;
    }
    var observer = new ResizeObserver(postHeight);
    if (document.documentElement) {
      observer.observe(document.documentElement);
    }
    if (document.body) {
      observer.observe(document.body);
    }
  }

  function start() {
    freeContentHeights(document);
    observe();
    postHeight();
  }

  // Android may run this only after the page has loaded.
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
  window.addEventListener("load", postHeight);
  window.addEventListener("resize", postHeight);

  // Update height as long as there's something
  postHeight();

  true;
`;

export interface AutoHeightWebViewProps extends WebViewProps {
  /**
   * Called once the content has a height to show, or once loading ends
   * without one (an error, or an empty page).
   */
  onReady?: () => void;
}

const AutoHeightWebView: React.FC<AutoHeightWebViewProps> = ({
  onReady,
  ...props
}) => {
  const [height, setHeight] = useState(0);
  // Loading waits for the session cookies, so the page loads once with them
  // (`FormWebView` also waits for a login under way, see `useWebSession`).
  const [cookieString, setCookieString] = useState<string | null>(null);
  const ready = useRef(false);
  const recovery = useWebViewRecovery();

  const markReady = () => {
    if (!ready.current) {
      ready.current = true;
      onReady?.();
    }
  };

  const onMessage = (e: WebViewMessageEvent) => {
    const link = getTappedLink(e.nativeEvent.data);
    if (link !== undefined) {
      openLink(link);
      return;
    }
    const measuredHeight = parseInt(e.nativeEvent.data, 10);
    if (isNaN(measuredHeight) || measuredHeight < 1) {
      return;
    }
    setHeight(clampHeight(measuredHeight));
    markReady();
  };

  // A tapped link opens outside the app instead of replacing the content, and
  // nothing else replaces it or opens anything: a redirect, form or refresh in
  // the content. iOS asks about every load, the page's own too, and says which
  // came from a tap. Android asks only about loads the page starts and never
  // says which were taps, so there the page's own script reports taps as
  // messages (`preval/linkTaps.js`, read in `onMessage`) and every load it
  // asks about is refused.
  const onShouldStartLoadWithRequest = (request: ShouldStartLoadRequest) => {
    if (request.isTopFrame === false) {
      return true;
    }
    if (isApple() && request.navigationType === 'click') {
      openLink(request.url);
      return false;
    }
    // The HTML loads at its base URL.
    return isOwnPage(request.url);
  };

  useEffect(() => {
    void syncWebViewCookies().then(setCookieString);
  }, []);

  // The row's spinner ends for the failure too.
  const failed = recovery.failed;
  const reportReady = useEffectEvent(markReady);
  useEffect(() => {
    if (failed) {
      reportReady();
    }
  }, [failed]);

  if (cookieString === null) {
    return null;
  }

  if (failed) {
    return (
      <StatusView
        testID="page-failed"
        icon="error"
        title={t('pageLoadFailedTitle')}
        description={t('pageLoadFailedDescription')}
        actions={[{ label: t('tryAgain'), onPress: recovery.retry }]}
      />
    );
  }

  return (
    <WebView
      key={recovery.key}
      {...recovery.handlers}
      injectedJavaScriptBeforeContentLoaded={injectedScript}
      onMessage={onMessage}
      javaScriptEnabled
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      // Sized to its content, so the page around it scrolls vertically; it
      // only scrolls sideways itself, for wide tables and images. Without
      // the bounce, a vertical drag goes to the page.
      bounces={false}
      // iOS: React Native would pad it by the screen's safe area, which makes
      // room to scroll vertically.
      automaticallyAdjustContentInsets={false}
      directionalLockEnabled
      onShouldStartLoadWithRequest={onShouldStartLoadWithRequest}
      // The library makes phone numbers links by default (WebKit doesn't).
      dataDetectorTypes={isApple() ? 'none' : undefined}
      decelerationRate={isApple() ? 'normal' : undefined}
      originWhitelist={['*']}
      sharedCookiesEnabled
      {...props}
      onLoadEnd={event => {
        markReady();
        props.onLoadEnd?.(event);
      }}
      source={
        {
          baseUrl: (props.source as WebViewSourceHtml | undefined)?.html
            ? Urls.learn
            : undefined,
          headers: {
            Cookie: cookieString,
          },
          ...props.source,
        } as WebViewSource
      }
      style={[
        {
          height,
          backgroundColor: 'transparent',
          // Android: a web view in a scrolling parent crashes the app as it
          // scrolls unless it is drawn in its own layer, which an opacity
          // under 1 gives it.
          opacity: isAndroid() ? 0.99 : 1,
          minHeight: 1,
        },
        props.style,
      ]}
    />
  );
};

export default AutoHeightWebView;
