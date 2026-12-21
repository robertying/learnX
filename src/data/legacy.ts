import AsyncStorage from '@react-native-async-storage/async-storage';
import { type AppState, useAppStateStore } from 'data/appState';
import {
  type CalendarSyncState,
  useCalendarSyncStore,
} from 'data/calendarSync';
import {
  defaultSettings,
  mergeSettings,
  useSettingsStore,
} from 'data/settings';
import { bookmarkLists } from 'data/pendingActions';
import { kvStorage } from 'data/storage';
import { SettingsState } from 'data/types/state';
import {
  bookmarkTypes,
  createEmptyUserData,
  convertFavoritesToActions,
  mergeUserData,
  UserData,
  useUserDataStore,
} from 'data/userData';

/**
 * Up to 18.0.x redux-persist kept user data in AsyncStorage: settings under
 * their own key, and favorites, archives, hidden courses and the course order
 * inside the slices of the root key, with the semester being shown.
 */
export const LEGACY_ROOT_KEY = 'persist:root';
export const LEGACY_SETTINGS_KEY = 'persist:settings';

/** Set in the key-value store once the legacy data has been read. */
export const LEGACY_IMPORTED_KEY = 'legacyUserDataImported';

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(item => typeof item === 'string');

/**
 * redux-persist stores an object whose values are themselves JSON strings,
 * e.g. `{"graduate":"true","alarms":"{\"courseAlarm\":false}"}`. Keys that
 * don't parse are skipped.
 */
export const parseLegacyPersist = (raw: string | null): Json | null => {
  if (!raw) {
    return null;
  }
  try {
    const outer: unknown = JSON.parse(raw);
    if (!isObject(outer)) {
      return null;
    }
    const result: Json = {};
    for (const [key, value] of Object.entries(outer)) {
      if (key === '_persist' || typeof value !== 'string') {
        continue;
      }
      try {
        result[key] = JSON.parse(value);
      } catch {}
    }
    return result;
  } catch {
    return null;
  }
};

const isStringRecord = (value: unknown): value is Record<string, string> =>
  !!value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.values(value).every(item => typeof item === 'string');

/**
 * Moves what settings used to hold besides settings into its own store: the
 * calendar sync's bookkeeping (`data/calendarSync`) and what the user has
 * seen (`data/appState`). Values of the wrong type are dropped. Returns the
 * rest, the settings themselves.
 */
const moveOutOfSettings = (saved: Record<string, unknown>) => {
  const {
    courseCalendarId,
    assignmentCalendarId,
    assignmentReminderId,
    syncedCalendarAssignments,
    syncedReminderAssignments,
    // The changelog's badge is gone, so its version isn't kept.
    lastShowChangelogVersion: _changelog,
    courseInformationSharingBadgeShown,
    newUpdate: _transient,
    ...rest
  } = saved;

  const calendarSync: Partial<CalendarSyncState> = {};
  const ids = { courseCalendarId, assignmentCalendarId, assignmentReminderId };
  for (const [key, id] of Object.entries(ids)) {
    if (typeof id === 'string') {
      calendarSync[key as keyof typeof ids] = id;
    }
  }
  if (isStringRecord(syncedCalendarAssignments)) {
    calendarSync.syncedCalendarAssignments = syncedCalendarAssignments;
  }
  if (isStringRecord(syncedReminderAssignments)) {
    calendarSync.syncedReminderAssignments = syncedReminderAssignments;
  }
  if (Object.keys(calendarSync).length > 0) {
    useCalendarSyncStore.setState(calendarSync);
  }

  const appState: Partial<AppState> = {};
  if (courseInformationSharingBadgeShown === true) {
    appState.courseSharingSeen = true;
  }
  if (Object.keys(appState).length > 0) {
    useAppStateStore.setState(appState);
  }

  return rest;
};

/** Settings whose default is undefined, with the type they must have. */
const optionalSettings: Partial<Record<keyof SettingsState, 'number'>> = {
  calendarEventLength: 'number',
};

/**
 * Keeps the saved settings whose type matches what the app expects. What
 * 18.0.x kept in settings besides settings goes through `moveOutOfSettings`
 * first.
 */
export const convertLegacySettings = (saved: Json): Partial<SettingsState> => {
  const result: Json = {};
  for (const [key, value] of Object.entries(saved)) {
    const optional = optionalSettings[key as keyof SettingsState];
    const fallback = defaultSettings[key as keyof SettingsState];
    const valid = optional
      ? typeof value === optional
      : isObject(fallback)
        ? isObject(value)
        : fallback !== undefined && typeof value === typeof fallback;
    if (valid) {
      result[key] = value;
    }
  }
  return result as Partial<SettingsState>;
};

/** Picks the user's own data out of the slices of the legacy root. */
export const convertLegacyUserData = (root: Json): Partial<UserData> => {
  const result: Partial<UserData> = {};

  const semesters = root.semesters;
  if (isObject(semesters) && typeof semesters.current === 'string') {
    result.currentSemester = semesters.current;
  }

  const courses = root.courses;
  if (isObject(courses)) {
    if (isStringArray(courses.hidden)) {
      result.hiddenCourses = courses.hidden;
    }
    if (isStringArray(courses.order)) {
      result.courseOrder = courses.order;
    }
  }

  for (const type of bookmarkTypes) {
    // The slices were named like the lists.
    const slice = root[bookmarkLists[type]];
    if (!isObject(slice)) {
      continue;
    }
    if (isStringArray(slice.favorites)) {
      // Sent to the website's favorites, like any favorite kept on the phone.
      result.pendingActions = [
        ...(result.pendingActions ?? []),
        ...convertFavoritesToActions({ [type]: slice.favorites }),
      ];
    }
    if (isStringArray(slice.archived)) {
      result.archived ??= createEmptyUserData().archived;
      result.archived[type] = [...new Set(slice.archived)];
    }
  }

  return result;
};

const importLegacy = async () => {
  if (kvStorage.getItem(LEGACY_IMPORTED_KEY)) {
    return;
  }

  const [rawRoot, rawSettings] = await Promise.all([
    AsyncStorage.getItem(LEGACY_ROOT_KEY),
    AsyncStorage.getItem(LEGACY_SETTINGS_KEY),
  ]);

  const settings = parseLegacyPersist(rawSettings);
  if (settings) {
    const rest = convertLegacySettings(moveOutOfSettings(settings));
    useSettingsStore.setState(current => mergeSettings(current, rest));
  }

  const root = parseLegacyPersist(rawRoot);
  if (root) {
    useUserDataStore.setState(current =>
      mergeUserData(current, convertLegacyUserData(root)),
    );
  }

  // The stores wrote synchronously above, so the import is done. The server
  // data in the root key is fetched again into the query cache.
  kvStorage.setItem(LEGACY_IMPORTED_KEY, '1');
  if (rawRoot || rawSettings) {
    await AsyncStorage.multiRemove([LEGACY_ROOT_KEY, LEGACY_SETTINGS_KEY]);
  }
};

let importing: Promise<void> | null = null;

/**
 * Moves user data saved by 18.0.x into the new stores, once. Later calls share
 * the first run; it never rejects, and a failed run retries on next launch.
 */
export const importLegacyUserData = () => {
  importing ??= importLegacy().catch(() => {
    importing = null;
  });
  return importing;
};
