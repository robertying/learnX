// The classes learnX writes to the course calendar. With course calendar sync
// on, every timetable week fetched (by Today, Schedule or Sync) is written from
// today on and kept in step with the timetable and the class settings. Sync
// fetches and writes the days the user picks, beyond the weeks Today shows.
import type * as Calendar from 'expo-calendar';
import dayjs from 'dayjs';
import {
  getCalendarSync,
  setClassWeekWritten,
  setLastSynced,
} from 'data/calendarSync';
import { getCachedCourses } from 'data/queries';
import { queryClient } from 'data/queryClient';
import { queryKeys } from 'data/queryKeys';
import {
  buildCalendarWeekQuery,
  getCurrentWeekStart,
  type FailedRange,
} from 'data/schedule';
import { getSettings } from 'data/settings';
import { SettingsState } from 'data/types/state';
import { buildCourseEventDetails } from 'helpers/calendar/details';
import { type CalendarClass, startOfWeek } from 'helpers/schedule';
import { formatBeijingDate } from 'helpers/serverTime';
import { isApple } from 'helpers/platform';
import { getUrlTarget } from 'helpers/openTarget';
import { hash } from 'helpers/text';
import {
  findCourseCalendar,
  getCourseCalendar,
  hasPermission,
  requirePermission,
} from 'services/calendar/calendars';

const toDayStart = (day: string) => new Date(`${day}T00:00:00+08:00`);
const addDays = (day: string, days: number) =>
  dayjs(day).add(days, 'day').format('YYYY-MM-DD');
const getClassDay = (c: CalendarClass) =>
  formatBeijingDate(Date.parse(c.start));
const pickLater = (a: string, b: string) => (a > b ? a : b);

// Apple Calendar exposes the links written by buildCourseEventDetails.
// A personal event on the same day must neither be deleted nor count as a class.
const isCourseEvent = (event: Calendar.ExpoCalendarEvent) => {
  if (!isApple()) return true;
  const target = event.url ? getUrlTarget(event.url) : null;
  return target?.type === 'today' || target?.type === 'course';
};

/** Class writes run one at a time, so two never delete each other's events. */
let queue: Promise<unknown> = Promise.resolve();
const runSerially = <T>(task: () => Promise<T>) => {
  const result = queue.then(task);
  queue = result.catch(() => {});
  return result;
};

/**
 * Replaces the events of the Beijing days `first` to `last` with the classes
 * on those days. Days `keep` says to keep stay as they are.
 */
const replaceDays = async (
  calendar: Calendar.ExpoCalendar,
  classes: CalendarClass[],
  first: string,
  last: string,
  settings: SettingsState,
  keep: (day: string) => boolean = () => false,
) => {
  const replaces = (day: string) => first <= day && day <= last && !keep(day);
  const courses = getCachedCourses();
  const old = await calendar.listEvents(
    toDayStart(first),
    toDayStart(addDays(last, 1)),
  );
  await Promise.all(
    old
      .filter(isCourseEvent)
      .filter(e => replaces(formatBeijingDate(new Date(e.startDate))))
      .map(e => e.delete()),
  );
  await Promise.all(
    classes
      .filter(c => replaces(getClassDay(c)))
      .map(c =>
        calendar.createEvent(buildCourseEventDetails(c, settings, courses)),
      ),
  );
};

/** What a week's events are written from: its classes and the settings. */
const hashWeek = (classes: CalendarClass[], settings: SettingsState) =>
  hash(
    JSON.stringify([
      settings.alarms.courseAlarm,
      settings.alarms.courseAlarmOffset,
      settings.courseEventOmitLocation,
      classes,
    ]),
  );

/** The Mondays of the weeks from `first` to `last`. */
const listWeeks = (first: string, last: string) => {
  const weeks: string[] = [];
  for (
    let week = startOfWeek(first).format('YYYY-MM-DD');
    week <= last;
    week = addDays(week, 7)
  ) {
    weeks.push(week);
  }
  return weeks;
};

const getCachedWeek = (week: string, graduate: boolean) =>
  queryClient.getQueryData(buildCalendarWeekQuery(week, graduate).queryKey);

/** Beijing days (YYYY-MM-DD) to write, and which timetable they're from. */
export interface ClassRange {
  first: string;
  last: string;
  graduate: boolean;
}

/**
 * Writes the classes of the Beijing days in `range` to the course calendar,
 * replacing what's there, except the days in `failedRanges` (weeks the
 * registrar didn't answer for). Asks for the calendar permission when it's
 * missing: only for Sync, which the user taps.
 */
