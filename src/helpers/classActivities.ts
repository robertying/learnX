// When each class's Live Activities start and what they stand in for.
import type { UpcomingClass } from 'helpers/upNext';

export interface PlannedClassActivity {
  /**
   * iOS redraws a Live Activity by itself only once, when its content goes
   * stale, and a class has three states: ahead, on now and over. So it gets
   * two activities, the second taking the first's place at its start.
   */
  phase: 'before' | 'during';
  upcoming: UpcomingClass;
  /** When iOS starts it, and when its content goes stale (ms). */
  from: number;
  staleAt: number;
  /** Whether it starts just when the class's reminder would come. */
  replacesReminder: boolean;
}

/** An activity that would show for less than this isn't worth its alert. */
const SHORTEST_MS = 2 * 60 * 1000;

/** Longer before a class than this is for the reminder, not a countdown. */
const LONGEST_BEFORE_MS = 2 * 60 * 60 * 1000;

/**
 * The activities of the next `max` classes, in the order they start. The one
 * before a class waits for the class before it to end, as only one shows at a
 * time. Ones whose start has passed are left out: iOS started them already,
 * and one the user swiped away shouldn't come back.
 */
export const planClassActivities = (
  classes: UpcomingClass[],
  {
    offset,
    max,
    now = Date.now(),
  }: {
    /** Minutes before a class that its reminder comes. */
    offset: number;
    max: number;
    now?: number;
  },
): PlannedClassActivity[] => {
  const sorted = [...classes].sort((a, b) => a.start - b.start);
  return sorted
    .map((upcoming, i) => {
      const reminder = upcoming.start - offset * 60 * 1000;
      const from = Math.max(
        reminder,
        upcoming.start - LONGEST_BEFORE_MS,
        ...sorted.slice(0, i).map(c => c.end),
      );
      return { upcoming, from, replacesReminder: from === reminder };
    })
    .filter(({ upcoming }) => upcoming.start > now)
    .slice(0, max)
    .flatMap(({ upcoming, from, replacesReminder }): PlannedClassActivity[] => [
      ...(from > now && upcoming.start - from >= SHORTEST_MS
        ? [
            {
              phase: 'before' as const,
              upcoming,
              from,
              staleAt: upcoming.start,
              replacesReminder,
            },
          ]
        : []),
      {
        phase: 'during',
        upcoming,
        from: upcoming.start,
        staleAt: upcoming.end,
        replacesReminder: false,
      },
    ]);
};
