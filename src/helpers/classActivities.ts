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
const SHORTEST_MS = 2 * 60 * 1000;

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

/** Each time that classes start, with when the activity before it starts. */
const planStarts = (classes: UpcomingClass[], offset: number) =>
  groupByStart(classes).map((group, i, groups) => {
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
  });

const buildBefore = ({
  group,
  start,
  from,
  replacesReminder,
}: ReturnType<typeof planStarts>[number]): PlannedClassActivity => ({
  phase: 'before',
  classes: group,
  from,
  staleAt: start,
  replacesReminder,
});

const buildDuring = (upcoming: UpcomingClass): PlannedClassActivity => ({
  phase: 'during',
  classes: [upcoming],
  from: upcoming.start,
  staleAt: upcoming.end,
  replacesReminder: false,
});

/**
 * The activities for the next `max` times that classes start, in the order
 * they start. The one before a class waits for the classes that started
 * earlier to end, so as not to take the place of theirs. Ones whose start has
 * passed are left out: iOS started them already, and one the user swiped away
 * shouldn't come back (`planStartedClassActivities` has them).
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
  planStarts(classes, offset)
    .filter(({ start }) => start > now)
    .slice(0, max)
    .flatMap(planned => [
      ...(planned.from > now && planned.start - planned.from >= SHORTEST_MS
        ? [buildBefore(planned)]
        : []),
      ...planned.group.map(buildDuring),
    ]);

/**
 * The activities that should be showing now, by the classes alone, unless
 * they would for only a moment more.
 */
export const planStartedClassActivities = (
  classes: UpcomingClass[],
  { offset, now = Date.now() }: { offset: number; now?: number },
): PlannedClassActivity[] =>
  planStarts(classes, offset)
    .flatMap(planned =>
      planned.start > now
        ? [buildBefore(planned)]
        : planned.group.map(buildDuring),
    )
    .filter(({ from, staleAt }) => from <= now && staleAt - now >= SHORTEST_MS);
