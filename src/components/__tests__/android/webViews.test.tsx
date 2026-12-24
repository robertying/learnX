import { act, render, screen } from '@testing-library/react-native';
import AutoHeightWebView from 'components/AutoHeightWebView';
import ScreenWebView from 'components/ScreenWebView';

jest.mock('services/crashReporting', () => ({ recordError: jest.fn() }));
// The native web view, as a view that keeps its props.
jest.mock('react-native-webview', () => {
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: (props: object) => <View testID="webview" {...props} />,
  };
});

// The library turns a single type into the list its native code reads only on
// iOS: a string crashes the app on Android.
it.each([
  ['AutoHeightWebView', AutoHeightWebView],
  ['ScreenWebView', ScreenWebView],
])("%s doesn't set iOS's data detectors", async (_name, WebView) => {
  await render(<WebView source={{ html: '<p>Hi</p>' }} />);
  await act(async () => {});
  expect(screen.getByTestId('webview').props.dataDetectorTypes).toBe(undefined);
});
