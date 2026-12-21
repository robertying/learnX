import { Linking } from 'react-native';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import * as Updates from 'expo-updates';
import { OTA_AWAY_MS, updateOnReturn } from 'services/ota';
import CourseX from 'screens/CourseX';
import { buildScreenProps } from 'test-utils/screenProps';

const mockWebView = {
  goBack: jest.fn(),
  goForward: jest.fn(),
  reload: jest.fn(),
};
let mockProps: Record<string, any> = {};
let mockMounts = 0;
jest.mock('react-native-webview', () => {
  const { forwardRef, useEffect, useImperativeHandle } = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: forwardRef((props: object, ref: unknown) => {
      mockProps = props;
      useImperativeHandle(ref, () => mockWebView);
      useEffect(() => {
        mockMounts++;
      }, []);
      return <View testID="webview" />;
    }),
  };
});

const renderScreen = (params?: { id: string }) =>
  render(<CourseX {...buildScreenProps({ route: { params } })} />);

const navigate = (state: object) =>
  act(() =>
    mockProps.onNavigationStateChange({
      url: 'https://tsinghua.app/courses',
      canGoBack: false,
      canGoForward: false,
      ...state,
    }),
  );
const loadProgress = (progress: number) =>
  act(() => mockProps.onLoadProgress({ nativeEvent: { progress } }));

it("opens CourseX at the course's page, or its list without one", async () => {
  await renderScreen({ id: 'c1' });
  expect(mockProps.source.uri).toBe('https://tsinghua.app/courses/c1');
  await renderScreen();
  expect(mockProps.source.uri).toBe('https://tsinghua.app/courses');
  await renderScreen({ id: '../a?b' });
  expect(mockProps.source.uri).toBe('https://tsinghua.app/courses/..%2Fa%3Fb');
});

it('goes back and forward only where the page can', async () => {
  const user = userEvent.setup();
  await renderScreen();
  expect(screen.getByTestId('courseXBack')).toBeDisabled();
  expect(screen.getByTestId('courseXForward')).toBeDisabled();

  await navigate({ canGoBack: true, canGoForward: true });
  await user.press(screen.getByTestId('courseXBack'));
  expect(mockWebView.goBack).toHaveBeenCalled();
  await user.press(screen.getByTestId('courseXForward'));
  expect(mockWebView.goForward).toHaveBeenCalled();
});

it('shows the progress while loading, without reloading or opening meanwhile', async () => {
  const user = userEvent.setup();
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  await renderScreen();
  expect(screen.queryByTestId('progress')).toBeNull();

  await loadProgress(0.456);
  expect(screen.getByTestId('progress')).toHaveAccessibilityValue({ now: 46 });
  expect(screen.getByTestId('courseXReload')).toBeDisabled();
  expect(screen.getByTestId('courseXOpen')).toBeDisabled();

  await loadProgress(1);
  expect(screen.queryByTestId('progress')).toBeNull();
  await navigate({ url: 'https://tsinghua.app/courses/c2' });
  await user.press(screen.getByTestId('courseXReload'));
  expect(mockWebView.reload).toHaveBeenCalled();
  await user.press(screen.getByTestId('courseXOpen'));
  expect(openURL).toHaveBeenCalledWith('https://tsinghua.app/courses/c2');
});

it('keeps the page clear of the floating toolbar', async () => {
  await renderScreen();
  expect(mockProps.contentInset).toEqual({ bottom: 0 });
  // Only the system's adjustment adds the safe area, so it isn't added twice.
  expect(mockProps.contentInsetAdjustmentBehavior).toBe('automatic');
  expect(mockProps.automaticallyAdjustContentInsets).toBe(false);
});

it("opens the course's page in the browser before the page says where it is", async () => {
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  await renderScreen({ id: 'c1' });
  await userEvent.press(screen.getByTestId('courseXOpen'));
  expect(openURL).toHaveBeenCalledWith('https://tsinghua.app/courses/c1');
});

it('replaces a web view whose page process ended, on iOS and Android', async () => {
  const user = userEvent.setup();
  await renderScreen({ id: 'c1' });
  const mounts = mockMounts;
  await act(() => mockProps.onContentProcessDidTerminate());
  await act(() => mockProps.onRenderProcessGone({ nativeEvent: {} }));
  expect(mockMounts).toBe(mounts + 2);
  expect(mockProps.source.uri).toBe('https://tsinghua.app/courses/c1');
  // The toolbar works on the new web view.
  await user.press(screen.getByTestId('courseXReload'));
  expect(mockWebView.reload).toHaveBeenCalled();
});

// Also in a split view's detail pane, where no sheet holds it.
it('lets no update start on return while the page is open', async () => {
  jest.replaceProperty(Updates, 'isEnabled', true);
  const { unmount } = await renderScreen();
  await expect(updateOnReturn(OTA_AWAY_MS, true)).resolves.toBe(false);
  await act(() => unmount());
  await expect(updateOnReturn(OTA_AWAY_MS, true)).resolves.toBe(true);
});

it('shows a failure with Try Again once the page keeps ending', async () => {
  const user = userEvent.setup();
  await renderScreen({ id: 'c1' });
  for (let i = 0; i < 4; i++) {
    await act(() => mockProps.onContentProcessDidTerminate());
  }
  // The dead web view is gone; the toolbar stays.
  expect(screen.queryByTestId('webview')).toBeNull();
  expect(screen.getByTestId('page-failed')).toBeOnTheScreen();
  expect(screen.getByTestId('courseXReload')).toBeOnTheScreen();

  const mounts = mockMounts;
  await user.press(screen.getByText('Try Again'));
  expect(mockMounts).toBe(mounts + 1);
  expect(screen.queryByTestId('page-failed')).toBeNull();
  expect(mockProps.source.uri).toBe('https://tsinghua.app/courses/c1');
});
