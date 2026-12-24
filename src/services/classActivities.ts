// The next class as a Live Activity (iOS 26 and later): iOS starts each one by
// itself at the time it's scheduled for, so they show without the app. They
// can be scheduled only while the app is open, and only so many at a time, so
// a class without one keeps its reminder, and a class with one has a backup
// reminder (`services/classReminders`).
import { AppState } from 'react-native';
import type { LiveActivity, LiveActivityFactory } from 'expo-widgets';
import DeviceInfo from 'constants/DeviceInfo';
import { kvStorage } from 'data/storage';
import type { NotificationSettings } from 'data/types/state';
import { planClassActivities, SHORTEST_MS } from 'helpers/classActivities';
import { getTargetUrl } from 'helpers/openTarget';
import type { UpcomingClass } from 'helpers/upNext';
import {
  buildClassReminderContent,
  buildClassReminderPrefix,
} from 'services/classReminders';
import { buildClassActivityProps, getClassActivityFactory } from 'widgets';
import type { ClassActivityProps } from 'widgets/props';

/**
 * How many classes ahead get theirs, at most. iOS doesn't say how many
 * activities it takes (five on iOS 27), and refuses the rest.
 */
export const MAX_CLASSES_WITH_ACTIVITIES = 8;

/**
 * No sound (`ios/learnX/silence.wav`), for an activity that comes with no
 * reminder: iOS wants an alert for each one it starts.
 */
const SILENCE = 'silence.wav';

/**
 * Ends the activities. One that's gone by then rejects, as when a later one
 * has just replaced it or the user swiped it away: nothing is left to end, and
 * the reminders synced next mustn't be held up.
 */
const end = (activities: LiveActivity<ClassActivityProps>[]) =>
  Promise.allSettled(activities.map(activity => activity.end('immediate')));

/**
 * Whether the system lets learnX show Live Activities (its page in Settings
 * has a switch for them); null where they can't be scheduled at all.
 */
export const getLiveActivityPermission = (): boolean | null =>
  getClassActivityFactory()?.canSchedule() ?? null;

/** The activities iOS last held, in the key-value store. */
export const HELD_KEY = 'classActivities';

/**
 * iOS drops an app's activities, scheduled and showing, when the app is
 * updated. What it held is kept with the build that saw it, so the next build
 * can tell one the update took away from one the user swiped away.
 */
interface HeldActivities {
  build: string;
  activities: ClassActivityProps[];
}

const readHeld = (): HeldActivities | null => {
  const saved = kvStorage.getItem(HELD_KEY) as string | null;
  return saved ? (JSON.parse(saved) as HeldActivities) : null;
};

const saveHeld = (held: HeldActivities) =>
  kvStorage.setItem(HELD_KEY, JSON.stringify(held));

/** The classes an activity shows; null when one of them moved or is gone. */
const findShownClasses = (
  { classes: shown, start }: ClassActivityProps,
  classes: UpcomingClass[],
): UpcomingClass[] | null => {
  const found = shown.map(({ courseName, location, end: endsAt }) =>
    classes.find(
      c =>
        c.courseName === courseName &&
        c.location === location &&
        c.start === start &&
        c.end === endsAt,
    ),
  );
  return found.every(c => c !== undefined) ? found : null;
};

/** What starting an activity for the classes takes, now or later. */
const buildActivityOptions = (
  classes: UpcomingClass[],
  { from, staleAt }: { from: number; staleAt: number },
) => {
  const courseId = classes.length === 1 ? classes[0].courseId : undefined;
  return {
    startDate: new Date(from),
    staleDate: new Date(staleAt),
    url: getTargetUrl(
      courseId ? { type: 'course', id: courseId } : { type: 'today' },
    ),
    // A reminder that came earlier, during the class before, says nothing the
    // activity doesn't, and its backup isn't needed.
    clearsNotifications: classes.map(buildClassReminderPrefix),
  };
};

/** The classes whose reminders a Live Activity changes, by their keys. */
export interface ClassActivityCover {
  /** Their activity is scheduled to start when their reminder would come. */
  scheduled: ReadonlySet<string>;
  /** Their activity is showing. */
  showing: ReadonlySet<string>;
}

/** Inactive counts too: on the way out of the app. */
const isInForeground = () =>
  AppState.currentState === 'active' || AppState.currentState === 'inactive';

/** A scheduled activity's classes and times, without the text it shows them in. */
const buildTimesKey = ({ phase, classes, from, start }: ClassActivityProps) =>
  JSON.stringify([
    phase,
    from,
    start,
    ...classes.map(c => [c.courseName, c.location, c.end]),
  ]);

/**
 * Starts again, with no alert, the activities of `held` that would be showing
 * now and aren't. Their alert came the first time.
 */
const restoreShowing = (
  factory: LiveActivityFactory<ClassActivityProps>,
  held: ClassActivityProps[],
  { classes, now }: { classes: UpcomingClass[]; now: number },
) => {
  const present = new Set(
    factory
      .getInstances()
      .map(activity => activity.getProps())
      .map(props => props && buildTimesKey(props)),
  );
  for (const props of held) {
    const { phase, from } = props;
    const staleAt = phase === 'before' ? props.start : props.end;
    const shown = findShownClasses(props, classes);
    if (
      shown &&
      from <= now &&
      staleAt - now >= SHORTEST_MS &&
      !present.has(buildTimesKey(props))
    ) {
      try {
        factory.schedule(
          buildClassActivityProps({ phase, classes: shown, from }),
          buildActivityOptions(shown, { from, staleAt }),
        );
      } catch {
        // iOS refused it. The class's later activity and its reminder don't
        // depend on this one.
      }
    }
  }
};

