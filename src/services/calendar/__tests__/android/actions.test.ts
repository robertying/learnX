import { CalendarError } from 'services/calendar/errors';
import {
  buildAssignmentSyncErrorToast,
  buildCalendarDeleteErrorToast,
  buildCalendarExportErrorToast,
  buildCourseSyncErrorToast,
} from 'services/calendar/actions';
import { getCalendarSettingsTitle } from 'helpers/calendar/details';
import { t } from 'helpers/i18n';

jest.mock('data/source', () => ({
  dataSource: { getCalendar: jest.fn() },
  ensureSession: jest.fn(async () => {}),
}));
jest.mock('services/files/share', () => ({ exportTextFile: jest.fn() }));
jest.mock('services/crashReporting', () => ({ recordError: jest.fn() }));

const noCalendar = new CalendarError('calendarPermission');

it('asks for calendar access without iOS full access or a restart', () => {
  expect(buildCourseSyncErrorToast(noCalendar).text).toBe(
    t('scheduleSyncNoCalendarPermissionAndroid'),
  );
  expect(buildAssignmentSyncErrorToast(noCalendar).text).toBe(
    t('assignmentSyncNoCalendarPermissionAndroid'),
  );
  expect(buildCalendarExportErrorToast(noCalendar).text).toBe(
    t('calendarExportNoCalendarPermissionAndroid'),
  );
  expect(buildCalendarDeleteErrorToast(noCalendar).text).toBe(
    t('deleteFailedNoCalendarPermissionAndroid'),
  );
});

it('names the settings screen Calendar, without Reminders', () => {
  expect(getCalendarSettingsTitle()).toBe(t('setupCalendarSection'));
});
