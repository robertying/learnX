import dayjs from 'dayjs';
import { FailReason } from '@robertying/thu-learn-lib';
import { assignmentsQuery, noticesQuery } from 'data/content';
import { mockAssignments, mockNotices } from 'data/mock';
import { clearQueryCache, queryClient } from 'data/queryClient';
import { getCachedWeekSessions } from 'data/schedule';
import { resetSettings, setSetting } from 'data/settings';
import {
  queueAction,
  resetUserData,
  setArchived,
  setCourseHidden,
  setCurrentSemester,
} from 'data/userData';
import {
  cancelClassActivities,
  syncClassActivities,
} from 'services/classActivities';
import {
  cancelClassReminders,
  syncClassReminders,
} from 'services/classReminders';
import {
  cancelDeadlineReminders,
  syncDeadlineReminders,
} from 'services/deadlineReminders';
import {
  clearShortcuts,
  saveUpcomingClasses,
  saveUpcomingDeadlines,
} from 'services/shortcuts';
import { updateSpotlight } from 'services/spotlight';
import { AppState, type AppStateStatus } from 'react-native';
import { recordError } from 'services/crashReporting';
import { mockClock } from 'test-utils/locale';
import {
  clearSurfaces,
  refreshSurfaces,
  MISSING_CHECK_MS,
  SETTINGS_SETTLE_MS,
  subscribeSurfaceErrors,
  watchSurfaces,
} from 'services/surfaces';
import { updateDeadlineWidget, updateUpNextWidget } from 'widgets';
import {
  hasMissingSyncedClasses,
  getSyncedClassWeeks,
  updateSyncedClasses,
} from 'services/calendar/classes';
import { hasMissingAssignmentEntries } from 'services/calendar/calendars';
import { CalendarError } from 'services/calendar/errors';

jest.mock('data/source', () => ({
  dataSource: require('data/mockSource').mockSource,
}));
jest.mock('services/crashReporting', () => ({ recordError: jest.fn() }));
jest.mock('widgets', () => ({
  updateDeadlineWidget: jest.fn(),
  updateUpNextWidget: jest.fn(),
}));
jest.mock('services/spotlight', () => ({
  updateSpotlight: jest.fn(async () => {}),
  clearSpotlight: jest.fn(),
}));
jest.mock('services/shortcuts', () => ({
  saveUpcomingDeadlines: jest.fn(),
  saveUpcomingClasses: jest.fn(),
  clearShortcuts: jest.fn(),
}));
jest.mock('services/deadlineReminders', () => ({
  syncDeadlineReminders: jest.fn(async () => {}),
  cancelDeadlineReminders: jest.fn(async () => {}),
}));
jest.mock('services/classReminders', () => ({
  syncClassReminders: jest.fn(async () => {}),
  cancelClassReminders: jest.fn(async () => {}),
}));
jest.mock('services/classActivities', () => ({
  syncClassActivities: jest.fn(async () => ({
    scheduled: new Set(),
    showing: new Set(),
  })),
  cancelClassActivities: jest.fn(async () => {}),
}));
jest.mock('services/calendar/actions', () => ({
  syncAssignments: jest.fn(async () => undefined),
}));
jest.mock('services/calendar/classes', () => ({
  updateSyncedClasses: jest.fn(async () => {}),
  hasMissingSyncedClasses: jest.fn(async () => false),
  getSyncedClassWeeks: jest.fn(() => []),
}));
jest.mock('services/calendar/calendars', () => ({
  hasMissingAssignmentEntries: jest.fn(async () => false),
}));
jest.mock('services/coursex', () => ({
  uploadCourses: jest.fn(async () => {}),
}));
jest.mock('data/schedule', () => ({
  getCachedWeekSessions: jest.fn(() => ({ sessions: [], source: 'none' })),
}));

const { syncAssignments } = jest.requireMock('services/calendar/actions') as {
  syncAssignments: jest.Mock;
};

