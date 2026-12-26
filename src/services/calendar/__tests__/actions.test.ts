import { Platform } from 'react-native';
import dayjs from 'dayjs';
import { resetCalendarSync, useCalendarSyncStore } from 'data/calendarSync';
import { ensureSession } from 'data/source';
import { fetchCalendarRange } from 'data/schedule';
import { getDefaultCalendarRange } from 'helpers/calendar/range';
import { Assignment } from 'data/types/state';
import {
  allowAssignmentSync,
  allowCourseCalendarSync,
  buildAssignmentSyncErrorToast,
  buildCalendarDeleteErrorToast,
  buildCalendarExportErrorToast,
  buildCourseSyncErrorToast,
  deleteCalendars,
  exportCalendars,
  syncAssignments,
  syncCourseSchedule,
} from 'services/calendar/actions';
import {
  exportSyncedCalendarsToICS,
  removeCalendars,
  requireAssignmentAccess,
  requirePermission,
  saveAssignmentsToReminderOrCalendar,
} from 'services/calendar/calendars';
import { saveClassesToCalendar } from 'services/calendar/classes';
import { exportTextFile } from 'services/files/share';
import { CalendarError, CalendarErrorCode } from 'services/calendar/errors';
import { t } from 'helpers/i18n';
import { recordError } from 'services/crashReporting';

jest.mock('data/source', () => ({
  ensureSession: jest.fn(async () => {}),
}));
jest.mock('data/schedule', () => ({ fetchCalendarRange: jest.fn() }));
jest.mock('services/calendar/calendars', () => ({
  exportSyncedCalendarsToICS: jest.fn(),
  removeCalendars: jest.fn(),
  requireAssignmentAccess: jest.fn(async () => {}),
  requirePermission: jest.fn(async () => {}),
  saveAssignmentsToReminderOrCalendar: jest.fn(),
}));
jest.mock('services/calendar/classes', () => ({
  saveClassesToCalendar: jest.fn(),
}));
jest.mock('services/files/share', () => ({ exportTextFile: jest.fn() }));
jest.mock('services/crashReporting', () => ({ recordError: jest.fn() }));
jest.mock('services/calendar/electronExport', () => ({
  buildElectronICS: jest.fn(async () => ({
    ics: 'ELECTRON ICS',
    missingClasses: 'none',
  })),
}));

beforeEach(() => {
  jest.mocked(saveClassesToCalendar).mockReset();
  jest.mocked(saveAssignmentsToReminderOrCalendar).mockReset();
});

const fail = (code: CalendarErrorCode) => async () => {
  throw new CalendarError(code);
};

