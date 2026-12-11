import { useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type WebView from 'react-native-webview';
import type { WebViewNavigation } from 'react-native-webview';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import ScreenWebView from 'components/ScreenWebView';
import BrowserToolbar from 'components/BrowserToolbar';
import { openLink } from 'helpers/openLink';
import Urls from 'constants/Urls';
import useReloadHold from 'hooks/useReloadHold';
import { CourseXParamList } from 'navigation/types';

type Props = NativeStackScreenProps<CourseXParamList, 'CourseX'>;

const CourseX: React.FC<Props> = ({ route }) => {
  const courseId = route.params?.id ?? '';
  const pageUrl =
    Urls.courseX + (courseId ? `/${encodeURIComponent(courseId)}` : '');

  // The page is browsed and typed in (a review): a waiting over-the-air
  // update would reload it away, also in a split view's detail pane.
  useReloadHold(true);

  const webViewRef = useRef<WebView | null>(null);
  // The page shown, once the web view reports it.
  const [currentUrl, setCurrentUrl] = useState(pageUrl);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [toolbarOverlap, setToolbarOverlap] = useState(0);
  const insets = useSafeAreaInsets();

  const handleNavigation = (e: WebViewNavigation) => {
    setCurrentUrl(e.url);
    setCanGoBack(e.canGoBack);
    setCanGoForward(e.canGoForward);
  };

  return (
    <ScreenWebView
      ref={webViewRef}
      source={{ uri: pageUrl }}
      originWhitelist={['https://']}
      // The iOS toolbar floats over the page, so the page scrolls clear of
      // it too; the automatic inset already covers the bottom safe area.
      contentInset={{ bottom: Math.max(0, toolbarOverlap - insets.bottom) }}
      onNavigationStateChange={handleNavigation}
    >
      {({ loading }) => (
        <BrowserToolbar
          canGoBack={canGoBack}
          canGoForward={canGoForward}
          loading={loading}
          onBack={() => webViewRef.current?.goBack()}
          onForward={() => webViewRef.current?.goForward()}
          onReload={() => webViewRef.current?.reload()}
          onOpenInBrowser={() => openLink(currentUrl)}
          onOverlapChange={setToolbarOverlap}
        />
      )}
    </ScreenWebView>
  );
};

export default CourseX;