const semester = 'semester';
// Due ahead, so the calendar sync writes them all.
const assignments = mockAssignments.slice(0, 3).map(a => ({
  ...a,
  courseId: a.courseId ?? 'course',
  deadline: dayjs().add(1, 'week').format(),
}));

const cacheAssignments = (list = assignments) =>
  queryClient.setQueryData(assignmentsQuery(semester).queryKey, list as never);

/** Moves the clock past the wait between two missing checks. */
const aMinuteLater = () => {
  const now = Date.now();
  jest.spyOn(Date, 'now').mockReturnValue(now + MISSING_CHECK_MS);
};

beforeEach(async () => {
  jest.useFakeTimers();
  clearQueryCache();
  resetUserData();
  resetSettings();
  setCurrentSemester(semester);
  // Once `watchSurfaces` runs, the resets above schedule a refresh.
  await jest.advanceTimersByTimeAsync(SETTINGS_SETTLE_MS);
  await clearSurfaces();
  jest
    .mocked(getCachedWeekSessions)
    .mockReturnValue({ sessions: [], source: 'none' });
  jest.clearAllMocks();
});

it('keeps what the outputs had until the lists are loaded', async () => {
  await refreshSurfaces();
  expect(updateDeadlineWidget).not.toHaveBeenCalled();
  expect(syncDeadlineReminders).not.toHaveBeenCalled();
  expect(saveUpcomingDeadlines).not.toHaveBeenCalled();
  expect(updateUpNextWidget).not.toHaveBeenCalled();
});

it('updates every output from the cached lists, once per change', async () => {
  cacheAssignments();
  queryClient.setQueryData(
    noticesQuery(semester).queryKey,
    mockNotices.slice(0, 2) as never,
  );
  await refreshSurfaces();

  expect(updateDeadlineWidget).toHaveBeenCalledWith(assignments, {
    hiddenCourses: [],
    archived: [],
  });
  expect(syncDeadlineReminders).toHaveBeenCalledTimes(1);
  expect(updateSpotlight).toHaveBeenCalledTimes(1);
  expect(saveUpcomingDeadlines).toHaveBeenCalledTimes(1);

  await refreshSurfaces();
  expect(updateDeadlineWidget).toHaveBeenCalledTimes(1);
  expect(syncDeadlineReminders).toHaveBeenCalledTimes(1);
  expect(updateSpotlight).toHaveBeenCalledTimes(1);
});

it('follows archiving, without indexing Spotlight again', async () => {
  cacheAssignments();
  await refreshSurfaces();
  setArchived('assignment', [assignments[0].id], true);
  await refreshSurfaces();

  expect(updateDeadlineWidget).toHaveBeenLastCalledWith(assignments, {
    hiddenCourses: [],
    archived: [assignments[0].id],
  });
  expect(syncDeadlineReminders).toHaveBeenCalledTimes(2);
  expect(saveUpcomingDeadlines).toHaveBeenCalledTimes(2);
  expect(updateSpotlight).toHaveBeenCalledTimes(1);
});

it('writes shown assignments to the calendar only when the sync is on', async () => {
  cacheAssignments();
  await refreshSurfaces();
  expect(syncAssignments).not.toHaveBeenCalled();

  setArchived('assignment', [assignments[0].id], true);
  setSetting('assignmentCalendarSync', true);
  const errors: unknown[] = [];
  const unsubscribe = subscribeSurfaceErrors(message => errors.push(message));
  syncAssignments.mockResolvedValueOnce({ text: 'failed', type: 'error' });
  await refreshSurfaces();
  unsubscribe();

  expect(syncAssignments).toHaveBeenCalledTimes(1);
  // The archived one's entry is removed.
  expect(syncAssignments).toHaveBeenCalledWith(
    'calendar',
    assignments.slice(1),
    [assignments[0].id],
    { automatic: true },
  );
  expect(errors).toEqual([{ text: 'failed', type: 'error' }]);
});