describe('error toasts', () => {
  const error = (code: CalendarErrorCode) => new CalendarError(code);

  it('maps course sync errors', () => {
    expect(buildCourseSyncErrorToast(error('calendarPermission'))).toEqual({
      text: t('scheduleSyncNoCalendarPermission'),
      type: 'error',
    });
    expect(buildCourseSyncErrorToast(error('noSource'))).toEqual({
      text: t('missingCalendarSource'),
      type: 'error',
    });
    expect(buildCourseSyncErrorToast(new Error('Network'))).toEqual({
      text: t('scheduleSyncRepetitiveError'),
      type: 'error',
    });
  });

  it('maps assignment sync errors, including the native permission error', () => {
    const noCalendar = {
      text: t('assignmentSyncNoCalendarPermission'),
      type: 'error',
    };
    expect(buildAssignmentSyncErrorToast(error('calendarPermission'))).toEqual(
      noCalendar,
    );
    // expo-calendar's own, when the permission goes between check and write
    for (const code of ['E_MISSING_PERMISSIONS', 'ERR_MISSING_PERMISSIONS']) {
      expect(
        buildAssignmentSyncErrorToast(
          Object.assign(new Error('Denied'), { code }),
        ),
      ).toEqual(noCalendar);
    }
    expect(buildAssignmentSyncErrorToast(error('reminderPermission'))).toEqual({
      text: t('assignmentSyncNoReminderPermission'),
      type: 'error',
    });
    expect(buildAssignmentSyncErrorToast(error('noSource'))).toEqual({
      text: t('missingCalendarSource'),
      type: 'error',
    });
    expect(buildAssignmentSyncErrorToast(new Error('Boom'))).toEqual({
      text: t('assignmentSyncFailed'),
      type: 'error',
    });
  });

  it('maps export errors', () => {
    expect(buildCalendarExportErrorToast(error('calendarPermission'))).toEqual({
      text: t('calendarExportNoCalendarPermission'),
      type: 'error',
    });
    expect(buildCalendarExportErrorToast(error('noEvents'))).toEqual({
      text: t('calendarExportNoEvent'),
      type: 'warning',
    });
    expect(buildCalendarExportErrorToast(new Error('Boom'))).toEqual({
      text: t('calendarExportFailed'),
      type: 'error',
    });
  });

  it('maps delete errors', () => {
    expect(buildCalendarDeleteErrorToast(error('calendarPermission'))).toEqual({
      text: t('deleteFailedNoCalendarPermission'),
      type: 'error',
    });
    expect(buildCalendarDeleteErrorToast(error('reminderPermission'))).toEqual({
      text: t('deleteFailedNoReminderPermission'),
      type: 'error',
    });
    expect(buildCalendarDeleteErrorToast(new Error('Boom'))).toEqual({
      text: t('deleteFailed'),
      type: 'error',
    });
  });

  it('says a device has no calendar provider, without a report', () => {
    const noProvider = { text: t('noCalendarProvider'), type: 'error' };
    for (const toast of [
      buildCourseSyncErrorToast,
      buildAssignmentSyncErrorToast,
      buildCalendarExportErrorToast,
      buildCalendarDeleteErrorToast,
    ]) {
      expect(toast(error('noProvider'))).toEqual(noProvider);
    }
    expect(recordError).not.toHaveBeenCalled();
  });

  it('says only what failed when what was thrown is not an Error', () => {
    expect(buildAssignmentSyncErrorToast('Boom')).toEqual({
      text: t('assignmentSyncFailed'),
      type: 'error',
    });
  });
});

describe('syncCourseSchedule', () => {
  const start = dayjs('2026-03-01');
  const end = dayjs('2026-03-28');

  it('fetches the range and saves the events', async () => {
    const events = [{ courseName: 'Calculus' }];
    jest
      .mocked(fetchCalendarRange)
      .mockResolvedValue({ classes: events, failedRanges: [] } as never);

    await expect(syncCourseSchedule(start, end, true)).resolves.toEqual({
      text: t('scheduleSyncSucceeded'),
      type: 'success',
    });
    expect(ensureSession).toHaveBeenCalled();
    expect(fetchCalendarRange).toHaveBeenCalledWith(start, end, true, {
      fresh: true,
    });
    expect(saveClassesToCalendar).toHaveBeenCalledWith(
      events,
      { first: '2026-03-01', last: '2026-03-28', graduate: true },
      [],
    );
    expect(
      useCalendarSyncStore.getState().lastSynced?.courseSchedule,
    ).toBeGreaterThan(0);
  });

  it('saves the weeks that came back and warns about the rest', async () => {
    const events = [{ courseName: 'Calculus' }];
    const failedRanges = [{ startDate: '20260315', endDate: '20260328' }];
    jest
      .mocked(fetchCalendarRange)
      .mockResolvedValue({ classes: events, failedRanges } as never);

    await expect(syncCourseSchedule(start, end, false)).resolves.toEqual({
      text: t('scheduleSyncPartial'),
      type: 'warning',
    });
    expect(saveClassesToCalendar).toHaveBeenCalledWith(
      events,
      { first: '2026-03-01', last: '2026-03-28', graduate: false },
      failedRanges,
    );
  });

  it('warns when there are no courses', async () => {
    jest
      .mocked(fetchCalendarRange)
      .mockResolvedValue({ classes: [], failedRanges: [] });

    await expect(syncCourseSchedule(start, end, false)).resolves.toEqual({
      text: t('scheduleSyncNoClasses'),
      type: 'warning',
    });
    expect(saveClassesToCalendar).not.toHaveBeenCalled();
  });

  it('turns failures into toasts', async () => {
    jest
      .mocked(fetchCalendarRange)
      .mockResolvedValue({ classes: [{}], failedRanges: [] } as never);
    jest
      .mocked(saveClassesToCalendar)
      .mockImplementation(fail('calendarPermission'));

    await expect(syncCourseSchedule(start, end, false)).resolves.toEqual({
      text: t('scheduleSyncNoCalendarPermission'),
      type: 'error',
    });
  });
});

