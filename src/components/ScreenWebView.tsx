import type { ReactNode, Ref } from 'react';
import { scrollInsetBehavior } from 'constants/scrollInsetBehavior';
import { StyleSheet } from 'react-native';
import WebView, { type WebViewProps } from 'react-native-webview';
import PageProgressBar from 'components/PageProgressBar';
import { t } from 'helpers/i18n';
import SafeArea from 'components/SafeArea';
import StatusView from 'components/StatusView';
import useWebViewProgress from 'hooks/useWebViewProgress';
import useWebViewRecovery from 'hooks/useWebViewRecovery';
import { isApple } from 'helpers/platform';

/**
 * A screen that is a web page (Changelog, CourseX, the SSO page): the page on
 * the screen's background, below the header and under its glass from iOS 26,
 * scrolling as Safari does on iOS, with its loading progress over its top.
 * `children` go after it, such as a toolbar; `loading` says whether a page is
 * partly loaded.
 */
const ScreenWebView: React.FC<
  Omit<WebViewProps, 'children'> & {
    ref?: Ref<WebView>;
    children?: (state: { loading: boolean }) => ReactNode;
  }
> = ({ ref, children, style, onLoadProgress, ...props }) => {
  const progress = useWebViewProgress();
  const recovery = useWebViewRecovery();
  return (
    <SafeArea>
      {progress.loading ? (
        <PageProgressBar
          progress={progress.progress}
          accessibilityLabel={t('a11yLoading')}
        />
      ) : null}
      {recovery.failed ? (
        <StatusView
          testID="page-failed"
          icon="error"
          title={t('pageLoadFailedTitle')}
          description={t('pageLoadFailedDescription')}
          actions={[{ label: t('tryAgain'), onPress: recovery.retry }]}
        />
      ) : (
        <WebView
          key={recovery.key}
          ref={ref}
          {...recovery.handlers}
          style={[styles.webView, style]}
          // The library makes phone numbers links by default (WebKit doesn't).
          dataDetectorTypes={isApple() ? 'none' : undefined}
          decelerationRate={isApple() ? 'normal' : undefined}
          contentInsetAdjustmentBehavior={scrollInsetBehavior}
          // React Native's own inset adds the screen's safe area to
          // `contentInset`, on top of the system's adjustment above, which
          // would count the header and the home indicator twice.
          automaticallyAdjustContentInsets={false}
          onLoadProgress={event => {
            progress.onLoadProgress(event);
            onLoadProgress?.(event);
          }}
          {...props}
        />
      )}
      {children?.({ loading: progress.loading })}
    </SafeArea>
  );
};

const styles = StyleSheet.create({
  webView: {
    backgroundColor: 'transparent',
  },
});

export default ScreenWebView;