it('writes shown assignments to Reminders when that sync is on, quietly when it works', async () => {
  cacheAssignments();
  setSetting('assignmentReminderSync', true);
  const errors: unknown[] = [];
  const unsubscribe = subscribeSurfaceErrors(message => errors.push(message));
  await refreshSurfaces();
  unsubscribe();
  expect(syncAssignments).toHaveBeenCalledWith('reminder', assignments, [], {
    automatic: true,
  });
  expect(errors).toEqual([]);
});

it('writes the calendar and Reminders again only when their data changed', async () => {
  cacheAssignments();
  setSetting('assignmentCalendarSync', true);
  setSetting('assignmentReminderSync', true);
  await refreshSurfaces();
  expect(syncAssignments).toHaveBeenCalledTimes(2);

  // Other lists, other settings and coming back to the app change nothing.
  queryClient.setQueryData(
    noticesQuery(semester).queryKey,
    mockNotices.slice(0, 1) as never,
  );
  setSetting('graduate', true);
  await refreshSurfaces();
  await refreshSurfaces();
  expect(syncAssignments).toHaveBeenCalledTimes(2);

  setArchived('assignment', [assignments[1].id], true);
  await refreshSurfaces();
  expect(syncAssignments).toHaveBeenCalledTimes(4);
});

it('writes the calendar and Reminders again when their entries went missing', async () => {
  cacheAssignments();
  setSetting('assignmentCalendarSync', true);
  await refreshSurfaces();
  expect(syncAssignments).toHaveBeenCalledTimes(1);

  // Nothing changed and nothing is missing: only the check runs.
  aMinuteLater();
  await refreshSurfaces();
  expect(hasMissingAssignmentEntries).toHaveBeenLastCalledWith(
    'calendar',
    assignments,
  );
  expect(syncAssignments).toHaveBeenCalledTimes(1);

  // The user deleted events in Calendar.
  jest.mocked(hasMissingAssignmentEntries).mockResolvedValueOnce(true);
  aMinuteLater();
  await refreshSurfaces();
  expect(syncAssignments).toHaveBeenCalledTimes(2);
  expect(syncAssignments).toHaveBeenLastCalledWith(
    'calendar',
    assignments,
    [],
    { automatic: true },
  );
});

it("doesn't check the calendar or Reminders while their sync is off", async () => {
  cacheAssignments();
  await refreshSurfaces();
  await refreshSurfaces();
  expect(hasMissingAssignmentEntries).not.toHaveBeenCalled();
});

it('checks for lost entries at most once a minute', async () => {
  cacheAssignments();
  setSetting('assignmentCalendarSync', true);
  // Everything is written on the first run, so nothing is checked.
  await refreshSurfaces();
  expect(hasMissingSyncedClasses).not.toHaveBeenCalled();

  // An item marked read a moment later refreshes without listing calendars.
  await refreshSurfaces();
  expect(hasMissingSyncedClasses).not.toHaveBeenCalled();
  expect(hasMissingAssignmentEntries).not.toHaveBeenCalled();

  aMinuteLater();
  await refreshSurfaces();
  expect(hasMissingSyncedClasses).toHaveBeenCalledTimes(1);
  expect(hasMissingAssignmentEntries).toHaveBeenCalledTimes(1);
  // Nothing is lost, and the outputs with no such check stay as they are.
  expect(syncAssignments).toHaveBeenCalledTimes(1);
  expect(updateDeadlineWidget).toHaveBeenCalledTimes(1);
  expect(syncDeadlineReminders).toHaveBeenCalledTimes(1);
});

it('writes the classes again when their events went missing', async () => {
  await refreshSurfaces();
  expect(updateSyncedClasses).toHaveBeenCalledTimes(1);
  aMinuteLater();
  await refreshSurfaces();
  expect(updateSyncedClasses).toHaveBeenCalledTimes(1);
  jest.mocked(hasMissingSyncedClasses).mockResolvedValueOnce(true);
  aMinuteLater();
  await refreshSurfaces();
  expect(updateSyncedClasses).toHaveBeenCalledTimes(2);
});

