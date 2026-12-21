import dayjs from 'dayjs';
import { HomeworkGradeLevel } from '@robertying/thu-learn-lib';
import { Assignment } from 'data/types/state';
import {
  formatDate,
  formatTime,
  formatRelativeTime,
  t,
  tCount,
  type TextKey,
} from './i18n';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** Assignments whose deadline is still ahead of `now`. */
export const getUpcomingAssignments = (
  assignments: Assignment[],
  now?: dayjs.ConfigType,
) => {
  const at = dayjs(now);
  return assignments.filter(assignment =>
    dayjs(assignment.deadline).isAfter(at),
  );
};

/** Over a year away: given as its date rather than a countdown. */
const isFarOff = (deadline: dayjs.Dayjs, now: dayjs.Dayjs) =>
  deadline.isAfter(now.add(1, 'year'));

/**
 * "due in 3 hours", "due in 2 days" or "closed 2 days ago", in the app's
 * language, relative to `now` (default: the current time). Under a day it
 * counts minutes or hours; from there it counts calendar days, so "1 day"
 * always means tomorrow. A deadline more than a year away (some teachers set
 * one decades ahead) shows its date instead.
 */
export const formatDeadline = (deadline: string, now?: dayjs.ConfigType) => {
  const n = dayjs(now);
  const dl = dayjs(deadline);
  if (!dl.isAfter(n)) {
    return t('deadlinePassed', { time: formatRelativeTime(n, dl) });
  }
  if (isFarOff(dl, n)) {
    return t('deadlineAt', { date: formatDate(dl, 'deadlineDateFormat') });
  }
  const left = dl.diff(n);
  if (left < HOUR) {
    const minutes = Math.max(1, Math.floor(left / (60 * 1000)));
    return tCount('deadlineInOneMinute', 'deadlineInMinutes', minutes);
  }
  if (left < DAY) {
    return tCount(
      'deadlineInOneHour',
      'deadlineInHours',
      Math.floor(left / HOUR),
    );
  }
  const days = dl.startOf('day').diff(n.startOf('day'), 'day');
  return days > 25
    ? t('deadlineIn', { time: formatRelativeTime(n, dl, true) })
    : tCount('deadlineInOneDay', 'deadlineInDays', days);
};

/**
 * How far off a deadline is, beside its full date (assignment detail, the
 * submission screen). Nothing for one over a year away, which `formatDeadline`
 * gives as its date: the full date already says it.
 */
export const formatDeadlineBesideDate = (
  deadline: string,
  now?: dayjs.ConfigType,
) =>
  isFarOff(dayjs(deadline), dayjs(now))
    ? undefined
    : formatDeadline(deadline, now);

/**
 * When an open deadline turns orange (the start of the day before it) and
 * when it turns red (a day before it), in milliseconds.
 */
export const getDeadlineUrgencyTimes = (deadline: dayjs.ConfigType) => {
  const dl = dayjs(deadline);
  return {
    soonFrom: dl.subtract(1, 'day').startOf('day').valueOf(),
    urgentFrom: dl.valueOf() - DAY,
  };
};

/**
 * How pressing an open deadline is, the one rule every surface follows:
 * `urgent` (red) under a day left, when it's counted in hours; `soon`
 * (orange) when it's due by the end of tomorrow, what Today lists. A deadline
 * that has passed, or an assignment already submitted, is neither.
 */
export type DeadlineUrgency = 'urgent' | 'soon';

export const getDeadlineUrgency = (
  deadline: string,
  now?: dayjs.ConfigType,
  submitted = false,
): DeadlineUrgency | undefined => {
  const n = dayjs(now).valueOf();
  const dl = dayjs(deadline).valueOf();
  if (submitted || dl <= n) {
    return undefined;
  }
  const { soonFrom, urgentFrom } = getDeadlineUrgencyTimes(dl);
  return n > urgentFrom ? 'urgent' : n >= soonFrom ? 'soon' : undefined;
};

/** The status hue of each urgency, on every surface. */
export const deadlineTone = {
  urgent: 'red',
  soon: 'orange',
} as const satisfies Record<DeadlineUrgency, string>;

/** Whether an open deadline is due by the end of tomorrow (Today's list). */
export const isDueSoon = (deadline: string, now?: dayjs.ConfigType) =>
  getDeadlineUrgency(deadline, now) !== undefined;

const dayTimeKeys = {
  due: ['deadlineToday', 'deadlineTomorrow', 'deadlineAt'],
  lateCloses: ['lateClosesToday', 'lateClosesTomorrow', 'lateClosesAt'],
} as const;

/**
 * The deadline's day and time from the point of view of `now`: "due today at
 * 23:59", "due tomorrow at 23:59" or "due Nov 12 23:59" (or when late
 * submission closes, with `lateCloses`), for text that stays put once
 * written, like a reminder.
 */
export const formatDeadlineDayTime = (
  deadline: dayjs.ConfigType,
  now?: dayjs.ConfigType,
  phrase: keyof typeof dayTimeKeys = 'due',
) => {
  const [today, tomorrow, at] = dayTimeKeys[phrase];
  const n = dayjs(now);
  const dl = dayjs(deadline);
  const time = formatTime(dl);
  return dl.isSame(n, 'day')
    ? t(today, { time })
    : dl.isSame(n.add(1, 'day'), 'day')
      ? t(tomorrow, { time })
      : t(at, { date: formatDate(dl, 'shortDateTimeFormat') });
};

/**
 * Upcoming assignments first, earliest deadline first, followed by past
 * assignments, latest deadline first. Ties are broken by id for stability.
 */
export function sortAssignments(assignments: Assignment[]): Assignment[] {
  const nowUnix = dayjs().unix();
  const deadlines = new Map(
    assignments.map(a => [a.id, dayjs(a.deadline).unix()]),
  );
  const upcoming: Assignment[] = [];
  const past: Assignment[] = [];
  for (const a of assignments) {
    if (deadlines.get(a.id)! > nowUnix) {
      upcoming.push(a);
    } else {
      past.push(a);
    }
  }
  upcoming.sort(
    (a, b) =>
      deadlines.get(a.id)! - deadlines.get(b.id)! || a.id.localeCompare(b.id),
  );
  past.sort(
    (a, b) =>
      deadlines.get(b.id)! - deadlines.get(a.id)! || b.id.localeCompare(a.id),
  );
  return [...upcoming, ...past];
}

const gradeLevelKeys: Partial<Record<HomeworkGradeLevel, TextKey>> = {
  [HomeworkGradeLevel.CHECKED]: 'reviewed',
  [HomeworkGradeLevel.DISTINCTION]: 'good',
  [HomeworkGradeLevel.EXEMPTED_COURSE]: 'exemptedCourse',
  [HomeworkGradeLevel.EXEMPTION]: 'exempted',
  [HomeworkGradeLevel.PASS]: 'pass',
  [HomeworkGradeLevel.FAILURE]: 'fail',
  [HomeworkGradeLevel.INCOMPLETE]: 'incomplete',
};

/**
 * A graded assignment's grade as the app shows it everywhere (cards, detail,
 * notifications): its level in the app's language (a letter grade as it is),
 * else its score, else nothing when the grader gave neither.
 */
export const formatGrade = ({
  grade,
  gradeLevel,
}: Pick<Assignment, 'grade' | 'gradeLevel'>): string | undefined => {
  if (gradeLevel) {
    const key = gradeLevelKeys[gradeLevel];
    return key ? t(key) : gradeLevel;
  }
  return grade !== undefined ? String(grade) : undefined;
};
