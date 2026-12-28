import * as Calendar from 'expo-calendar';
import dayjs from 'dayjs';
import { getSettings } from 'data/settings';
import {
  type AssignmentEventType,
  clearClassWeeksWritten,
  clearEventIds,
  getAssignmentEventIds,
  getAssignmentsWritten,
  getCalendarSync,
  removeEventIdForAssignment,
  resetCalendarSync,
  setAssignmentsWritten,
  setEventIdForAssignment,
  setSyncedCalendarId,
  type SyncedCalendar,
} from 'data/calendarSync';
import { getCachedCourses } from 'data/queries';
import { Assignment, SettingsState } from 'data/types/state';
import { brandColors } from 'theme';
import {
  AssignmentEventInput,
  assignmentCalendarReminderName,
  buildAssignmentEventDetails,
  buildAssignmentEventInputs,
  buildAssignmentReminderDetails,
  sortCalendarSources,
  courseCalendarName,
  dedupeAndSortICSEvents,
  findWrittenEvent,
  toTimestamp,
  exportCalendarName,
  findSyncedCalendars,
  toICSEvent,
} from 'helpers/calendar/details';
import { CalendarError } from 'services/calendar/errors';
import { setCustomKey } from 'services/crashReporting';
import { buildICS } from 'helpers/calendar/ics';
import { isAndroid, isApple } from 'helpers/platform';
import { hash } from 'helpers/text';

const permissions = {
  calendar: {
    get: Calendar.getCalendarPermissions,
    request: Calendar.requestCalendarPermissions,
    error: 'calendarPermission',
  },
  reminder: {
    get: Calendar.getRemindersPermissions,
    request: Calendar.requestRemindersPermissions,
    error: 'reminderPermission',
  },
} as const;

const accessListeners = new Set<() => void>();

/**
 * Calls `listener` after each answer to a request for calendar or Reminders
 * access, wherever in the app it was asked, so what shows the access doesn't
 * wait for the app to come back to the front: a Mac's dialog doesn't make it
 * leave. Returns a function that stops it.
 */
export const onAccessAnswered = (listener: () => void) => {
  accessListeners.add(listener);
  return () => {
    accessListeners.delete(listener);
  };
};

/** Whether learnX may use the calendars or Reminders, asking if it may not. */
export const getAndRequestPermission = async (
  type: 'calendar' | 'reminder',
) => {
  if (await hasPermission(type)) {
    return true;
  }
  const { status } = await permissions[type].request();
  accessListeners.forEach(listener => listener());
  return status === 'granted';
};

/** Whether learnX may use the calendars or Reminders now, without asking. */
export const hasPermission = async (type: 'calendar' | 'reminder') =>
  (await permissions[type].get()).status === 'granted';

/**
 * Throws without the permission. `ask` asks for it first: only for what the
 * user just did, never for a sync the app starts by itself.
 */
export const requirePermission = async (
  type: 'calendar' | 'reminder',
  { ask }: { ask: boolean },
) => {
  if (!(await (ask ? getAndRequestPermission(type) : hasPermission(type)))) {
    throw new CalendarError(permissions[type].error);
  }
};

/**
 * The calendars or Reminders lists of a type. Throws `noProvider` when the
 * Android device has no calendar provider to list them from (some phones ship
 * without one, or let it be turned off): the query then returns no cursor,
 * which expo-calendar rejects with `ERR_COULD_NOT_EXECUTE_QUERY`.
 */
export const listCalendars = async (entityType: Calendar.EntityTypes) => {
  try {
    return await Calendar.getCalendars(entityType);
  } catch (error) {
    if (
      isAndroid() &&
      (error as { code?: unknown } | null)?.code ===
        'ERR_COULD_NOT_EXECUTE_QUERY'
    ) {
      throw new CalendarError('noProvider');
    }
    throw error;
  }
};

/** Reminders on iOS, iPadOS and Mac; Android writes reminders as events. */
const isReminderList = (type: AssignmentEventType) =>
  isApple() && type === 'reminder';

/**
 * The access assignment sync of `type` needs: Reminders for reminders on
 * Apple platforms, the calendars otherwise.
 */
const getAssignmentAccess = (type: AssignmentEventType) =>
  isReminderList(type) ? 'reminder' : 'calendar';

/** Throws without the access assignment sync of `type` needs. */
export const requireAssignmentAccess = (
  type: AssignmentEventType,
  { ask }: { ask: boolean },
) => requirePermission(getAssignmentAccess(type), { ask });

