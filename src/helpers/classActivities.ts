// When each class's Live Activities start and what they stand in for.
import type { UpcomingClass } from 'helpers/upNext';

export interface PlannedClassActivity {
  /**
   * iOS redraws a Live Activity by itself only once, when its content goes
   * stale, and a class has three states: ahead, on now and over. So it gets
   * two activities, the second taking the first's place at its start.
   */
  phase: 'before' | 'during';
  /**
   * The class it's for. Classes that start together share the one before
   * them, which counts down to the same time and takes one of iOS's few places
   * rather than one each. They can end apart, so each has its own during it.
   */
  classes: UpcomingClass[];
  /** When iOS starts it, and when its content goes stale (ms). */
  from: number;
  staleAt: number;
  /** Whether it starts just when its classes' reminders would come. */
  replacesReminder: boolean;
}

/** An activity that would show for less than this isn't worth its alert. */
export const SHORTEST_MS = 2 * 60 * 1000;

/** iOS ends an activity that has run for eight hours. */
const LONGEST_MS = 8 * 60 * 60 * 1000;

/** Classes by when they start, earliest first. */
const groupByStart = (classes: UpcomingClass[]) => {
  const groups = new Map<number, UpcomingClass[]>();
  for (const upcoming of [...classes].sort((a, b) => a.start - b.start)) {
    const group = groups.get(upcoming.start);
    if (group) {
      group.push(upcoming);
    } else {
      groups.set(upcoming.start, [upcoming]);
    }
  }
  return [...groups.values()];
};

/**
 * The activities for the next `max` times that classes start, in the order
 * they start. The one before a class waits for the classes that started
 * earlier to end, so as not to take the place of theirs. Ones whose start has
 * passed are left out: iOS started them already, and one the user swiped away
 * shouldn't come back.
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
): PlannedClassActivity[] =>
  groupByStart(classes)
    .map((group, i, groups) => {
      const [{ start }] = group;
      const reminder = start - offset * 60 * 1000;
      const from = Math.max(
        reminder,
        start - LONGEST_MS,
        ...groups
          .slice(0, i)
          .flat()
          .map(c => c.end),
      );
      return { group, start, from, replacesReminder: from === reminder };
    })
    .filter(({ start }) => start > now)
    .slice(0, max)
    .flatMap(
      ({ group, start, from, replacesReminder }): PlannedClassActivity[] => [
        ...(from > now && start - from >= SHORTEST_MS
          ? [
              {
                phase: 'before' as const,
                classes: group,
                from,
                staleAt: start,
                replacesReminder,
              },
            ]
          : []),
        ...group.map(upcoming => ({
          phase: 'during' as const,
          classes: [upcoming],
          from: start,
          staleAt: upcoming.end,
          replacesReminder: false,
        })),
      ],
    );