it('records a failed check and leaves the output as it is', async () => {
  await refreshSurfaces();
  jest
    .mocked(hasMissingSyncedClasses)
    .mockRejectedValueOnce(new Error('no calendar'));
  aMinuteLater();
  await refreshSurfaces();
  expect(recordError).toHaveBeenCalledWith(
    new Error('no calendar'),
    'Checking Calendar classes',
  );
  expect(updateSyncedClasses).toHaveBeenCalledTimes(1);
});

it("doesn't report a device with no calendar provider", async () => {
  await refreshSurfaces();
  jest
    .mocked(hasMissingSyncedClasses)
    .mockRejectedValueOnce(new CalendarError('noProvider'));
  aMinuteLater();
  await refreshSurfaces();
  expect(recordError).not.toHaveBeenCalled();
});

it('has no lists to show without a semester', async () => {
  cacheAssignments();
  setCurrentSemester(undefined as never);
  setSetting('assignmentReminderSync', true);
  await refreshSurfaces();
  expect(syncAssignments).not.toHaveBeenCalled();
});

it('feeds Up Next once the week is known', async () => {
  cacheAssignments();
  const start = Date.now() + 60 * 60 * 1000;
  jest.mocked(getCachedWeekSessions).mockReturnValue({
    source: 'courses',
    sessions: [
      {
        key: 'a',
        courseName: 'Course',
        location: 'Room',
        start,
        end: start + 60 * 60 * 1000,
      } as never,
    ],
  });
  await refreshSurfaces();

  expect(saveUpcomingClasses).toHaveBeenCalledWith([
    expect.objectContaining({ courseName: 'Course', start }),
  ]);
  expect(updateUpNextWidget).toHaveBeenCalledTimes(1);
  expect(syncClassReminders).toHaveBeenCalledWith(
    [expect.objectContaining({ courseName: 'Course', start })],
    expect.objectContaining({
      settings: expect.objectContaining({ classReminders: false }),
    }),
  );
});

it('tells the class reminders which classes have a Live Activity', async () => {
  cacheAssignments();
  const start = Date.now() + 60 * 60 * 1000;
  const session = (key: string) =>
    ({
      key,
      courseName: key,
      location: 'Room',
      start,
      end: start + 1,
    }) as never;
  jest.mocked(getCachedWeekSessions).mockReturnValue({
    source: 'courses',
    sessions: [session('a'), session('b')],
  });
  const activities = { scheduled: new Set(['a']), showing: new Set<string>() };
  jest.mocked(syncClassActivities).mockResolvedValueOnce(activities);
  await refreshSurfaces();
  expect(syncClassReminders).toHaveBeenCalledWith(
    [
      expect.objectContaining({ courseName: 'a' }),
      expect.objectContaining({ courseName: 'b' }),
    ],
    expect.objectContaining({ activities }),
  );
});

it('keeps the class reminders until the week is known', async () => {
  jest
    .mocked(getCachedWeekSessions)
    .mockReturnValue({ sessions: [], source: 'none' });
  cacheAssignments();
  await refreshSurfaces();
  expect(syncClassReminders).not.toHaveBeenCalled();
  expect(syncClassActivities).not.toHaveBeenCalled();
});

it('cancels the class reminders when cleared', async () => {
  await clearSurfaces();
  expect(cancelClassReminders).toHaveBeenCalled();
  expect(cancelClassActivities).toHaveBeenCalled();
});

it('is cleared only once the reminders are cancelled', async () => {
  let finish!: () => void;
  jest
    .mocked(cancelClassReminders)
    .mockImplementationOnce(() => new Promise<void>(r => (finish = r)));
  let cleared = false;
  const clearing = clearSurfaces().then(() => {
    cleared = true;
  });
  await jest.advanceTimersByTimeAsync(0);
  expect(cleared).toBe(false);
  finish();
  await clearing;
});

