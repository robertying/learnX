import { Alert, Linking, Platform } from 'react-native';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import DeviceInfo from 'constants/DeviceInfo';
import { useAppStateStore } from 'data/appState';
import { initialAuth, useAuthStore } from 'data/auth';
import { useCredentialsStore } from 'data/credentials';
import { logout } from 'data/login';
import { userQuery } from 'data/queries';
import { clearQueryCache, queryClient } from 'data/queryClient';
import { getSettings, resetSettings } from 'data/settings';
import { t } from 'helpers/i18n';
import * as whatsNew from 'helpers/whatsNew';
import { setServerWritesAllowed } from 'helpers/serverWrites';
import useAvailableUpdate from 'hooks/useAvailableUpdate';
import useLoginItem from 'hooks/useLoginItem';
import useAppLanguage from 'hooks/useAppLanguage';
import { useDetailRoot, useShowDetail } from 'hooks/useDetailNavigator';
import Settings from 'screens/Settings';
import { installsUpdate, installUpdate } from 'services/update';
import { buildScreenProps } from 'test-utils/screenProps';

jest.mock('data/login', () => ({ logout: jest.fn() }));
jest.mock('hooks/useAvailableUpdate', () => jest.fn(() => null));
jest.mock('hooks/useLoginItem', () => jest.fn(() => null));
jest.mock('hooks/useAppLanguage', () => jest.fn(() => null));
jest.mock('services/update', () => ({
  ...jest.requireActual<typeof import('services/update')>('services/update'),
  installsUpdate: jest.fn(() => false),
  installUpdate: jest.fn(),
}));
const mockShow = jest.fn();
jest.mock('hooks/useDetailNavigator', () => ({
  ...jest.requireActual('hooks/useDetailNavigator'),
  useShowDetail: jest.fn(() => mockShow),
  useDetailRoot: jest.fn(() => undefined),
}));

const navigation = { navigate: jest.fn() };

const renderScreen = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <Settings {...buildScreenProps({ navigation })} />
    </QueryClientProvider>,
  );

const credentials = (username: string) =>
  useCredentialsStore.setState({
    credentials: {
      username,
      password: 'p',
      fingerPrint: '',
      fingerGenPrint: '',
      fingerGenPrint3: '',
    },
  });

beforeEach(() => {
  clearQueryCache();
  credentials('2020000000');
  jest.mocked(useLoginItem).mockReturnValue(null);
  jest.mocked(useAppLanguage).mockReturnValue(null);
  useAppStateStore.setState({
    courseSharingSeen: false,
    changelogSeenVersion: DeviceInfo.appVersion(),
  });
});

afterEach(() =>
  act(() => {
    useAuthStore.setState(initialAuth);
    useCredentialsStore.setState({ credentials: null });
    setServerWritesAllowed(false);
  }),
);

it("shows the user's name and department, or the username before they load", async () => {
  await renderScreen();
  expect(screen.getByText('2020000000')).toBeTruthy();

  await act(() => {
    useAuthStore.setState({ loggedIn: true });
    queryClient.setQueryData(userQuery.queryKey, {
      name: '张三',
      department: '计算机系',
    } as never);
  });
  await renderScreen();
  expect(screen.getByText('张三')).toBeTruthy();
  expect(screen.getByText('计算机系')).toBeTruthy();
});

it('picks the graduate timetable', async () => {
  resetSettings();
  await renderScreen();
  await fireEvent(
    screen.getByRole('switch', { name: t('graduate') }),
    'valueChange',
    true,
  );
  expect(getSettings().graduate).toBe(true);
});

it('logs out only once confirmed', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await renderScreen();
  await userEvent.press(screen.getByTestId('settings-logout'));
  const buttons = alert.mock.calls[0][2]!;
  expect(logout).not.toHaveBeenCalled();
  buttons[1].onPress!();
  expect(logout).toHaveBeenCalled();
});

it('opens each page in the detail view', async () => {
  const user = userEvent.setup();
  await renderScreen();
  const pages = {
    semester: 'SemesterSelection',
    calendarsAndReminders: 'CalendarSettings',
    downloads: 'Downloads',
    swipeActions: 'SwipeActions',
    notifications: 'NotificationSettings',
    courseInformationSharing: 'CourseInformationSharing',
    changelog: 'Changelog',
    becomeMaintainer: 'Maintainer',
    helpAndFeedback: 'Help',
    about: 'About',
  } as const;
  for (const [label, page] of Object.entries(pages)) {
    await user.press(screen.getByText(t(label as keyof typeof pages)));
    expect(mockShow).toHaveBeenLastCalledWith(page);
  }
  expect(useShowDetail).toHaveBeenCalledWith(navigation);
});

it('shows the page open beside Settings as selected', async () => {
  jest.mocked(useDetailRoot).mockReturnValue({ name: 'NotificationSettings' });
  await renderScreen();
  expect(
    screen.getByRole('button', { name: t('notifications'), selected: true }),
  ).toBeTruthy();
  expect(
    screen.getByRole('button', { name: t('downloads'), selected: false }),
  ).toBeTruthy();
});