describe('syncAssignments', () => {
  beforeEach(() => resetCalendarSync());

  it('saves and shows nothing on success', async () => {
    const assignments = [{ id: 'a1' }] as Assignment[];
    await expect(
      syncAssignments('reminder', assignments),
    ).resolves.toBeUndefined();
    expect(saveAssignmentsToReminderOrCalendar).toHaveBeenCalledWith(
      'reminder',
      assignments,
      [],
      { ask: true },
    );
    expect(useCalendarSyncStore.getState().lastSynced).toEqual({
      reminder: expect.any(Number),
    });
  });

  it('turns failures into toasts', async () => {
    jest
      .mocked(saveAssignmentsToReminderOrCalendar)
      .mockImplementation(fail('noSource'));
    await expect(syncAssignments('calendar', [])).resolves.toEqual({
      text: t('missingCalendarSource'),
      type: 'error',
    });
    expect(useCalendarSyncStore.getState().lastSynced).toBeUndefined();
  });

  it("skips quietly without access when the app started it, and doesn't ask", async () => {
    jest
      .mocked(saveAssignmentsToReminderOrCalendar)
      .mockImplementation(fail('calendarPermission'));
    await expect(
      syncAssignments('calendar', [], [], { automatic: true }),
    ).resolves.toBeUndefined();
    expect(saveAssignmentsToReminderOrCalendar).toHaveBeenLastCalledWith(
      'calendar',
      [],
      [],
      { ask: false },
    );
    // Nor on a device with no calendar to write to.
    jest
      .mocked(saveAssignmentsToReminderOrCalendar)
      .mockImplementation(fail('noProvider'));
    await expect(
      syncAssignments('calendar', [], [], { automatic: true }),
    ).resolves.toBeUndefined();
    // Other failures still show.
    jest
      .mocked(saveAssignmentsToReminderOrCalendar)
      .mockImplementation(fail('noSource'));
    await expect(
      syncAssignments('calendar', [], [], { automatic: true }),
    ).resolves.toMatchObject({ type: 'error' });
  });
});

describe('allowAssignmentSync', () => {
  it('asks for the access and has nothing to say once allowed', async () => {
    await expect(allowAssignmentSync('reminder')).resolves.toBeUndefined();
    expect(requireAssignmentAccess).toHaveBeenCalledWith('reminder', {
      ask: true,
    });
  });

  it('says why when the access is denied', async () => {
    jest
      .mocked(requireAssignmentAccess)
      .mockImplementationOnce(fail('reminderPermission'));
    await expect(allowAssignmentSync('reminder')).resolves.toEqual({
      text: t('assignmentSyncNoReminderPermission'),
      type: 'error',
    });
  });
});

describe('allowCourseCalendarSync', () => {
  it('asks for calendar access, and says why when it is denied', async () => {
    await expect(allowCourseCalendarSync()).resolves.toBeUndefined();
    expect(requirePermission).toHaveBeenCalledWith('calendar', { ask: true });
    jest
      .mocked(requirePermission)
      .mockImplementationOnce(fail('calendarPermission'));
    await expect(allowCourseCalendarSync()).resolves.toEqual(
      buildCourseSyncErrorToast(new CalendarError('calendarPermission')),
    );
  });
});