it('is cleared all the same when the reminders cannot be cancelled', async () => {
  jest
    .mocked(cancelDeadlineReminders)
    .mockRejectedValueOnce(new Error('no permission'));
  jest
    .mocked(cancelClassReminders)
    .mockRejectedValueOnce(new Error('no permission'));
  await expect(clearSurfaces()).resolves.toBeUndefined();
});

it('runs again after being cleared', async () => {
  cacheAssignments();
  await refreshSurfaces();
  await clearSurfaces();
  await refreshSurfaces();
  expect(syncDeadlineReminders).toHaveBeenCalledTimes(2);
});

it('redraws the widgets in the time format the device switched to', async () => {
  cacheAssignments();
  jest
    .mocked(getCachedWeekSessions)
    .mockReturnValue({ source: 'courses', sessions: [] });
  await refreshSurfaces();
  expect(updateDeadlineWidget).toHaveBeenCalledTimes(1);
  expect(updateUpNextWidget).toHaveBeenCalledTimes(1);

  mockClock.uses24hourClock = false;
  try {
    await refreshSurfaces();
  } finally {
    mockClock.uses24hourClock = true;
  }
  expect(updateDeadlineWidget).toHaveBeenCalledTimes(2);
  expect(updateUpNextWidget).toHaveBeenCalledTimes(2);
  // Reminders follow it as the app comes back; the rest don't show times.
  expect(saveUpcomingDeadlines).toHaveBeenCalledTimes(1);
});

it('records a widget that failed to update and tries it again', async () => {
  cacheAssignments();
  jest.mocked(updateDeadlineWidget).mockImplementationOnce(() => {
    throw new Error('no widget host');
  });
  await refreshSurfaces();
  expect(recordError).toHaveBeenCalledWith(
    new Error('no widget host'),
    'Updating Deadlines widget',
  );

  await refreshSurfaces();
  expect(updateDeadlineWidget).toHaveBeenCalledTimes(2);
});

it("doesn't record an output that couldn't reach its server, and tries it again", async () => {
  const { uploadCourses } = jest.requireMock('services/coursex') as {
    uploadCourses: jest.Mock;
  };
  const { buildCoursesQuery } = jest.requireActual('data/queries');
  queryClient.setQueryData(buildCoursesQuery(semester).queryKey, [
    { id: 'c1', name: '微积分', semesterId: semester },
  ]);
  setSetting('courseInformationSharing', true);
  uploadCourses.mockRejectedValueOnce(
    Object.assign(new Error('courseX could not be reached'), {
      reason: FailReason.NETWORK_ERROR,
    }),
  );
  await refreshSurfaces();
  expect(recordError).not.toHaveBeenCalled();

  await refreshSurfaces();
  expect(uploadCourses).toHaveBeenCalledTimes(2);
});

it('clears the other outputs when one fails to clear', async () => {
  jest.mocked(updateUpNextWidget).mockImplementationOnce(() => {
    throw new Error('no widget host');
  });
  await clearSurfaces();
  expect(recordError).toHaveBeenCalledWith(
    new Error('no widget host'),
    'Clearing Up Next widget',
  );
  expect(clearShortcuts).toHaveBeenCalled();
  expect(cancelClassReminders).toHaveBeenCalled();
});

it('records a failed output and tries it again on the next refresh', async () => {
  cacheAssignments();
  jest
    .mocked(syncDeadlineReminders)
    .mockRejectedValueOnce(new Error('no permission'));
  await refreshSurfaces();
  expect(recordError).toHaveBeenCalledWith(
    new Error('no permission'),
    'Updating Deadline reminders',
  );
  // The others still ran.
  expect(updateSpotlight).toHaveBeenCalledTimes(1);

  await refreshSurfaces();
  expect(syncDeadlineReminders).toHaveBeenCalledTimes(2);
  expect(updateSpotlight).toHaveBeenCalledTimes(1);
});

