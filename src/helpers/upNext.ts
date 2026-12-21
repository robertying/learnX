// What the Next Class widget and the "Next class" App Intent show: the classes
// still ahead, as plain values they can store and read without the app.
import type { ClassSession } from 'helpers/schedule';
import { formatBeijingDate, parseBeijingTime } from 'helpers/serverTime';

export interface UpcomingClass {
  key: string;
  courseName: string;
  courseId?: string;
  location: string;
  /** Milliseconds since the epoch. */
  start: number;
  end: number;
}

/**
 * The classes not over yet at `now`, the one going on included, earliest
 * first and each once (the weeks the sessions come from may overlap).
 */
export function getUpcomingClasses(
  sessions: ClassSession[],
  { now = Date.now(), limit = 30 }: { now?: number; limit?: number } = {},
): UpcomingClass[] {
  const seen = new Set<string>();
  return sessions
    .filter(s => s.end > now)
    .sort(
      (a, b) => a.start - b.start || a.courseName.localeCompare(b.courseName),
    )
    .filter(s => {
      const id = `${s.courseName}:${s.start}`;
      if (seen.has(id)) {
        return false;
      }
      seen.add(id);
      return true;
    })
    .slice(0, limit)
    .map(({ key, courseName, courseId, location, start, end }) => ({
      key,
      courseName,
      courseId,
      location,
      start,
      end,
    }));
}

/**
 * When what the widget shows changes: now, at day label changes and at class starts and ends.
 * At most `max` times, the first one being `now`.
 */
export function getUpNextTimes(
  classes: Pick<UpcomingClass, 'start' | 'end'>[],
  { now = Date.now(), max = 40 }: { now?: number; max?: number } = {},
): number[] {
  const day = 24 * 60 * 60 * 1000;
  const times = new Set<number>();
  for (const c of classes) {
    // Up Next switches to the weekday six days out, then to tomorrow
    // and finally to today's countdown. Beijing stays at UTC+8 year-round.
    const midnight = parseBeijingTime(formatBeijingDate(c.start), '00:00');
    times
      .add(midnight - 6 * day)
      .add(midnight - day)
      .add(midnight);
    times.add(c.start);
    times.add(c.end);
  }
  return [
    now,
    ...[...times].filter(time => time > now).sort((a, b) => a - b),
  ].slice(0, max);
}
