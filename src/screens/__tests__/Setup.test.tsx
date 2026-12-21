import { Platform } from 'react-native';
import {
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { toast } from 'components/Toast';
import { useAppStateStore } from 'data/appState';
import { getSettings, resetSettings, setSetting } from 'data/settings';
import { t } from 'helpers/i18n';
import {
  useAssignmentSync,
  useCourseScheduleSync,
} from 'hooks/useCalendarSync';
import useNotificationPermission from 'hooks/useNotificationPermission';
import Setup from 'screens/Setup';
import packageJson from '../../../package.json';
import { buildScreenProps } from 'test-utils/screenProps';

jest.mock('components/Toast', () => ({ toast: jest.fn() }));
jest.mock('hooks/useNotificationPermission', () => jest.fn());
jest.mock('hooks/useCalendarSync', () => ({
  useAssignmentSync: jest.fn(),
  useCourseScheduleSync: jest.fn(),
}));

const request = jest.fn(async () => true);
const setSyncEnabled = jest.fn(async () => {});
const setScheduleSyncEnabled = jest.fn(async () => {});
const navigation = { goBack: jest.fn() };

const renderScreen = (params?: { update?: boolean }) =>
  render(<Setup {...buildScreenProps({ navigation, route: { params } })} />);
const toggle = (label: string, value: boolean) =>
  fireEvent(screen.getByRole('switch', { name: label }), 'valueChange', value);
beforeEach(() => {
  resetSettings();
  useAppStateStore.setState({ setupSeen: false, whatsNewSeenVersion: null });
  jest.mocked(useNotificationPermission).mockReturnValue({ request } as never);
  jest.mocked(useAssignmentSync).mockReturnValue({ setSyncEnabled } as never);
  jest.mocked(useCourseScheduleSync).mockReturnValue({
    setSyncEnabled: setScheduleSyncEnabled,
  } as never);
});

it("marks itself and this version's What's New seen once shown", async () => {
  await renderScreen();
  expect(useAppStateStore.getState()).toMatchObject({
    setupSeen: true,
    whatsNewSeenVersion: packageJson.version,
  });
});

it("leaves What's New unseen after an update", async () => {
  await renderScreen({ update: true });
  expect(useAppStateStore.getState()).toMatchObject({
    setupSeen: true,
    whatsNewSeenVersion: null,
  });
});

it("groups new content in the tabs' order, then classes, assignments and calendar", async () => {
  await renderScreen();
  const titles = screen
    .getAllByRole('switch')
    .map(item => item.props.accessibilityLabel);
  expect(titles).toEqual([
    t('notifyNewNotices'),
    t('notifyNewAssignments'),
    t('notifyNewFiles'),
    t('notifyClassReminders'),
    t('notifyDeadlineReminders'),
    t('notifyGrades'),
    t('setupScheduleCalendar'),
    t('setupCalendar'),
    t('setupReminders'),
  ]);
  for (const section of [
    'setupNewContent',
    'schedule',
    'assignments',
    'calendarsAndReminders',
    'setupCaption',
  ] as const) {
    expect(screen.getByText(t(section))).toBeTruthy();
  }
});

it('offers only calendar sync on Android, which has no Reminders', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  await renderScreen();
  expect(screen.getByText(t('setupCalendarSection'))).toBeTruthy();
  expect(
    screen.getByRole('switch', { name: t('setupScheduleCalendar') }),
  ).toBeTruthy();
  expect(screen.queryByText(t('setupReminders'))).toBeNull();
});

it('turns on the chosen notifications once allowed, and closes', async () => {
  await renderScreen();
  await toggle(t('notifyNewFiles'), false);
  await toggle(t('notifyGrades'), false);
  await userEvent.press(screen.getByTestId('setup-done'));
  expect(request).toHaveBeenCalled();
  expect(getSettings().notifications).toMatchObject({
    notices: true,
    files: false,
    assignments: true,
    grades: false,
    deadlineChanges: true,
    groupSubmissions: true,
    classReminders: true,
    deadlineReminders: true,
  });
  expect(setSyncEnabled).not.toHaveBeenCalled();
  expect(setScheduleSyncEnabled).not.toHaveBeenCalled();
  expect(navigation.goBack).toHaveBeenCalled();
});

