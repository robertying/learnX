// The Calendar & Reminders settings actions, as plain async functions that
// resolve to the toast to show. hooks/useCalendarSync adds loading state.
import type { Dayjs } from 'dayjs';
import type { ExportRange } from 'services/calendar/electronExport';
import type { ToastType } from 'components/Toast';
import { ensureSession } from 'data/source';
import { fetchCalendarRange } from 'data/schedule';
import { Assignment } from 'data/types/state';
import {
  exportSyncedCalendarsToICS,
  removeCalendars,
  requireAssignmentAccess,
  requirePermission,
  saveAssignmentsToReminderOrCalendar,
} from 'services/calendar/calendars';
import { saveClassesToCalendar } from 'services/calendar/classes';
import { setLastSynced } from 'data/calendarSync';
import { getCalendarErrorCode } from 'services/calendar/errors';
import { getDefaultCalendarRange } from 'helpers/calendar/range';
import { exportTextFile } from 'services/files/share';
import { t, TextKey } from 'helpers/i18n';
import { recordError } from 'services/crashReporting';
import { isAndroid, isElectron } from 'helpers/platform';

export interface ToastMessage {
  text: string;
  type: ToastType;
}

/**
 * A failure without a reason of its own to show: the toast says only what
 * failed, in the app's language, as the error's text is often the system's
 * or a library's English. The error goes to crash reports instead.
 */
const reportFailure = (key: TextKey, err: unknown): ToastMessage => {
  recordError(err);
  return { text: t(key), type: 'error' };
};

/** Android has no "full access" to calendars and needs no restart once allowed. */
const buildNoPermissionToast = (
  key:
    | 'assignmentSyncNoCalendarPermission'
    | 'scheduleSyncNoCalendarPermission'
    | 'deleteFailedNoCalendarPermission'
    | 'calendarExportNoCalendarPermission',
): ToastMessage => ({
  text: t(isAndroid() ? (`${key}Android` as TextKey) : key),
  type: 'error',
});

/** An Android device with no calendar provider (`services/calendar/calendars`). */
const buildNoProviderToast = (): ToastMessage => ({
  text: t('noCalendarProvider'),
  type: 'error',
});

export const buildCourseSyncErrorToast = (err: unknown): ToastMessage => {
  switch (getCalendarErrorCode(err)) {
    case 'calendarPermission':
      return buildNoPermissionToast('scheduleSyncNoCalendarPermission');
    case 'noSource':
      return { text: t('missingCalendarSource'), type: 'error' };
    case 'noProvider':
      return buildNoProviderToast();
    default:
      return { text: t('scheduleSyncRepetitiveError'), type: 'error' };
  }
};

export const buildAssignmentSyncErrorToast = (err: unknown): ToastMessage => {
  switch (getCalendarErrorCode(err)) {
    case 'calendarPermission':
      return buildNoPermissionToast('assignmentSyncNoCalendarPermission');
    case 'reminderPermission':
      return { text: t('assignmentSyncNoReminderPermission'), type: 'error' };
    case 'noSource':
      return { text: t('missingCalendarSource'), type: 'error' };
    case 'noProvider':
      return buildNoProviderToast();
    default:
      return reportFailure('assignmentSyncFailed', err);
  }
};

export const buildCalendarExportErrorToast = (err: unknown): ToastMessage => {
  switch (getCalendarErrorCode(err)) {
    case 'calendarPermission':
      return buildNoPermissionToast('calendarExportNoCalendarPermission');
    case 'noProvider':
      return buildNoProviderToast();
    case 'noEvents':
      return {
        text: isElectron()
          ? t('calendarExportNoEventElectron')
          : t('calendarExportNoEvent'),
        type: 'warning',
      };
    default:
      return reportFailure('calendarExportFailed', err);
  }
};

export const buildCalendarDeleteErrorToast = (err: unknown): ToastMessage => {
  switch (getCalendarErrorCode(err)) {
    case 'calendarPermission':
      return buildNoPermissionToast('deleteFailedNoCalendarPermission');
    case 'reminderPermission':
      return { text: t('deleteFailedNoReminderPermission'), type: 'error' };
    case 'noProvider':
      return buildNoProviderToast();
    default:
      return reportFailure('deleteFailed', err);
  }
};

/**
 * Fetches the course schedule in the range afresh, through the same week
 * queries as Today's timetable, and writes it to the calendar. The days then
 * follow the timetable and the class settings (services/calendar/classes).
 */
