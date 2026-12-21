// The Electron app's calendar export: Windows and Linux have no calendar on
// the device for learnX to sync to, so Export builds the .ics file from
// learnX's own data, as the calendar sync would write it on the phone.
import dayjs from 'dayjs';
import { ensureSession } from 'data/source';
import { assignmentsQuery } from 'data/content';
import { getCachedCourses } from 'data/queries';
import { queryClient } from 'data/queryClient';
import { fetchCalendarRange } from 'data/schedule';
import { getSettings } from 'data/settings';
import { getUserData } from 'data/userData';
import {
  buildAssignmentEventDetails,
  buildAssignmentEventInputs,
  buildCourseEventDetails,
  dedupeAndSortICSEvents,
  exportCalendarName,
  toICSEvent,
} from 'helpers/calendar/details';
import { buildICS, ICSEvent } from 'helpers/calendar/ics';
import { isShownBy } from 'helpers/shown';
import { CalendarError } from 'services/calendar/errors';

type EventDetails = ReturnType<typeof buildCourseEventDetails>;

/** An event as the export writes it; the builders set every field it reads. */
const buildICSEvent = (id: string, details: EventDetails, isCourse: boolean) =>
  toICSEvent(
    { id, allDay: false, ...details } as Parameters<typeof toICSEvent>[0],
    isCourse,
  );

/** The days an export covers, from the start of `start` to the end of `end`. */
export interface ExportRange {
  start: dayjs.Dayjs;
  end: dayjs.Dayjs;
}

const isInRange = (time: dayjs.Dayjs, { start, end }: ExportRange) =>
  !time.isBefore(start.startOf('day')) && !time.isAfter(end.endOf('day'));

/**
 * The open assignments the Assignments tab shows (none archived or in a
 * hidden course) due in `range`, as events ending at their deadlines.
 */
const buildAssignmentEvents = (
  range: ExportRange,
  now: dayjs.Dayjs,
): ICSEvent[] => {
  const { currentSemester, hiddenCourses, archived } = getUserData();
  const assignments =
    (currentSemester &&
      queryClient.getQueryData(assignmentsQuery(currentSemester).queryKey)) ||
    [];
  const settings = getSettings();
  return buildAssignmentEventInputs(
    assignments.filter(isShownBy(hiddenCourses, archived.assignment)),
    getCachedCourses(),
    now,
  )
    .filter(input => isInRange(input.dueDate, range))
    .map(input =>
      buildICSEvent(
        `assignment-${input.assignmentId}`,
        buildAssignmentEventDetails(settings, input),
        false,
      ),
    );
};

/**
 * Which classes an export leaves out: none, those of the weeks the timetable
 * couldn't be fetched for, or all of them (it couldn't be fetched at all).
 */
export type MissingClasses = 'none' | 'someWeeks' | 'all';

/** The classes in `range`, fetched week by week, and whether weeks failed. */
const buildClassEvents = async ({
  start,
  end,
}: ExportRange): Promise<{ events: ICSEvent[]; someWeeksFailed: boolean }> => {
  const settings = getSettings();
  const { classes, failedRanges } = await fetchCalendarRange(
    start.startOf('day'),
    end.endOf('day'),
    settings.graduate,
  );
  const courses = getCachedCourses();
  return {
    events: classes.map(c =>
      buildICSEvent('', buildCourseEventDetails(c, settings, courses), true),
    ),
    someWeeksFailed: failedRanges.length > 0,
  };
};

/**
 * The classes and the open assignments in `range` as an .ics calendar.
 * Rejects with `noEvents` when there's nothing to export; classes the
 * timetable couldn't be fetched for are left out, which `missingClasses`
 * says.
 */
export const buildElectronICS = async (
  range: ExportRange,
  now = dayjs(),
): Promise<{ ics: string; missingClasses: MissingClasses }> => {
  const assignments = buildAssignmentEvents(range, now);
  let classes: ICSEvent[] = [];
  let missingClasses: MissingClasses = 'none';
  try {
    await ensureSession();
    const fetched = await buildClassEvents(range);
    classes = fetched.events;
    if (fetched.someWeeksFailed) {
      missingClasses = 'someWeeks';
    }
  } catch (error) {
    if (assignments.length === 0) {
      throw error;
    }
    missingClasses = 'all';
  }
  const events = [...classes, ...assignments];
  if (events.length === 0) {
    throw new CalendarError('noEvents');
  }
  return {
    ics: buildICS(exportCalendarName, dedupeAndSortICSEvents(events)),
    missingClasses,
  };
};