/** The account of the user's default calendar for new events, if any. */
const getDefaultEventSource = () => {
  try {
    return Calendar.getDefaultCalendarSync().source;
  } catch {
    return undefined;
  }
};

/**
 * Where a new calendar or list may go, in the order to try: see
 * `sortCalendarSources`. Reminders have no default list to follow.
 */
const getAppleCalendarSources = async (entityType: Calendar.EntityTypes) =>
  sortCalendarSources(Calendar.getSourcesSync(), {
    defaultSource:
      entityType === Calendar.EntityTypes.EVENT
        ? getDefaultEventSource()
        : undefined,
    inUse: (await listCalendars(entityType)).map(c => c.source),
  });

const androidCalendarSource = {
  name: 'learnX',
  isLocalAccount: true,
} as Calendar.Source;

/** A calendar or list learnX keeps its entries in. */
interface CalendarSpec {
  setting: SyncedCalendar;
  title: string;
  name: string;
  entityType: Calendar.EntityTypes;
  /** Runs before a new calendar is created */
  onCreate?: () => void;
}

/**
 * Returns the stored calendar or creates one when no match exists. The id is saved in `data/calendarSync`.
 */
const getOrCreateCalendar = async (
  spec: CalendarSpec,
): Promise<Calendar.ExpoCalendar> =>
  (await findCalendar(spec)) ?? createCalendar(spec);

/**
 * Finds a calendar by its saved id. Android also adopts one by name.
 */
const findCalendar = async ({ setting, title, entityType }: CalendarSpec) => {
  // Listed by type, since EventKit guards each with its own permission:
  // Reminders sync works with only Reminders access.
  const calendars = await listCalendars(entityType);

  const storedId = getCalendarSync()[setting];
  const storedCalendar = storedId
    ? calendars.find(value => value.id === storedId)
    : undefined;
  if (storedCalendar) {
    return storedCalendar;
  }

  // A name alone cannot identify the owner across iCloud and other accounts.
  // Android calendars keep their legacy local-account lookup.
  if (isApple()) return undefined;
  const existingCalendar = calendars.find(value => value.title === title);
  if (existingCalendar) {
    setSyncedCalendarId(setting, existingCalendar.id);
  }
  return existingCalendar;
};

const createCalendar = async ({
  setting,
  title,
  name,
  entityType,
  onCreate,
}: CalendarSpec) => {
  onCreate?.();

  const sources = isApple()
    ? await getAppleCalendarSources(entityType)
    : [androidCalendarSource];
  if (sources.length === 0) {
    throw new CalendarError('noSource');
  }

  // An account that refuses new calendars (Google, Exchange) fails the save:
  // the next one is tried, and the last failure is thrown.
  let failure: unknown;
  for (const source of sources) {
    let newCalendar: Calendar.ExpoCalendar;
    try {
      newCalendar = await Calendar.createCalendar({
        title,
        color: brandColors.light,
        entityType,
        sourceId: source.id,
        source,
        name,
        ownerAccount: 'learnX',
        accessLevel: Calendar.CalendarAccessLevel.OWNER,
      });
    } catch (err) {
      failure = err;
      continue;
    }
    if (newCalendar.id) {
      setSyncedCalendarId(setting, newCalendar.id);
    }
    return newCalendar;
  }
  throw failure;
};

const courseCalendar: CalendarSpec = {
  setting: 'courseCalendarId',
  title: courseCalendarName,
  name: courseCalendarName,
  entityType: Calendar.EntityTypes.EVENT,
  // Every week is written again into the new calendar.
  onCreate: () => clearClassWeeksWritten(),
};

const assignmentCalendar: CalendarSpec = {
  setting: 'assignmentCalendarId',
  title: assignmentCalendarReminderName,
  // Not a typo: this calendar has always used the course calendar's name
  name: courseCalendarName,
  entityType: Calendar.EntityTypes.EVENT,
  onCreate: () => clearEventIds('calendar'),
};

const assignmentReminderList: CalendarSpec = {
  setting: 'assignmentReminderId',
  title: assignmentCalendarReminderName,
  name: assignmentCalendarReminderName,
  entityType: Calendar.EntityTypes.REMINDER,
  onCreate: () => clearEventIds('reminder'),
};

export const getCourseCalendar = () => getOrCreateCalendar(courseCalendar);

/**
 * The course calendar if it's there (stored, or adopted by its title), else
 * undefined: it isn't created.
 */
export const findCourseCalendar = () => findCalendar(courseCalendar);