export const syncCourseSchedule = async (
  start: Dayjs,
  end: Dayjs,
  graduate: boolean,
): Promise<ToastMessage> => {
  try {
    await ensureSession();

    // Week by week, as Today's timetable; it rejects only when every week
    // failed, and the calendar keeps its entries for the weeks that did.
    const { classes, failedRanges } = await fetchCalendarRange(
      start,
      end,
      graduate,
      { fresh: true },
    );

    if (classes.length === 0 && failedRanges.length === 0) {
      return { text: t('scheduleSyncNoClasses'), type: 'warning' };
    }
    await saveClassesToCalendar(
      classes,
      {
        first: start.format('YYYY-MM-DD'),
        last: end.format('YYYY-MM-DD'),
        graduate,
      },
      failedRanges,
    );
    setLastSynced('courseSchedule');
    if (failedRanges.length > 0) {
      return { text: t('scheduleSyncPartial'), type: 'warning' };
    }
    return { text: t('scheduleSyncSucceeded'), type: 'success' };
  } catch (err) {
    return buildCourseSyncErrorToast(err);
  }
};

/**
 * Asks for the calendar access course calendar sync needs, as the user turns
 * it on; the writes follow the setting (services/calendar/classes). The toast
 * to show when the access is denied.
 */
export const allowCourseCalendarSync = async (): Promise<
  ToastMessage | undefined
> => {
  try {
    await requirePermission('calendar', { ask: true });
  } catch (err) {
    return buildCourseSyncErrorToast(err);
  }
};

/**
 * Writes assignments to the calendar or reminders and deletes the entries of
 * `removed` (archived or hidden); a toast only on failure
 */
export const syncAssignments = async (
  type: 'calendar' | 'reminder',
  assignments: Assignment[],
  removed: string[] = [],
  {
    automatic = false,
  }: {
    /**
     * Started by the app, not the user: it doesn't ask for the permission,
     * and without it skips quietly (Settings › Calendar says so at the top),
     * as it does on a device with no calendar to write to.
     */
    automatic?: boolean;
  } = {},
): Promise<ToastMessage | undefined> => {
  try {
    await saveAssignmentsToReminderOrCalendar(type, assignments, removed, {
      ask: !automatic,
    });
    setLastSynced(type);
  } catch (err) {
    const code = getCalendarErrorCode(err);
    if (
      automatic &&
      (code === 'calendarPermission' ||
        code === 'reminderPermission' ||
        code === 'noProvider')
    ) {
      return undefined;
    }
    return buildAssignmentSyncErrorToast(err);
  }
};

/**
 * Asks for the access assignment sync to the calendar or Reminders needs, as
 * the user turns it on; the sync itself follows the setting
 * (services/surfaces). The toast to show when the access is denied.
 */
export const allowAssignmentSync = async (
  type: 'calendar' | 'reminder',
): Promise<ToastMessage | undefined> => {
  try {
    await requireAssignmentAccess(type, { ask: true });
  } catch (err) {
    return buildAssignmentSyncErrorToast(err);
  }
};

/**
 * Shares (or on Mac, saves where people pick) the synced calendars as
 * learnX.ics. The Electron app, which has no calendar to sync, saves the
 * classes and assignments themselves, in `range` (by default today and the
 * next four weeks).
 */
export const exportCalendars = async (
  range?: ExportRange,
): Promise<ToastMessage | undefined> => {
  const build = isElectron()
    ? // Required only here, so the phones' bundles leave it out.
      async () => {
        const electronExport =
          require('services/calendar/electronExport') as typeof import('services/calendar/electronExport');
        return electronExport.buildElectronICS(
          range ?? getDefaultCalendarRange(),
        );
      }
    : async () => ({
        ics: await exportSyncedCalendarsToICS(),
        missingClasses: 'none' as const,
      });
  try {
    const { ics, missingClasses } = await build();
    const name = 'learnX.ics';
    if (await exportTextFile(name, ics, 'text/calendar')) {
      switch (missingClasses) {
        case 'none':
          return { text: t('saveFileSucceeded', { name }), type: 'success' };
        case 'someWeeks':
          return {
            text: t('calendarExportPartial', { name }),
            type: 'warning',
          };
        case 'all':
          return {
            text: t('calendarExportWithoutClasses', { name }),
            type: 'warning',
          };
      }
    }
  } catch (err) {
    return buildCalendarExportErrorToast(err);
  }
};

export const deleteCalendars = async (): Promise<ToastMessage> => {
  try {
    await removeCalendars();
    return { text: t('deleteSucceeded'), type: 'success' };
  } catch (err) {
    return buildCalendarDeleteErrorToast(err);
  }
};
