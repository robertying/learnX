import { Platform, Text } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import * as Updates from 'expo-updates';
import { SafeAreaFrameContext } from 'react-native-safe-area-context';
import Navigation from 'navigation';
import { OTA_AWAY_MS, updateOnReturn } from 'services/ota';
import { resetReloadHolds } from 'services/reload';
import {
  getLastNavigatorScreens,
  parseNavigatorConfig,
} from 'test-utils/mocks/navigator';

jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: require('test-utils/mocks/navigator')
    .createNavigator,
}));
jest.mock('navigation/MainTab', () => () => null);
jest.mock('navigation/DetailStack', () => ({
  renderDetailContainer: () => {
    const { Text: RNText } = require('react-native');
    return <RNText>detail stack</RNText>;
  },
}));
jest.mock('navigation/stacks', () => ({
  AssignmentSubmissionStack: () => null,
  CourseInformationStack: () => null,
  CourseXStack: () => null,
  LoginStack: () => null,
  SearchStack: () => null,
  SemesterSelectionStack: () => null,
  WhatsNewStack: () => null,
}));
jest.mock('screens/Setup', () => () => null);
jest.mock('services/crashReporting', () => ({ trackScreen: jest.fn() }));

let mockNativeSplit = true;
jest.mock('navigation/layout', () => ({
  initialTab: 'TodayStack',
  get nativeSplit() {
    return mockNativeSplit;
  },
}));

const config = () =>
  parseNavigatorConfig(screen.getAllByTestId('navigator').at(-1)!);
const names = () => config().screens.map(s => s.name);

afterEach(() => {
  mockNativeSplit = true;
  resetReloadHolds();
});

// The reload would close the page, with what was typed or chosen on it, and
// reopen only the page under it.
it('lets no update start on return while a page over the window is open', async () => {
  jest.replaceProperty(Updates, 'isEnabled', true);
  await render(<Navigation showMain />);
  const screens = getLastNavigatorScreens();
  expect(screens.filter(s => s.layout).map(s => s.name)).toEqual([
    'CourseInformationStack',
    'CourseXStack',
    'SearchStack',
    'SemesterSelectionStack',
    'AssignmentSubmissionStack',
    'Setup',
    'WhatsNewStack',
  ]);
  for (const { layout } of screens.filter(s => s.layout)) {
    const page = await render(layout!({ children: <Text>page</Text> }));
    expect(screen.getByText('page')).toBeOnTheScreen();
    await expect(updateOnReturn(OTA_AWAY_MS, true)).resolves.toBe(false);
    await act(() => page.unmount());
  }
  await expect(updateOnReturn(OTA_AWAY_MS, true)).resolves.toBe(true);
});

describe('with the native split (iOS, iPadOS and Mac)', () => {
  it('shows only the login without a session', async () => {
    await render(<Navigation showMain={false} />);
    expect(names()).toEqual(['LoginStack']);
    expect(config().screenOptions).toEqual({
      headerShown: false,
      presentation: 'transparentModal',
    });
  });

  it('shows the tabs with their modal stacks and launch sheets', async () => {
    await render(<Navigation showMain />);
    expect(names()).toEqual([
      'MainTab',
      'CourseInformationStack',
      'CourseXStack',
      'SearchStack',
      'SemesterSelectionStack',
      'AssignmentSubmissionStack',
      'Setup',
      'WhatsNewStack',
    ]);
    const setup = config().screens[6];
    expect(setup.groupOptions).toEqual({
      presentation: 'formSheet',
      sheetAllowedDetents: [1],
    });
    // A course's information in half the window, or all of it once pulled up.
    expect(config().screens[1].options).toEqual({
      presentation: 'formSheet',
      sheetAllowedDetents: [0.5, 1],
      sheetGrabberVisible: true,
    });
    // Search, CourseX, the semesters and a submission in page sheets.
    for (const index of [2, 3, 4, 5]) {
      expect(config().screens[index].groupOptions).toEqual(
        Platform.OS === 'ios'
          ? { presentation: 'pageSheet' }
          : { gestureEnabled: false },
      );
    }
  });
});

describe('on Android', () => {
  beforeEach(() => {
    mockNativeSplit = false;
  });

  it('slides the login up over the whole window', async () => {
    await render(<Navigation showMain={false} />);
    expect(config().screens).toEqual([
      expect.objectContaining({
        name: 'LoginStack',
        options: { animation: 'slide_from_bottom', gestureEnabled: false },
      }),
    ]);
  });

  it('shows the main UI with the modals and sheets over the whole window', async () => {
    await render(<Navigation showMain />);
    expect(names()).toEqual([
      'Main',
      'CourseInformationStack',
      'CourseXStack',
      'SearchStack',
      'SemesterSelectionStack',
      'AssignmentSubmissionStack',
      'Setup',
      'WhatsNewStack',
    ]);
    expect(config().screens[0].options).toEqual({
      animationTypeForReplace: 'pop',
    });
  });

  const renderMain = async (width: number) => {
    await render(<Navigation showMain />);
    const AndroidMain = getLastNavigatorScreens()[0].component as React.FC;
    await render(
      <SafeAreaFrameContext.Provider value={{ x: 0, y: 0, width, height: 800 }}>
        <AndroidMain />
      </SafeAreaFrameContext.Provider>,
    );
  };

  it('puts the detail pane beside the list in a wide window', async () => {
    await renderMain(1000);
    // Only the tabs inside the split: the modals cover the whole window.
    expect(names()).toEqual(['MainTab']);
    expect(screen.getByText('detail stack')).toBeTruthy();
  });

  it('shows the list alone in a narrow window', async () => {
    await renderMain(400);
    expect(screen.queryByText('detail stack')).toBeNull();
    expect(
      screen.getByText('detail stack', { includeHiddenElements: true }),
    ).toBeTruthy();
  });
});
