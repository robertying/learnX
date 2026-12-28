// When and where a course meets each week, from the time and location Web
// Learning lists for it, as the course information page shows it.
import dayjs from 'dayjs';
import {
  CLASS_PERIOD_TIMES,
  parseCourseMeeting,
  type CourseMeeting,
} from '@robertying/thu-learn-lib';
import {
  formatDate,
  formatLiteral,
  formatTimeRange,
  isLocaleChinese,
  t,
} from './i18n';

/** A room a course meets in, and when it meets there. */
export interface ClassPlace {
  /** Empty when the course doesn't say where. */
  location: string;
  /** What to show for each weekly class, in the order of the week. */
  times: string[];
}

// The weeks of a regular term. Classes in all of them meet every week.
const TERM_WEEKS = 16;

const buildWeeks = (from: number, step = 1, to = TERM_WEEKS) =>
  Array.from(
    { length: Math.floor((to - from) / step) + 1 },
    (_, i) => from + i * step,
  );

const namedWeeks = [
  { key: 'classWeeksFirstHalf', weeks: buildWeeks(1, 1, TERM_WEEKS / 2) },
  { key: 'classWeeksLastHalf', weeks: buildWeeks(TERM_WEEKS / 2 + 1) },
  { key: 'classWeeksOdd', weeks: buildWeeks(1, 2) },
  { key: 'classWeeksEven', weeks: buildWeeks(2, 2) },
] as const;

const isSameWeeks = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((week, i) => week === b[i]);

/**
 * The teaching weeks a class meets in, such as "单周" or "第1–4、9周", or
 * undefined when it meets every week.
 */
export const formatClassWeeks = (weeks: number[] | null) => {
  if (!weeks?.length) {
    return undefined;
  }
  const sorted = [...new Set(weeks)].sort((a, b) => a - b);
  if (buildWeeks(1).every(week => sorted.includes(week))) {
    return undefined;
  }
  const named = namedWeeks.find(n => isSameWeeks(n.weeks, sorted));
  if (named) {
    return t(named.key);
  }
  if (sorted.length === 1) {
    return t('classWeek', { week: sorted[0] });
  }
  const runs: [first: number, last: number][] = [];
  for (const week of sorted) {
    const run = runs.at(-1);
    if (run && run[1] === week - 1) {
      run[1] = week;
    } else {
      runs.push([week, week]);
    }
  }
  return t('classWeeks', {
    weeks: runs
      .map(([first, last]) => (first === last ? first : `${first}–${last}`))
      .join(isLocaleChinese() ? '、' : ', '),
  });
};

/** A weekly class's day, Beijing times and, unless it's every week, weeks. */
const formatMeeting = ({ weekday, period, weeks }: CourseMeeting) => {
  const day = dayjs()
    .startOf('day')
    .day(weekday % 7);
  const [start, end] = CLASS_PERIOD_TIMES[period].map(clock => {
    const [hour, minute] = clock.split(':').map(Number);
    return day.hour(hour).minute(minute);
  });
  const time = formatDate(day, 'classTimeFormat', {
    time: formatLiteral(formatTimeRange(start, end)),
  });
  const weeksText = formatClassWeeks(weeks);
  return weeksText ? t('classTimeInWeeks', { time, weeks: weeksText }) : time;
};

/**
 * The places a course meets in, by when it first meets there in the week.
 * Entries that name no day or period, as research courses have, are left out.
 */
export const buildClassPlaces = (
  timeAndLocation: readonly string[] | undefined,
): ClassPlace[] => {
  const meetings = (timeAndLocation ?? [])
    .flatMap(text => parseCourseMeeting(text) ?? [])
    .sort((a, b) => a.weekday - b.weekday || a.period - b.period);
  const places = new Map<string, string[]>();
  for (const meeting of meetings) {
    const time = formatMeeting(meeting);
    const times = places.get(meeting.location);
    if (!times) {
      places.set(meeting.location, [time]);
    } else if (!times.includes(time)) {
      times.push(time);
    }
  }
  return [...places].map(([location, times]) => ({ location, times }));
};