it('leaves out Swipe Actions on Mac, which has no swipe', async () => {
  jest.spyOn(DeviceInfo, 'isMac').mockReturnValue(true);
  await renderScreen();
  expect(screen.queryByText(t('swipeActions'))).toBeNull();
  jest.restoreAllMocks();
});

it("opens What's New as a sheet, at this install's newest", async () => {
  jest
    .spyOn(whatsNew, 'findWhatsNew')
    .mockReturnValue({ version: '19.0.0', highlights: [] });
  await renderScreen();
  await userEvent.press(screen.getByTestId('settings-whats-new'));
  expect(navigation.navigate).toHaveBeenCalledWith('WhatsNewStack', {
    screen: 'WhatsNew',
    params: { version: '19.0.0' },
  });
});

it("previews the newest What's New in debug builds, which predate it", async () => {
  jest.spyOn(whatsNew, 'findWhatsNew').mockReturnValue(null);
  await renderScreen();
  await userEvent.press(screen.getByTestId('settings-whats-new'));
  expect(navigation.navigate).toHaveBeenCalledWith('WhatsNewStack', {
    screen: 'WhatsNew',
    params: { version: whatsNew.releases[0].version, preview: true },
  });

  jest.replaceProperty(
    globalThis as unknown as { __DEV__: boolean },
    '__DEV__',
    false,
  );
  await renderScreen();
  expect(screen.queryByTestId('settings-whats-new')).toBeNull();
});

it('marks course sharing never opened', async () => {
  await renderScreen();
  expect(screen.getAllByLabelText(t('a11yNewBadge'))).toHaveLength(1);
  await act(() => useAppStateStore.setState({ courseSharingSeen: true }));
  await renderScreen();
  expect(screen.queryAllByLabelText(t('a11yNewBadge'))).toHaveLength(0);
});

it("marks the changelog of a version whose changelog wasn't opened", async () => {
  await act(() =>
    useAppStateStore.setState({
      courseSharingSeen: true,
      changelogSeenVersion: '0.0.1',
    }),
  );
  await renderScreen();
  expect(
    within(screen.getByTestId('settings-changelog')).getByLabelText(
      t('a11yNewBadge'),
    ),
  ).toBeTruthy();
});

it('links a newer Android release', async () => {
  jest.mocked(useAvailableUpdate).mockReturnValue({
    version: '20.0.0',
    url: 'https://mirror/learnX.apk',
  });
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  await renderScreen();
  await userEvent.press(
    screen.getByText(t('updateAvailable', { version: '20.0.0' })),
  );
  expect(open).toHaveBeenCalledWith('https://mirror/learnX.apk');
  jest.mocked(useAvailableUpdate).mockReturnValue(null);
});

it('shows how far an update has come in its row', async () => {
  jest.mocked(useAvailableUpdate).mockReturnValue({
    version: '20.0.0',
    url: 'https://mirror/learnX.apk',
    sha256: 'abc',
  });
  jest.mocked(installsUpdate).mockReturnValue(true);
  jest.mocked(installUpdate).mockImplementation((_, { onProgress } = {}) => {
    onProgress?.(0.42);
    return new Promise(() => {});
  });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await renderScreen();
  await userEvent.press(screen.getByTestId('settings-update'));
  const buttons = alert.mock.lastCall?.[2] ?? [];
  await act(async () =>
    buttons.find(button => button.text === t('update'))?.onPress?.(),
  );
  expect(
    screen.getByText(t('updateDownloading', { percent: 42 })),
  ).toBeTruthy();
  // The confirmation's changelog button opens it in the detail pane.
  buttons.find(button => button.text === t('viewChangelog'))?.onPress?.();
  expect(mockShow).toHaveBeenCalledWith('Changelog');
  jest.mocked(useAvailableUpdate).mockReturnValue(null);
  jest.mocked(installsUpdate).mockReturnValue(false);
});

describe('Start at login', () => {
  it('is left out where it isn’t offered', async () => {
    await renderScreen();
    expect(screen.queryByTestId('settings-start-at-login')).toBeNull();
  });

  it('shows the system’s state and changes it', async () => {
    const set = jest.fn();
    jest.mocked(useLoginItem).mockReturnValue({ enabled: false, set });
    await renderScreen();
    // The Mac's: Open at Login, in the menu bar.
    expect(screen.getByText(t('openAtLoginCaption'))).toBeTruthy();
    await fireEvent(
      screen.getByTestId('settings-start-at-login'),
      'valueChange',
      true,
    );
    expect(set).toHaveBeenCalledWith(true);
  });

  it('says the Electron app starts in the tray', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    jest
      .mocked(useLoginItem)
      .mockReturnValue({ enabled: true, set: jest.fn() });
    await renderScreen();
    expect(screen.getByText(t('startAtLoginCaption'))).toBeTruthy();
  });
});

describe('Language', () => {
  it('is left out where the system has a per-app language', async () => {
    await renderScreen();
    expect(screen.queryByTestId('settings-language')).toBeNull();
  });

  it('opens its page where learnX has its own', async () => {
    jest.mocked(useAppLanguage).mockReturnValue({
      language: 'system',
      set: jest.fn(),
      relaunch: jest.fn(),
    });
    await renderScreen();
    await userEvent.press(screen.getByTestId('settings-language'));
    expect(mockShow).toHaveBeenCalledWith('LanguageSettings');
  });
});