describe('watchSurfaces', () => {
  const addListener = jest.spyOn(AppState, 'addEventListener');
  let listeners: Parameters<typeof AppState.addEventListener>[];
  const onChange = (state: AppStateStatus) => listeners[0][1](state);

  beforeAll(async () => {
    jest.useFakeTimers();
    // Watching starts once per runtime, however often it's asked for.
    addListener.mockClear();
    watchSurfaces();
    watchSurfaces();
    listeners = [...addListener.mock.calls];
    // The refresh it starts with.
    await jest.advanceTimersByTimeAsync(0);
    jest.useRealTimers();
  });

  // A refresh still scheduled would wait for a clock the next test replaces.
  afterEach(() => jest.advanceTimersByTimeAsync(SETTINGS_SETTLE_MS));

  /** Lets the refresh scheduled for this tick run. */
  const settle = async () => {
    await jest.advanceTimersByTimeAsync(0);
    await refreshSurfaces();
  };

  it('refreshes after watched lists, settings and user data change', async () => {
    expect(listeners).toHaveLength(1);
    cacheAssignments();
    await settle();
    expect(updateDeadlineWidget).toHaveBeenCalledTimes(1);

    setArchived('assignment', [assignments[0].id], true);
    await settle();
    expect(updateDeadlineWidget).toHaveBeenCalledTimes(2);

    // Several changes in one tick refresh once.
    setArchived('assignment', [assignments[1].id], true);
    setArchived('assignment', [assignments[2].id], true);
    await settle();
    expect(updateDeadlineWidget).toHaveBeenCalledTimes(3);
    expect(updateDeadlineWidget).toHaveBeenLastCalledWith(assignments, {
      hiddenCourses: [],
      archived: assignments.map(a => a.id),
    });
  });

  it('waits for a run of settings changes to settle', async () => {
    cacheAssignments();
    await settle();
    expect(syncDeadlineReminders).toHaveBeenCalledTimes(1);
    // Two changes in a row.
    setSetting('notifications', {
      ...jest.requireActual('data/settings').getSettings().notifications,
      deadlineReminderOffset: 3,
    });
    jest.advanceTimersByTime(SETTINGS_SETTLE_MS - 1);
    // A list fetched meanwhile doesn't cut the wait short.
    setArchived('assignment', [assignments[0].id], true);
    jest.advanceTimersByTime(0);
    setSetting('notifications', {
      ...jest.requireActual('data/settings').getSettings().notifications,
      deadlineReminderOffset: 30,
    });
    await jest.advanceTimersByTimeAsync(SETTINGS_SETTLE_MS - 1);
    expect(syncDeadlineReminders).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    await refreshSurfaces();
    expect(syncDeadlineReminders).toHaveBeenCalledTimes(2);
    expect(syncDeadlineReminders).toHaveBeenLastCalledWith(
      assignments,
      expect.objectContaining({
        settings: expect.objectContaining({ deadlineReminderOffset: 30 }),
      }),
    );
  });

  it('follows a setting changed just before leaving the app right away', async () => {
    cacheAssignments();
    await settle();
    jest.mocked(syncDeadlineReminders).mockClear();
    setSetting('notifications', {
      ...jest.requireActual('data/settings').getSettings().notifications,
      deadlineReminderOffset: 45,
    });
    const wait = () => jest.advanceTimersByTimeAsync(50);
    await wait();
    expect(syncDeadlineReminders).not.toHaveBeenCalled();

    onChange('inactive');
    await wait();
    expect(syncDeadlineReminders).toHaveBeenCalledTimes(1);

    // So is one changed on the way out: a number still being typed.
    const { currentState } = AppState;
    AppState.currentState = 'inactive';
    setSetting('notifications', {
      ...jest.requireActual('data/settings').getSettings().notifications,
      deadlineReminderOffset: 60,
    });
    await wait();
    AppState.currentState = currentState;
    expect(syncDeadlineReminders).toHaveBeenCalledTimes(2);
  });

  it('syncs the reminders again when the app comes back', async () => {
    cacheAssignments();
    await refreshSurfaces();
    expect(syncDeadlineReminders).toHaveBeenCalledTimes(1);

    onChange('background');
    await settle();
    expect(syncDeadlineReminders).toHaveBeenCalledTimes(1);

    onChange('active');
    await settle();
    expect(syncDeadlineReminders).toHaveBeenCalledTimes(2);
  });

  it('checks for lost entries again when the app comes back', async () => {
    await refreshSurfaces();
    await refreshSurfaces();
    expect(hasMissingSyncedClasses).not.toHaveBeenCalled();

    onChange('active');
    await settle();
    expect(hasMissingSyncedClasses).toHaveBeenCalledTimes(1);
  });

  it("doesn't refresh for user data the surfaces don't read", async () => {
    await settle();
    // Each refresh reads this and next week's classes.
    jest.mocked(getCachedWeekSessions).mockClear();
    queueAction({ kind: 'noticeRead', id: 'n1', url: 'https://example.com' });
    await settle();
    expect(getCachedWeekSessions).toHaveBeenCalledTimes(2);

    setCurrentSemester('another');
    await settle();
    expect(getCachedWeekSessions).toHaveBeenCalledTimes(6);

    setCourseHidden('course', true);
    await settle();
    expect(getCachedWeekSessions).toHaveBeenCalledTimes(10);
  });
});

