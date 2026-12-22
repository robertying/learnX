// The next class as a Live Activity (iOS 26 and later): iOS starts each one by
// itself at the time it's scheduled for, so they show without the app. They
// can be scheduled only while the app is open, and only so many at a time, so
// a class without one keeps its reminder (`services/classReminders`).
import { AppState } from 'react-native';
import type { LiveActivity } from 'expo-widgets';
import DeviceInfo from 'constants/DeviceInfo';
import type { NotificationSettings } from 'data/types/state';
import { planClassActivities } from 'helpers/classActivities';
import { getTargetUrl } from 'helpers/openTarget';
import type { UpcomingClass } from 'helpers/upNext';
import { buildClassReminderContent } from 'services/classReminders';
import { buildClassActivityProps, getClassActivityFactory } from 'widgets';
import type { ClassActivityProps } from 'widgets/props';

/**
 * How many classes ahead get theirs. iOS doesn't say how many it takes, and
 * refuses the rest.
 */
export const MAX_CLASSES_WITH_ACTIVITIES = 8;

/**
 * No sound (`ios/learnX/silence.wav`), for an activity that comes with no
 * reminder: iOS wants an alert for each one it starts.
 */
const SILENCE = 'silence.wav';

const end = (activities: LiveActivity<ClassActivityProps>[]) =>
  Promise.all(activities.map(activity => activity.end('immediate')));

/**
 * Makes the scheduled activities match the classes ahead, and ends the ones
 * showing whose class is over, moved or gone. Returns the keys of the classes
 * whose activity comes in place of their reminder.
 */
export const syncClassActivities = async (
  classes: UpcomingClass[],
  settings: Pick<
    NotificationSettings,
    'classReminders' | 'classReminderOffset' | 'classLiveActivity'
  >,
): Promise<Set<string>> => {
  const reminded = new Set<string>();
  if (!DeviceInfo.hasScheduledLiveActivities()) {
    return reminded;
  }
  const factory = getClassActivityFactory();
  const enabled =
    settings.classReminders &&
    settings.classLiveActivity &&
    factory.canSchedule();
  const plan = enabled
    ? planClassActivities(classes, {
        offset: settings.classReminderOffset,
        max: MAX_CLASSES_WITH_ACTIVITIES,
      }).map(planned => ({
        ...planned,
        props: buildClassActivityProps(planned),
      }))
    : [];

  const now = Date.now();
  const wanted = new Set(plan.map(({ props }) => JSON.stringify(props)));
  const scheduled = new Set<string>();
  const unwanted = factory.getInstances().filter(activity => {
    const props = activity.getProps();
    if (!props) {
      return false;
    }
    if (activity.getState() === 'pending') {
      const key = JSON.stringify(props);
      const keep = wanted.has(key) && !scheduled.has(key);
      scheduled.add(key);
      return !keep;
    }
    return !(
      enabled &&
      classes.some(
        c =>
          c.courseName === props.courseName &&
          c.location === props.location &&
          c.start === props.start &&
          c.end === props.end &&
          c.end > now,
      )
    );
  });
  await end(unwanted);

  let hasRoom = AppState.currentState === 'active';
  for (const { props, upcoming, from, staleAt, replacesReminder } of plan) {
    if (!scheduled.has(JSON.stringify(props))) {
      if (!hasRoom) {
        continue;
      }
      const { title, subtitle, body } = buildClassReminderContent(upcoming);
      try {
        factory.schedule(props, {
          startDate: new Date(from),
          staleDate: new Date(staleAt),
          alert: {
            title,
            body: `${subtitle} · ${body}`,
            ...(!replacesReminder && { sound: SILENCE }),
          },
          url: getTargetUrl(
            upcoming.courseId
              ? { type: 'course', id: upcoming.courseId }
              : { type: 'today' },
          ),
        });
      } catch {
        // iOS takes no more; the classes left keep their reminders.
        hasRoom = false;
        continue;
      }
    }
    if (replacesReminder) {
      reminded.add(upcoming.key);
    }
  }
  return reminded;
};

/** Ends every class's activities, e.g. when logging out. */
export const cancelClassActivities = async () => {
  if (DeviceInfo.hasScheduledLiveActivities()) {
    await end(getClassActivityFactory().getInstances());
  }
};