/** Where assignment sync of `type` keeps its entries. */
const getAssignmentSpec = (type: AssignmentEventType) =>
  isReminderList(type) ? assignmentReminderList : assignmentCalendar;

/**
 * The calendar (or, for reminders on Apple platforms, the Reminders list)
 * assignment sync of `type` writes to, created when it isn't there.
 */
export const getAssignmentCalendar = (type: AssignmentEventType) =>
  getOrCreateCalendar(getAssignmentSpec(type));

const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * How long before its deadline a reminder may be due: its alert moves its date
 * that far ahead (`buildAssignmentReminderDetails`).
 */
const REMINDER_LEAD_MS = 30 * DAY_MS;

const stripDoneMark = (title: string | undefined) => title?.replace(/^✅ /, '');

/**
 * The events of `calendar` from a day before the first of these deadlines to
 * a day after the last.
 */
const listEventsAround = (
  calendar: Calendar.ExpoCalendar,
  inputs: AssignmentEventInput[],
) => {
  const deadlines = inputs.map(input => input.dueDate.valueOf());
  return calendar.listEvents(
    new Date(Math.min(...deadlines) - DAY_MS),
    new Date(Math.max(...deadlines) + DAY_MS),
  );
};

/**
 * Takes over entries already in `calendar` for assignments with no saved
 * event or reminder, so a sync whose saved ids are gone (a reinstall, which
 * keeps the calendar and adopts it by its title) updates them instead of
 * adding each assignment a second time. Nothing in an entry names its
 * assignment, so one matches by title (with or without the submitted mark,
 * and the "Title - Course" form earlier versions wrote) and deadline: an
 * event ends at it, a reminder is due at or before it.
 */
const adoptExistingEntries = async (
  type: AssignmentEventType,
  calendar: Calendar.ExpoCalendar,
  inputs: AssignmentEventInput[],
) => {
  const synced = getAssignmentEventIds(type);
  const missing = inputs.filter(input => !synced[input.assignmentId]);
  if (missing.length === 0) {
    return;
  }
  const isReminder = isReminderList(type);
  let entries: { id: string; title?: string; due: number }[];
  try {
    entries = isReminder
      ? (await calendar.listReminders()).flatMap(r =>
          r.id
            ? [{ id: r.id, title: r.title, due: toTimestamp(r.dueDate) }]
            : [],
        )
      : (await listEventsAround(calendar, missing)).map(e => ({
          id: e.id,
          title: e.title,
          due: toTimestamp(e.endDate),
        }));
  } catch {
    return;
  }
  const taken = new Set(Object.values(synced));
  for (const input of missing) {
    const deadline = input.dueDate.valueOf();
    const match = entries.find(
      entry =>
        !taken.has(entry.id) &&
        [input.title, input.formerTitle].includes(stripDoneMark(entry.title)) &&
        (isReminder
          ? entry.due <= deadline && entry.due >= deadline - REMINDER_LEAD_MS
          : entry.due === deadline),
    );
    if (match) {
      taken.add(match.id);
      setEventIdForAssignment(type, input.assignmentId, match.id);
    }
  }
};

/**
 * The ids of the entries in `calendar` around these assignments' deadlines:
 * every reminder (done ones too), or the events from a day before the first
 * deadline to a day after the last.
 */
const listEntryIds = async (
  type: AssignmentEventType,
  calendar: Calendar.ExpoCalendar,
  inputs: AssignmentEventInput[],
) => {
  if (isReminderList(type)) {
    return (await calendar.listReminders()).map(r => r.id);
  }
  return (await listEventsAround(calendar, inputs)).map(e => e.id);
};

/**
 * Whether an assignment the sync would write has no event or reminder: never
 * written, deleted in Calendar or Reminders, or gone with its whole calendar
 * or list. One listing at most, so it can run on every refresh, while the
 * sync itself runs only when the assignments or settings change. False
 * without the access (it never asks) or when the calendar can't be listed.
 */
export const hasMissingAssignmentEntries = async (
  type: AssignmentEventType,
  assignments: Assignment[],
) => {
  const inputs = buildAssignmentEventInputs(assignments, getCachedCourses());
  if (
    inputs.length === 0 ||
    !(await hasPermission(getAssignmentAccess(type)))
  ) {
    return false;
  }
  const calendar = await findCalendar(getAssignmentSpec(type));
  const synced = getAssignmentEventIds(type);
  if (!calendar || inputs.some(input => !synced[input.assignmentId])) {
    return true;
  }
  let ids: Set<string | undefined>;
  try {
    ids = new Set(await listEntryIds(type, calendar, inputs));
  } catch {
    return false;
  }
  return inputs.some(input => !ids.has(synced[input.assignmentId]));
};

