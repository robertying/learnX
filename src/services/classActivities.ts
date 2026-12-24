// The next class as a Live Activity (iOS 26 and later): iOS starts each one by
// itself at the time it's scheduled for, so they show without the app. They
// can be scheduled only while the app is open, and only so many at a time, so
// a class without one keeps its reminder (`services/classReminders`).
import { AppState } from 'react-native';
import type { LiveActivity } from 'expo-widgets';
import type { NotificationSettings } from 'data/types/state';
import { planClassActivities } from 'helpers/classActivities';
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
 * Makes the scheduled activities match the classes ahead, and ends the ones
 * showing with a class that moved or is gone, or once their classes are over.
 * Returns the keys of the classes whose activity comes in place of their
 * reminder.
 */
export const syncClassActivities = async (
  classes: UpcomingClass[],
  settings: Pick<
    NotificationSettings,
    'classReminders' | 'classReminderOffset' | 'classLiveActivity'
  >,
): Promise<Set<string>> => {
  const reminded = new Set<string>();
  const factory = getClassActivityFactory();
  if (!factory) {
    return reminded;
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
    return !(
      enabled &&
      props.end > now &&
      props.classes.every(shown =>
        classes.some(
          c =>
            c.courseName === shown.courseName &&
            c.location === shown.location &&
            c.start === props.start &&
            c.end === shown.end,
        ),
      )
    );
  });
  await end(unwanted);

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
      const courseId =
        planned.classes.length === 1 ? planned.classes[0].courseId : undefined;
      while (hasRoom && !scheduled.has(toKey(props))) {
        try {
          scheduled.set(
            toKey(props),
            factory.schedule(props, {
              startDate: new Date(from),
              staleDate: new Date(staleAt),
              alert: {
                title: reminders[0].title,
                body: reminders
                  .map(({ subtitle, body }) => `${subtitle} · ${body}`)
                  .join('\n'),
                ...(!replacesReminder && { sound: SILENCE }),
              },
              url: getTargetUrl(
                courseId ? { type: 'course', id: courseId } : { type: 'today' },
              ),
              // A reminder that came earlier, during the class before, says
              // nothing the activity doesn't.
              clearsNotifications: planned.classes.map(
                buildClassReminderPrefix,
              ),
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
    const held = own.filter(({ props }) => scheduled.has(toKey(props)));
    if (!held.some(({ phase }) => phase === 'during')) {
      // One before a class without the one during it would never turn gray.
      await end(held.map(({ props }) => scheduled.get(toKey(props))!));
    } else {
      for (const { classes: shown, replacesReminder } of held) {
        if (replacesReminder) {
          shown.forEach(({ key }) => reminded.add(key));
        }
      }
    }
  }
  return reminded;
};

/** Ends every class's activities, e.g. when logging out. */
export const cancelClassActivities = async () => {
  await end(getClassActivityFactory()?.getInstances() ?? []);
};
