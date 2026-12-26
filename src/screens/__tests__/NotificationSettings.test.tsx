import { Platform } from 'react-native';
import {
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { toast } from 'components/Toast';
import DeviceInfo from 'constants/DeviceInfo';
import { getSettings, resetSettings, setSetting } from 'data/settings';
import { t } from 'helpers/i18n';
import { syncedToggles } from 'helpers/notificationToggles';
import { openSystemSettings } from 'helpers/systemSettings';
import useNotificationPermission from 'hooks/useNotificationPermission';
import NotificationSettings from 'screens/NotificationSettings';
import { checksForUpdates } from 'services/updateNotifications';
import { buildScreenProps } from 'test-utils/screenProps';

jest.mock('components/Toast', () => ({ toast: jest.fn() }));
jest.mock('hooks/useNotificationPermission', () => jest.fn());
jest.mock('helpers/systemSettings', () => ({ openSystemSettings: jest.fn() }));
jest.mock('services/updateNotifications', () => ({
  checksForUpdates: jest.fn(() => false),
}));

const request = jest.fn(async () => true);
const requestExact = jest.fn();
const permission = (
  overrides: Partial<ReturnType<typeof useNotificationPermission>> = {},
) =>
  jest.mocked(useNotificationPermission).mockReturnValue({
    permission: 'granted',
    request,
    exactAlarms: true,
    requestExact,
    backgroundRefresh: 'on',
    liveActivities: null,
    ...overrides,
  });

const renderScreen = () =>
  render(<NotificationSettings {...buildScreenProps()} />);

const toggle = (key: string, value: boolean) =>
  fireEvent(screen.getByTestId(`notifications-${key}`), 'valueChange', value);

beforeEach(() => {
  resetSettings();
  permission();
  jest.mocked(checksForUpdates).mockReturnValue(false);
});

it('turns a notification on once the permission is granted', async () => {
  await renderScreen();
  await toggle('files', true);
  expect(request).toHaveBeenCalled();
  expect(getSettings().notifications.files).toBe(true);
});

it('keeps it on and says why when the permission is denied', async () => {
  request.mockResolvedValueOnce(false);
  await renderScreen();
  await toggle('notices', true);
  expect(getSettings().notifications.notices).toBe(true);
  expect(toast).toHaveBeenCalledWith(
    t('notificationPermissionDenied'),
    'error',
  );
});

it('turns one off without asking', async () => {
  setSetting('notifications', { ...getSettings().notifications, grades: true });
  await renderScreen();
  await toggle('grades', false);
  expect(request).not.toHaveBeenCalled();
  expect(getSettings().notifications.grades).toBe(false);
});

it('shows the reminder offset while reminders are on', async () => {
  await renderScreen();
  expect(screen.queryByText(t('deadlineReminderOffset'))).toBeNull();
  await toggle('deadlineReminders', true);
  expect(screen.getByText(t('deadlineReminderOffset'))).toBeTruthy();
});

it('offers exact reminders when Android holds them back', async () => {
  permission({ exactAlarms: false });
  setSetting('notifications', {
    ...getSettings().notifications,
    deadlineReminders: true,
  });
  await renderScreen();
  expect(
    screen.getByText(t('exactRemindersCaption'), { exact: false }),
  ).toBeTruthy();
  await userEvent.press(screen.getByText(t('allowExactReminders')));
  expect(requestExact).toHaveBeenCalled();
});

it('says first when something on is blocked, and asks while it can', async () => {
  permission({ permission: 'undetermined' });
  await renderScreen();
  expect(screen.queryByText(t('allowNotifications'))).toBeNull();
  await screen.unmount();
  setSetting('notifications', { ...getSettings().notifications, files: true });
  await renderScreen();
  expect(screen.getByText(t('notificationsOffCaption'))).toBeTruthy();
  await userEvent.press(screen.getByText(t('allowNotifications')));
  expect(request).toHaveBeenCalled();
  expect(openSystemSettings).not.toHaveBeenCalled();
});

it('opens the system settings once it can no longer ask', async () => {
  permission({ permission: 'denied' });
  setSetting('notifications', { ...getSettings().notifications, files: true });
  await renderScreen();
  await userEvent.press(screen.getByText(t('allowNotifications')));
  expect(openSystemSettings).toHaveBeenCalledWith('notifications');
  expect(request).not.toHaveBeenCalled();
});

it('opens the system notification settings', async () => {
  await renderScreen();
  expect(screen.getByText(t('notificationAccessCaption'))).toBeTruthy();
  await userEvent.press(screen.getByText(t('openSystemSettings')));
  expect(openSystemSettings).toHaveBeenCalledWith('notifications');
});

it('changes the reminder offset', async () => {
  setSetting('notifications', {
    ...getSettings().notifications,
    deadlineReminders: true,
  });
  await renderScreen();
  await fireEvent(
    screen.getByLabelText(t('deadlineReminderOffset')),
    'valueChange',
    30,
  );
  expect(getSettings().notifications.deadlineReminderOffset).toBe(30);
});

it('puts class reminders before the assignment rows, as Calendar does', async () => {
  await renderScreen();
  const switches = screen
    .getAllByRole('switch')
    .map(item => item.props.accessibilityLabel);
  expect(switches.indexOf(t('notifyClassReminders'))).toBeLessThan(
    switches.indexOf(t('notifyDeadlineReminders')),
  );
  expect(screen.getByText(t('notifyClassRemindersCaption'))).toBeTruthy();
});

it('turns class reminders on and changes their offset', async () => {
  await renderScreen();
  expect(screen.queryByText(t('classReminderOffset'))).toBeNull();
  await toggle('classReminders', true);
  expect(getSettings().notifications.classReminders).toBe(true);
  await fireEvent(
    screen.getByLabelText(t('classReminderOffset')),
    'valueChange',
    10,
  );
  expect(getSettings().notifications.classReminderOffset).toBe(10);
});

it('keeps a number still being typed when its row goes', async () => {
  await renderScreen();
  await toggle('classReminders', true);
  await fireEvent.changeText(
    screen.getByLabelText(t('classReminderOffset')),
    '130',
  );
  expect(getSettings().notifications.classReminderOffset).toBe(15);
  await toggle('classReminders', false);
  expect(getSettings().notifications).toMatchObject({
    classReminders: false,
    classReminderOffset: 130,
  });
});

it('turns the Live Activity on with class reminders, where iOS can schedule it', async () => {
  jest.spyOn(DeviceInfo, 'hasScheduledLiveActivities').mockReturnValue(true);
  await renderScreen();
  expect(screen.queryByLabelText(t('liveActivity'))).toBeNull();
  await toggle('classReminders', true);
  expect(getSettings().notifications.classLiveActivity).toBe(true);
  await toggle('classLiveActivity', false);
  expect(getSettings().notifications.classLiveActivity).toBe(false);
  expect(
    screen.getByText(t('liveActivityCaption'), { exact: false }),
  ).toBeTruthy();
});

it('says when Live Activities are off in the system settings and opens them', async () => {
  jest.spyOn(DeviceInfo, 'hasScheduledLiveActivities').mockReturnValue(true);
  permission({ liveActivities: false });
  await renderScreen();
  // Nothing is blocked while the class reminders are off.
  expect(screen.queryByTestId('live-activities-allow')).toBeNull();
  await toggle('classReminders', true);
  expect(
    screen.getByText(t('liveActivitiesOffCaption'), { exact: false }),
  ).toBeTruthy();
  await userEvent.press(screen.getByText(t('allowLiveActivities')));
  expect(openSystemSettings).toHaveBeenCalledWith('liveActivities');

  await toggle('classLiveActivity', false);
  expect(screen.queryByTestId('live-activities-allow')).toBeNull();
});

it('promises no notification instead while those are off too', async () => {
  jest.spyOn(DeviceInfo, 'hasScheduledLiveActivities').mockReturnValue(true);
  permission({ permission: 'denied', liveActivities: false });
  setSetting('notifications', {
    ...getSettings().notifications,
    classReminders: true,
  });
  await renderScreen();
  expect(
    screen.getByText(t('liveActivitiesAndNotificationsOffCaption'), {
      exact: false,
    }),
  ).toBeTruthy();
  expect(
    screen.queryByText(t('liveActivitiesOffCaption'), { exact: false }),
  ).toBeNull();
});

it('offers exact reminders for class reminders too', async () => {
  permission({ exactAlarms: false });
  setSetting('notifications', {
    ...getSettings().notifications,
    classReminders: true,
  });
  await renderScreen();
  expect(screen.getByText(t('allowExactReminders'))).toBeTruthy();
});

it('toggles group submissions', async () => {
  await renderScreen();
  await toggle('groupSubmissions', true);
  expect(getSettings().notifications.groupSubmissions).toBe(true);
});

it('says when the Electron app notifies, with no system settings to open', async () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  setSetting('notifications', {
    ...getSettings().notifications,
    deadlineReminders: true,
  });
  await renderScreen();
  expect(screen.getByText(t('electronNotificationsCaption'))).toBeTruthy();
  expect(
    screen.getByText(t('notifyDeadlineRemindersCaptionElectron')),
  ).toBeTruthy();
  expect(screen.queryByText(t('openSystemSettings'))).toBeNull();
});