it('writes the synced classes when their weeks or settings change', async () => {
  await refreshSurfaces();
  expect(updateSyncedClasses).toHaveBeenCalledTimes(1);

  await refreshSurfaces();
  expect(updateSyncedClasses).toHaveBeenCalledTimes(1);

  setSetting('courseEventOmitLocation', true);
  await refreshSurfaces();
  expect(updateSyncedClasses).toHaveBeenCalledTimes(2);

  jest.mocked(getSyncedClassWeeks).mockReturnValueOnce([[]]);
  await refreshSurfaces();
  expect(updateSyncedClasses).toHaveBeenCalledTimes(3);
});

it('clears only after a refresh under way has finished', async () => {
  const order: string[] = [];
  let finishSync!: () => void;
  jest.mocked(syncDeadlineReminders).mockImplementationOnce(
    () =>
      new Promise<void>(resolve => {
        finishSync = () => {
          order.push('scheduled');
          resolve();
        };
      }),
  );
  jest.mocked(cancelDeadlineReminders).mockImplementationOnce(async () => {
    order.push('cancelled');
  });
  cacheAssignments();

  const refreshed = refreshSurfaces();
  const cleared = clearSurfaces();
  // Let the refresh reach the reminders before it's let go.
  await jest.advanceTimersByTimeAsync(0);
  finishSync();
  await Promise.all([refreshed, cleared]);

  expect(order).toEqual(['scheduled', 'cancelled']);
});

it('shares the courses with courseX while sharing is on, once per change', async () => {
  const { uploadCourses } = jest.requireMock('services/coursex') as {
    uploadCourses: jest.Mock;
  };
  const { buildCoursesQuery } = jest.requireActual('data/queries');
  const courses = [{ id: 'c1', name: '微积分', semesterId: semester }];
  queryClient.setQueryData(buildCoursesQuery(semester).queryKey, courses);

  await refreshSurfaces();
  expect(uploadCourses).not.toHaveBeenCalled();

  setSetting('courseInformationSharing', true);
  await refreshSurfaces();
  await refreshSurfaces();
  expect(uploadCourses).toHaveBeenCalledTimes(1);
  expect(uploadCourses).toHaveBeenCalledWith(courses);

  queryClient.setQueryData(buildCoursesQuery(semester).queryKey, [
    ...courses,
    { id: 'c2', name: '物理', semesterId: semester },
  ]);
  await refreshSurfaces();
  expect(uploadCourses).toHaveBeenCalledTimes(2);
});