/**
 * Makes the scheduled activities match the classes ahead, and ends the ones
 * showing with a class that moved or is gone, or once their classes are over.
 * The first time the app is open after an update, it also starts the ones
 * again that the update took away while they were showing.
 */
export const syncClassActivities = async (
  classes: UpcomingClass[],
  settings: Pick<
    NotificationSettings,
    'classReminders' | 'classReminderOffset' | 'classLiveActivity'
  >,
): Promise<ClassActivityCover> => {
  const reminded = new Set<string>();
  const factory = getClassActivityFactory();
  if (!factory) {
    return { scheduled: reminded, showing: new Set() };
  }
  const enabled =
    settings.classReminders &&
    settings.classLiveActivity &&
    factory.canSchedule();
  const now = Date.now();
  const plan = enabled
    ? planClassActivities(classes, {
        offset: settings.classReminderOffset,
        max: MAX_CLASSES_WITH_ACTIVITIES,
        now,
      }).map(planned => ({
        ...planned,
        props: buildClassActivityProps(planned),
      }))
    : [];

  let hasRoom = isInForeground();
  // Text in another language or clock format is worth a new activity only
  // while the app is open: in the background, which iOS starts the app in for
  // each activity, one that's ended can't be scheduled again.
  const toKey = hasRoom
    ? (props: ClassActivityProps) => JSON.stringify(props)
    : buildTimesKey;
  const wanted = new Set(plan.map(({ props }) => toKey(props)));
  const scheduled = new Map<string, LiveActivity<ClassActivityProps>>();
  const unwanted = factory.getInstances().filter(activity => {
    const props = activity.getProps();
    if (!props) {
      return false;
    }
    // iOS can take seconds to start one whose time has come. It counts as
    // showing by then: the plan leaves it out, and it can't be replaced.
    if (activity.getState() === 'pending' && props.from > now) {
      const key = toKey(props);
      if (!wanted.has(key) || scheduled.has(key)) {
        return true;
      }
      scheduled.set(key, activity);
      return false;
    }
    return !(enabled && props.end > now && findShownClasses(props, classes));
  });
  await end(unwanted);

  const held = readHeld();
  const build = DeviceInfo.buildNo();
  const isUpdated = held !== null && held.build !== build;
  if (enabled && isUpdated && isInForeground()) {
    restoreShowing(factory, held.activities, { classes, now });
  }

  /**
   * Ends the last scheduled one planned after `props`, to make room for it.
   * False when there's none, or iOS refused because the app has just left the
   * foreground.
   */
  const makeRoom = async (props: ClassActivityProps) => {
    const later = plan
      .slice(plan.findIndex(planned => planned.props === props) + 1)
      .map(planned => toKey(planned.props))
      .findLast(key => scheduled.has(key));
    if (!later || !isInForeground()) {
      return false;
    }
    await end([scheduled.get(later)!]);
    scheduled.delete(later);
    return true;
  };

  // The classes that start together share the one before them.
  for (const start of new Set(plan.map(({ props }) => props.start))) {
    const own = plan.filter(({ props }) => props.start === start);
    for (const planned of own) {
      const { props, from, staleAt, replacesReminder } = planned;
      const reminders = planned.classes.map(buildClassReminderContent);
      while (hasRoom && !scheduled.has(toKey(props))) {
        try {
          scheduled.set(
            toKey(props),
            factory.schedule(props, {
              ...buildActivityOptions(planned.classes, { from, staleAt }),
              alert: {
                title: reminders[0].title,
                body: reminders
                  .map(({ subtitle, body }) => `${subtitle} · ${body}`)
                  .join('\n'),
                ...(!replacesReminder && { sound: SILENCE }),
              },
            }),
          );
        } catch {
          // iOS takes no more. The nearest classes come first: with a longer
          // reminder time, later classes may hold the places theirs now need.
          // The classes left keep their reminders.
          hasRoom = await makeRoom(props);
        }
      }
    }
    const taken = own.filter(({ props }) => scheduled.has(toKey(props)));
    if (!taken.some(({ phase }) => phase === 'during')) {
      // One before a class without the one during it would never turn gray.
      await end(taken.map(({ props }) => scheduled.get(toKey(props))!));
    } else {
      for (const { classes: shown, replacesReminder } of taken) {
        if (replacesReminder) {
          shown.forEach(({ key }) => reminded.add(key));
        }
      }
    }
  }

  const instances = factory.getInstances();
  // Until the app is open to start them again, what the last build saw stays.
  if (!isUpdated || isInForeground()) {
    saveHeld({
      build,
      activities: instances.flatMap(activity => activity.getProps() ?? []),
    });
  }
  return {
    scheduled: reminded,
    showing: new Set(
      instances
        .filter(activity => activity.getState() !== 'pending')
        .flatMap(activity => {
          const props = activity.getProps();
          return (props && findShownClasses(props, classes)) ?? [];
        })
        .map(({ key }) => key),
    ),
  };
};

/** Ends every class's activities, e.g. when logging out. */
export const cancelClassActivities = async () => {
  kvStorage.removeItem(HELD_KEY);
  await end(getClassActivityFactory()?.getInstances() ?? []);
};