/** The synced event or reminder with this id; throws when it's gone. */
const getEntry = (type: AssignmentEventType, id: string) =>
  isReminderList(type)
    ? Calendar.ExpoCalendarReminder.get(id)
    : Calendar.ExpoCalendarEvent.get(id);

type EntryDetails =
  | {
      reminder: true;
      details: ReturnType<typeof buildAssignmentReminderDetails>;
    }
  | {
      reminder: false;
      details: ReturnType<typeof buildAssignmentEventDetails>;
    };

/** What the assignment's event or reminder says. */
const buildEntryDetails = (
  type: AssignmentEventType,
  settings: SettingsState,
  input: AssignmentEventInput,
): EntryDetails =>
  isReminderList(type)
    ? {
        reminder: true,
        details: buildAssignmentReminderDetails(settings, input),
      }
    : {
        reminder: false,
        details: buildAssignmentEventDetails(settings, input),
      };

/**
 * Updates the assignment's event. Some calendar providers (mostly on Honor
 * phones) hide or replace an event while it's updated, so expo-calendar's
 * read-back after the update fails though the update went through. When the
 * update fails, the event is looked up by what was just written around its
 * deadline: found, under its id or a new one, the update counts as done and
 * the id is kept; not found, the failure stands. Which case happened goes to
 * crash reports as a custom key.
 */
const updateEvent = async (
  type: AssignmentEventType,
  calendar: Calendar.ExpoCalendar,
  assignmentId: string,
  event: Calendar.ExpoCalendarEvent,
  details: ReturnType<typeof buildAssignmentEventDetails>,
) => {
  try {
    await event.update(details);
  } catch (error) {
    const deadline = toTimestamp(details.endDate);
    const events = await calendar
      .listEvents(new Date(deadline - DAY_MS), new Date(deadline + DAY_MS))
      .catch(() => []);
    const synced = getAssignmentEventIds(type);
    const id = synced[assignmentId];
    const taken = new Set(
      Object.entries(synced).flatMap(([other, otherId]) =>
        other === assignmentId ? [] : [otherId],
      ),
    );
    const written = findWrittenEvent(events, details, id, taken);
    if (!written) {
      throw error;
    }
    setCustomKey(
      'calendar_update_readback',
      written === id ? 'same_id' : 'new_id',
    );
    setEventIdForAssignment(type, assignmentId, written);
  }
};

/**
 * Updates the assignment's event or reminder, or creates it when there is
 * none or the user deleted it.
 */
const saveAssignmentEvent = async (
  type: AssignmentEventType,
  calendar: Calendar.ExpoCalendar,
  assignmentId: string,
  entry: EntryDetails,
) => {
  const syncedId = getAssignmentEventIds(type)[assignmentId];

  if (syncedId) {
    let saved;
    try {
      saved = await getEntry(type, syncedId);
    } catch {
      // Deleted outside learnX: made again below.
      removeEventIdForAssignment(type, assignmentId);
    }
    if (saved) {
      await (entry.reminder
        ? (saved as Calendar.ExpoCalendarReminder).update(entry.details)
        : updateEvent(
            type,
            calendar,
            assignmentId,
            saved as Calendar.ExpoCalendarEvent,
            entry.details,
          ));
      return;
    }
  }
  const id = entry.reminder
    ? (await calendar.createReminder(entry.details)).id
    : (await calendar.createEvent(entry.details)).id;
  if (id) {
    setEventIdForAssignment(type, assignmentId, id);
  }
};

/**
 * Writes each assignment's event or reminder that isn't there as it was last
 * written: never written, changed since, or deleted outside learnX. Each
 * write is a save to the calendar store (and, for an iCloud calendar, an
 * upload), while the sync runs with every change to the assignments, most
 * of which leave the entries as they are.
 */