describe('exportCalendars', () => {
  it("saves learnX's own classes and assignments in the Electron app", async () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    jest.mocked(exportTextFile).mockResolvedValueOnce(true);
    await expect(exportCalendars()).resolves.toEqual({
      text: t('saveFileSucceeded', { name: 'learnX.ics' }),
      type: 'success',
    });
    expect(exportTextFile).toHaveBeenCalledWith(
      'learnX.ics',
      'ELECTRON ICS',
      'text/calendar',
    );
    expect(exportSyncedCalendarsToICS).not.toHaveBeenCalled();
    const { buildElectronICS } = jest.requireMock(
      'services/calendar/electronExport',
    );
    // Today and the next four weeks, unless dates were picked.
    expect(buildElectronICS).toHaveBeenLastCalledWith(
      getDefaultCalendarRange(),
    );
    const range = { start: dayjs('2026-11-18'), end: dayjs('2026-11-30') };
    await exportCalendars(range);
    expect(buildElectronICS).toHaveBeenLastCalledWith(range);
  });

  it.each([
    ['all', 'calendarExportWithoutClasses'],
    ['someWeeks', 'calendarExportPartial'],
  ] as const)(
    'says when the Electron app saved it missing %s classes',
    async (missingClasses, text) => {
      jest.replaceProperty(Platform, 'OS', 'web');
      const { buildElectronICS } = jest.requireMock(
        'services/calendar/electronExport',
      );
      jest
        .mocked(buildElectronICS)
        .mockResolvedValueOnce({ ics: 'ICS', missingClasses });
      jest.mocked(exportTextFile).mockResolvedValueOnce(true);
      await expect(exportCalendars()).resolves.toEqual({
        text: t(text, { name: 'learnX.ics' }),
        type: 'warning',
      });
    },
  );

  it('says what the Electron app had nothing to export', () => {
    jest.replaceProperty(Platform, 'OS', 'web');
    expect(
      buildCalendarExportErrorToast(new CalendarError('noEvents')),
    ).toEqual({
      text: t('calendarExportNoEventElectron'),
      type: 'warning',
    });
  });

  it('says when learnX.ics was saved on Mac', async () => {
    jest.mocked(exportSyncedCalendarsToICS).mockResolvedValue('ICS');
    jest.mocked(exportTextFile).mockResolvedValueOnce(true);

    await expect(exportCalendars()).resolves.toEqual({
      text: t('saveFileSucceeded', { name: 'learnX.ics' }),
      type: 'success',
    });
  });

  it('exports learnX.ics without a toast otherwise', async () => {
    jest.mocked(exportSyncedCalendarsToICS).mockResolvedValue('ICS');

    await expect(exportCalendars()).resolves.toBeUndefined();
    expect(exportTextFile).toHaveBeenCalledWith(
      'learnX.ics',
      'ICS',
      'text/calendar',
    );
  });

  it('turns failures into toasts', async () => {
    jest
      .mocked(exportSyncedCalendarsToICS)
      .mockImplementation(fail('noEvents'));

    await expect(exportCalendars()).resolves.toEqual({
      text: t('calendarExportNoEvent'),
      type: 'warning',
    });
    expect(exportTextFile).not.toHaveBeenCalled();
  });
});

describe('deleteCalendars', () => {
  it('reports success and failure', async () => {
    await expect(deleteCalendars()).resolves.toEqual({
      text: t('deleteSucceeded'),
      type: 'success',
    });

    jest.mocked(removeCalendars).mockImplementation(fail('reminderPermission'));
    await expect(deleteCalendars()).resolves.toEqual({
      text: t('deleteFailedNoReminderPermission'),
      type: 'error',
    });
  });
});