it('says the Mac checks while learnX runs', async () => {
  jest.spyOn(DeviceInfo, 'isMac').mockReturnValue(true);
  await renderScreen();
  expect(screen.getByText(t('macNotificationsCaption'))).toBeTruthy();
  expect(screen.queryByText(t('notificationsCaption'))).toBeNull();
});

describe('background refresh', () => {
  const turnOnFiles = () =>
    setSetting('notifications', {
      ...getSettings().notifications,
      files: true,
    });

  it('says when it is off and opens the system settings', async () => {
    permission({ backgroundRefresh: 'off' });
    turnOnFiles();
    await renderScreen();
    expect(screen.getByText(t('backgroundRefreshOffCaption'))).toBeTruthy();
    await userEvent.press(screen.getByText(t('allowBackgroundRefresh')));
    expect(openSystemSettings).toHaveBeenCalledWith('backgroundRefresh');
  });

  it('says so on Android in its own words', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    permission({ backgroundRefresh: 'off' });
    turnOnFiles();
    await renderScreen();
    expect(
      screen.getByText(t('backgroundUsageRestrictedCaption')),
    ).toBeTruthy();
    expect(screen.getByText(t('allowBackgroundUsage'))).toBeTruthy();
  });

  it('only explains when the device does not allow it', async () => {
    permission({ backgroundRefresh: 'managed' });
    turnOnFiles();
    await renderScreen();
    expect(screen.getByText(t('backgroundRefreshManagedCaption'))).toBeTruthy();
    expect(screen.queryByTestId('background-refresh-allow')).toBeNull();
  });

  it.each(['on', 'lowPower', null] as const)(
    'says nothing when it is %s',
    async backgroundRefresh => {
      permission({ backgroundRefresh });
      turnOnFiles();
      await renderScreen();
      expect(screen.queryByTestId('background-refresh-allow')).toBeNull();
      expect(screen.queryByText(t('backgroundRefreshOffCaption'))).toBeNull();
      expect(
        screen.queryByText(t('backgroundRefreshManagedCaption')),
      ).toBeNull();
    },
  );

  it('says nothing when only reminders are on, which still come', async () => {
    permission({ backgroundRefresh: 'off' });
    setSetting('notifications', {
      ...getSettings().notifications,
      ...Object.fromEntries(syncedToggles.map(key => [key, false])),
      deadlineReminders: true,
      classReminders: true,
    });
    await renderScreen();
    expect(screen.queryByTestId('background-refresh-allow')).toBeNull();
  });

  it('waits for notifications to be allowed first', async () => {
    permission({ permission: 'denied', backgroundRefresh: 'off' });
    turnOnFiles();
    await renderScreen();
    expect(screen.getByTestId('notifications-allow')).toBeTruthy();
    expect(screen.queryByTestId('background-refresh-allow')).toBeNull();
  });
});

describe('New Versions', () => {
  it('is hidden where the stores update learnX', async () => {
    permission({ permission: 'undetermined' });
    await renderScreen();
    expect(screen.queryByTestId('notifications-appUpdates')).toBeNull();
    // On by default, but not shown: nothing to turn on.
    expect(screen.queryByTestId('notifications-allow')).toBeNull();
  });

  it('is on by default where learnX updates itself', async () => {
    jest.mocked(checksForUpdates).mockReturnValue(true);
    permission({ permission: 'undetermined' });
    await renderScreen();
    expect(
      screen.getByRole('switch', { name: t('notifyAppUpdates') }),
    ).toBeChecked();
    expect(screen.getByTestId('notifications-allow')).toBeTruthy();
  });
});