export const saveClassesToCalendar = (
  classes: CalendarClass[],
  range: ClassRange,
  failedRanges: FailedRange[] = [],
) =>
  runSerially(async () => {
    const settings = getSettings();
    await requirePermission('calendar', { ask: true });
    const calendar = await getCourseCalendar();
    const hasFailed = (day: string) => {
      const compact = day.replaceAll('-', '');
      return failedRanges.some(
        r => r.startDate <= compact && compact <= r.endDate,
      );
    };
    await replaceDays(
      calendar,
      classes,
      range.first,
      range.last,
      settings,
      hasFailed,
    );
    const thisWeek = getCurrentWeekStart();
    for (const week of listWeeks(
      pickLater(range.first, thisWeek),
      range.last,
    )) {
      const weekClasses = getCachedWeek(week, range.graduate);
      if (weekClasses && !hasFailed(pickLater(week, range.first))) {
        setClassWeekWritten(week, hashWeek(weekClasses, settings), thisWeek);
      }
    }
  });

/**
 * The saved timetable weeks still under way or ahead (by Monday), of the
 * timetable the settings pick.
 */
const getFollowedWeeks = (now: number) => {
  const { courseCalendarSync, graduate } = getSettings();
  if (!courseCalendarSync) {
    return [];
  }
  const thisWeek = getCurrentWeekStart(now);
  const kind = graduate ? 'graduate' : 'undergraduate';
  return queryClient
    .getQueriesData<CalendarClass[]>({ queryKey: queryKeys.calendarAll })
    .flatMap(([key, classes]) =>
      classes && key[2] === kind && String(key[1]) >= thisWeek
        ? [{ week: String(key[1]), classes }]
        : [],
    )
    .sort((a, b) => (a.week < b.week ? -1 : 1));
};

/**
 * The followed weeks to write: each whose classes or class settings changed
 * since it was last written, and each with fewer events from today on than
 * classes, as when the user deleted some, or the whole calendar, in the
 * Calendar app. One listing of the calendar at most. Never asks for the
 * permission: none without it.
 */
const findWeeksToWrite = async (now: number) => {
  const weeks = getFollowedWeeks(now);
  if (weeks.length === 0 || !(await hasPermission('calendar'))) {
    return [];
  }
  const { writtenClassWeeks } = getCalendarSync();
  const today = formatBeijingDate(now);
  const settings = getSettings();
  const calendar = await findCourseCalendar();
  const events = new Map<string, number>();
  if (calendar) {
    const listed = await calendar.listEvents(
      toDayStart(pickLater(today, weeks[0].week)),
      toDayStart(addDays(weeks[weeks.length - 1].week, 7)),
    );
    for (const e of listed) {
      if (!isCourseEvent(e)) continue;
      const week = startOfWeek(formatBeijingDate(new Date(e.startDate))).format(
        'YYYY-MM-DD',
      );
      events.set(week, (events.get(week) ?? 0) + 1);
    }
  }
  return weeks.flatMap(({ week, classes }) => {
    const key = hashWeek(classes, settings);
    const ahead = classes.filter(c => getClassDay(c) >= today).length;
    return writtenClassWeeks[week] !== key || (events.get(week) ?? 0) < ahead
      ? [{ week, classes, key }]
      : [];
  });
};

/**
 * Whether the course calendar is behind the saved timetable: a week changed,
 * or classes from today on are missing from it. For the surfaces to check on
 * each refresh (`services/surfaces`).
 */
export const hasMissingSyncedClasses = async (now = Date.now()) =>
  (await findWeeksToWrite(now)).length > 0;

/**
 * With course calendar sync on, writes the saved timetable's classes from
 * today on: each week whose classes or class settings changed since it was
 * last written, or whose events were deleted outside learnX. Never asks for
 * the permission and does nothing without it.
 */
export const updateSyncedClasses = (now = Date.now()) =>
  runSerially(async () => {
    const weeks = await findWeeksToWrite(now);
    if (weeks.length === 0) {
      return;
    }
    const today = formatBeijingDate(now);
    const thisWeek = getCurrentWeekStart(now);
    const settings = getSettings();
    const calendar = await getCourseCalendar();
    for (const { week, classes, key } of weeks) {
      await replaceDays(
        calendar,
        classes,
        pickLater(today, week),
        addDays(week, 6),
        settings,
      );
      setClassWeekWritten(week, key, thisWeek);
    }
    setLastSynced('courseSchedule');
  });

/**
 * The saved timetable weeks the calendar follows, for the surfaces to notice
 * when one is fetched (`services/surfaces`).
 */
export const getSyncedClassWeeks = (now = Date.now()) =>
  getFollowedWeeks(now).map(({ classes }) => classes);
