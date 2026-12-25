// Class reminders: a local notification some minutes before each class of
// the cached timetable (this and next week), scheduled ahead like deadline
// reminders, so they go off without the app. They are planned again whenever
// the timetable or the settings change (`services/surfaces`).
import { NotificationSettings } from 'data/types/state';
import { formatTime, t } from 'helpers/i18n';
import {
  canScheduleExactAlarms,
  getNotificationPermission,
  notificationChannels,
} from 'services/notifications';
import {
  cancelScheduled,
  buildDateTrigger,
  reconcileScheduled,
} from 'services/scheduledNotifications';
import { toBeijingWallClock, showsBeijingTime } from 'helpers/serverTime';
import { UpcomingClass } from 'helpers/upNext';
import type { ClassActivityCover } from 'services/classActivities';

/**
 * iOS keeps at most 64 pending notifications per app, shared with deadline
 * reminders (`DEADLINE_REMINDERS_WITH_CLASSES`).
 */
export const MAX_CLASS_REMINDERS = 24;

/** Identifiers of class reminders start with this, so others are left alone. */
export const CLASS_REMINDER_PREFIX = 'class-reminder:';
const PREFIX = CLASS_REMINDER_PREFIX;

/**
 * How long after its time the reminder of a class with a Live Activity comes,
 * should the activity not: an app update drops the scheduled ones until
 * learnX is opened. iOS wakes learnX within seconds of starting one, which
 * cancels the backup (`LiveActivitySuccession` in the expo-widgets patch).
 */
export const BACKUP_DELAY_MS = 60 * 1000;

const NO_ACTIVITIES: ClassActivityCover = {
  scheduled: new Set(),
  showing: new Set(),
};

const getReminderTime = (
  { start }: UpcomingClass,
  { classReminderOffset }: Pick<NotificationSettings, 'classReminderOffset'>,
) => start - classReminderOffset * 60 * 1000;

const buildBackupIdentifier = (
  upcoming: UpcomingClass,
  { classReminderOffset }: Pick<NotificationSettings, 'classReminderOffset'>,
) => `${buildClassReminderPrefix(upcoming)}${classReminderOffset}:backup`;

export interface PlannedClassReminder {
  /**
   * Changes with the class, its time and place, the offset and whether it
   * can be exact, so any of them reschedules it.
   */
  identifier: string;
  date: number;
  upcoming: UpcomingClass;
}

/**
 * What the identifiers of a class's reminder start with, whatever the offset
 * it was scheduled with.
 */
export const buildClassReminderPrefix = ({
  courseId,
  courseName,
  location,
  start,
}: UpcomingClass) =>
  `${PREFIX}${encodeURIComponent(`${courseId ?? courseName}:${location}`)}:${start}:`;

/**
 * The reminders to have scheduled: one per class `offset` minutes before it
 * starts, the earliest first, at most `MAX_CLASS_REMINDERS`, and a little
 * later as the backup of a Live Activity. Reminders whose time has passed are
 * left out.
 */
export const planClassReminders = (
  classes: UpcomingClass[],
  {
    settings,
    now = Date.now(),
    inexact = false,
    activities = NO_ACTIVITIES,
  }: {
    settings: Pick<
      NotificationSettings,
      'classReminders' | 'classReminderOffset'
    >;
    now?: number;
    /** Android without the exact alarm permission; see deadline reminders. */
    inexact?: boolean;
    activities?: ClassActivityCover;
  },
): PlannedClassReminder[] => {
  if (!settings.classReminders) {
    return [];
  }
  return classes
    .filter(c => getReminderTime(c, settings) > now)
    .sort((a, b) => a.start - b.start || a.key.localeCompare(b.key))
    .slice(0, MAX_CLASS_REMINDERS)
    .map(c =>
      activities.scheduled.has(c.key)
        ? {
            identifier: buildBackupIdentifier(c, settings),
            date: getReminderTime(c, settings) + BACKUP_DELAY_MS,
            upcoming: c,
          }
        : {
            identifier: `${buildClassReminderPrefix(c)}${settings.classReminderOffset}${inexact ? ':inexact' : ''}`,
            date: getReminderTime(c, settings),
            upcoming: c,
          },
    );
};

/**
 * A reminder's text, titled with its kind as the other notifications are: the
 * course, then when the class starts and where. Tapping it opens the course,
 * or Today when the class matches no course.
 */
export const buildClassReminderContent = ({
  courseId,
  courseName,
  location,
  start,
}: UpcomingClass) => ({
  title: t('notifyClassReminder'),
  subtitle: courseName,
  body: [
    // In Beijing time, as Today lists the class, saying so on a phone elsewhere
    showsBeijingTime(start)
      ? formatTime(toBeijingWallClock(start))
      : t('classStartsAtBeijing', {
          time: formatTime(toBeijingWallClock(start)),
        }),
    location,
  ]
    .filter(Boolean)
    .join(' · '),
  data: courseId ? { type: 'course', id: courseId } : { type: 'today' },
  // Stacked together in the iOS notification center.
  threadIdentifier: notificationChannels.classes,
  // Shown during a Focus on iOS, unless the user turns that off for learnX.
  interruptionLevel: 'timeSensitive' as const,
});

/**
 * Makes the scheduled class reminders match the plan: cancels the ones no
 * longer wanted (class moved, turned off) and schedules the new ones. A
 * backup that is about to come stays unless its activity is showing. Without
 * the permission, cancels them all.
 */
export const syncClassReminders = async (
  classes: UpcomingClass[],
  options: Omit<Parameters<typeof planClassReminders>[1], 'inexact'>,
) => {
  const granted = (await getNotificationPermission()) === 'granted';
  const { settings, activities = NO_ACTIVITIES, now = Date.now() } = options;
  const enabled = granted && settings.classReminders;
  const plan = enabled
    ? planClassReminders(classes, {
        ...options,
        inexact: !(await canScheduleExactAlarms()),
      })
    : [];
  const due = new Set(
    enabled
      ? classes
          .filter(
            c =>
              getReminderTime(c, settings) <= now &&
              !activities.showing.has(c.key),
          )
          .map(c => buildBackupIdentifier(c, settings))
      : [],
  );
  await reconcileScheduled(
    id => id.startsWith(PREFIX),
    plan.map(r => ({
      identifier: r.identifier,
      content: buildClassReminderContent(r.upcoming),
      trigger: buildDateTrigger(r.date, notificationChannels.classes),
    })),
    id => due.has(id),
  );
};

/** Cancels every class reminder, e.g. when logging out. */
export const cancelClassReminders = () =>
  cancelScheduled(id => id.startsWith(PREFIX));