it('keeps the chosen notifications on when the permission is denied', async () => {
  request.mockResolvedValueOnce(false);
  await renderScreen();
  await userEvent.press(screen.getByTestId('setup-done'));
  expect(getSettings().notifications.notices).toBe(true);
  expect(toast).toHaveBeenCalledWith(
    t('notificationPermissionDenied'),
    'error',
  );
  expect(navigation.goBack).toHaveBeenCalled();
});

it("doesn't ask with every notification off, and turns timetable, calendar and Reminders sync on", async () => {
  await renderScreen();
  for (const label of [
    'notifyNewNotices',
    'notifyNewAssignments',
    'notifyNewFiles',
    'notifyClassReminders',
    'notifyDeadlineReminders',
    'notifyGrades',
  ] as const) {
    await toggle(t(label), false);
  }
  await toggle(t('setupScheduleCalendar'), true);
  await toggle(t('setupCalendar'), true);
  await toggle(t('setupReminders'), true);
  await userEvent.press(screen.getByTestId('setup-done'));
  expect(request).not.toHaveBeenCalled();
  expect(setScheduleSyncEnabled).toHaveBeenCalledWith(true);
  expect(setSyncEnabled).toHaveBeenCalledWith('calendar', true);
  expect(setSyncEnabled).toHaveBeenCalledWith('reminder', true);
});

it('closes before the notification permission is answered, which may never happen', async () => {
  // A Mac asks with a banner that can be ignored.
  request.mockReturnValueOnce(new Promise(() => {}));
  await renderScreen();
  await userEvent.press(screen.getByTestId('setup-done'));
  expect(request).toHaveBeenCalled();
  expect(navigation.goBack).toHaveBeenCalledTimes(1);
  expect(getSettings().notifications.notices).toBe(true);
});

it('asks for calendar and Reminders access before notifications, one at a time', async () => {
  const order: string[] = [];
  const answer = (name: string) => async () => {
    order.push(`ask ${name}`);
    await Promise.resolve();
    order.push(`answered ${name}`);
  };
  setScheduleSyncEnabled.mockImplementationOnce(answer('timetable'));
  setSyncEnabled
    .mockImplementationOnce(answer('calendar'))
    .mockImplementationOnce(answer('reminders'));
  request.mockImplementationOnce(async () => {
    order.push('ask notifications');
    return true;
  });
  await renderScreen();
  await toggle(t('setupScheduleCalendar'), true);
  await toggle(t('setupCalendar'), true);
  await toggle(t('setupReminders'), true);
  await userEvent.press(screen.getByTestId('setup-done'));
  expect(order).toEqual([
    'ask timetable',
    'answered timetable',
    'ask calendar',
    'answered calendar',
    'ask reminders',
    'answered reminders',
    'ask notifications',
  ]);
  expect(navigation.goBack).toHaveBeenCalledTimes(1);
});

it('keeps sync an earlier version turned on, without syncing again', async () => {
  setSetting('assignmentCalendarSync', true);
  setSetting('assignmentReminderSync', true);
  setSetting('courseCalendarSync', true);
  await renderScreen({ update: true });
  expect(
    screen.getByRole('switch', { name: t('setupScheduleCalendar') }),
  ).toBeChecked();
  expect(
    screen.getByRole('switch', { name: t('setupCalendar') }),
  ).toBeChecked();
  expect(
    screen.getByRole('switch', { name: t('setupReminders') }),
  ).toBeChecked();
  await userEvent.press(screen.getByTestId('setup-done'));
  expect(setSyncEnabled).not.toHaveBeenCalled();
  expect(setScheduleSyncEnabled).not.toHaveBeenCalled();
});

it('closes without changes on Not Now, on either platform', async () => {
  for (const platform of ['ios', 'android'] as const) {
    jest.replaceProperty(Platform, 'OS', platform);
    await renderScreen();
    await userEvent.press(screen.getByTestId('setup-not-now'));
  }
  expect(navigation.goBack).toHaveBeenCalledTimes(2);
  expect(request).not.toHaveBeenCalled();
  expect(getSettings().notifications.notices).toBe(false);
});

it('offers no calendar sync in the Electron app', async () => {
  jest.replaceProperty(Platform, 'OS', 'web');
  await renderScreen();
  expect(screen.queryByText(t('setupScheduleCalendar'))).toBeNull();
  expect(screen.queryByText(t('setupCalendar'))).toBeNull();
  expect(screen.getByText(t('setupCaption'))).toBeTruthy();
});