const saveAssignmentEvents = async (
  type: AssignmentEventType,
  settings: SettingsState,
  calendar: Calendar.ExpoCalendar,
  inputs: AssignmentEventInput[],
) => {
  if (inputs.length === 0) {
    return;
  }
  const synced = getAssignmentEventIds(type);
  const written = getAssignmentsWritten(type);
  // One listing tells which entries are still there, so the unchanged ones
  // need no read each; when it fails, every entry is written.
  const present = await listEntryIds(type, calendar, inputs).then(
    ids => new Set(ids),
    () => new Set<string | undefined>(),
  );
  const done: Record<string, string> = {};
  const results = await Promise.allSettled(
    inputs.map(async input => {
      const entry = buildEntryDetails(type, settings, input);
      const key = hash(JSON.stringify(entry.details));
      const id = synced[input.assignmentId];
      if (id && present.has(id) && written[input.assignmentId] === key) {
        return;
      }
      await saveAssignmentEvent(type, calendar, input.assignmentId, entry);
      done[input.assignmentId] = key;
    }),
  );
  setAssignmentsWritten(type, done);
  const failure = results.find(result => result.status === 'rejected');
  if (failure) {
    throw failure.reason;
  }
};

/**
 * Deletes the synced events or reminders of these assignments (archived or
 * hidden since) and forgets them. One that's already gone is just forgotten.
 */
const removeAssignmentEvents = async (
  type: AssignmentEventType,
  ids: string[],
) => {
  const synced = getAssignmentEventIds(type);
  await Promise.all(
    ids
      .filter(id => synced[id])
      .map(async id => {
        try {
          await (await getEntry(type, synced[id])).delete();
        } catch {}
        removeEventIdForAssignment(type, id);
      }),
  );
};

/**
 * Writes `assignments` to the calendar or reminders, and deletes the entries
 * of `removed` (assignments archived or hidden since they were written).
 * `ask` asks for the permission when it's missing; see `requirePermission`.
 * Required, so a new caller decides whether it may show a prompt.
 */
export const saveAssignmentsToReminderOrCalendar = async (
  type: AssignmentEventType,
  assignments: Assignment[],
  removed: string[],
  { ask }: { ask: boolean },
) => {
  const settings = getSettings();

  await requireAssignmentAccess(type, { ask });

  const calendar = await getAssignmentCalendar(type);

  const inputs = buildAssignmentEventInputs(assignments, getCachedCourses());
  await adoptExistingEntries(type, calendar, inputs);
  await saveAssignmentEvents(type, settings, calendar, inputs);
  await removeAssignmentEvents(type, removed);
};

/**
 * Deletes the calendars and the Reminders list learnX created or adopted.
 * Asks for Reminders access only when there may be a list to delete: one was
 * made, or Reminders sync is on.
 */
export const removeCalendars = async () => {
  await requirePermission('calendar', { ask: true });

  const synced = getCalendarSync();
  const reminderList =
    isApple() &&
    (!!synced.assignmentReminderId ||
      getSettings().assignmentReminderSync ||
      (await hasPermission('reminder')));
  if (reminderList) {
    await requirePermission('reminder', { ask: true });
  }

  // Events only: with no type, iOS also needs Reminders access.
  const calendars = await listCalendars(Calendar.EntityTypes.EVENT);
  const reminders = reminderList
    ? await listCalendars(Calendar.EntityTypes.REMINDER)
    : [];

  // Never infer permission to delete a whole calendar from its display name.
  const eventIds = new Set([
    synced.courseCalendarId,
    synced.assignmentCalendarId,
    ...(isAndroid() ? [synced.assignmentReminderId] : []),
  ]);
  const existingCalendars = [
    ...calendars.filter(c => !!c.id && eventIds.has(c.id)),
    ...reminders.filter(c => !!c.id && c.id === synced.assignmentReminderId),
  ];
  // Keep the ids for retry on failure. A retry skips calendars already gone.
  const results = await Promise.allSettled(
    existingCalendars.map(c => c.delete()),
  );
  const failure = results.find(result => result.status === 'rejected');
  if (failure) throw failure.reason;

  resetCalendarSync();
};

export const exportSyncedCalendarsToICS = async () => {
  await requirePermission('calendar', { ask: true });

  const calendars = await listCalendars(Calendar.EntityTypes.EVENT);
  const { courseCalendars, assignmentCalendars } = findSyncedCalendars(
    calendars,
    getCalendarSync(),
  );

  const startDate = dayjs().subtract(1, 'year').toDate();
  const endDate = dayjs().add(1, 'year').toDate();

  const events = (
    await Promise.all(
      [...courseCalendars, ...assignmentCalendars].map(async calendar => {
        const isCourse = courseCalendars.includes(calendar);
        return (await calendar.listEvents(startDate, endDate)).map(e =>
          toICSEvent(e, isCourse),
        );
      }),
    )
  ).flat();

  if (events.length === 0) {
    throw new CalendarError('noEvents');
  }

  return buildICS(exportCalendarName, dedupeAndSortICSEvents(events));
};
