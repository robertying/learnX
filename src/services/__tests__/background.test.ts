import { FailReason } from '@robertying/thu-learn-lib';
import { assignmentsQuery, filesQuery, noticesQuery } from 'data/content';
import { t } from 'helpers/i18n';
import {
  mockAssignments,
  mockCourses,
  mockCurrentSemester,
  mockFiles,
  mockNotices,
} from 'data/mock';
import { mockInEnglish } from 'data/mockEnglish';
import {
  defaultMockNetworkConfig,
  mockSource,
  setMockNetworkConfig,
} from 'data/mockSource';
import { buildCoursesQuery } from 'data/queries';
import { clearQueryCache, queryClient, queryPersister } from 'data/queryClient';
import { ensureSession } from 'data/source';
import * as serverActions from 'data/serverActions';
import * as surfaces from 'services/surfaces';
import {
  getUserData,
  resetUserData,
  setCurrentSemester,
  useUserDataStore,
} from 'data/userData';
import {
  notifyContent,
  runInMenuBar,
  setUpBackgroundFetch,
  syncContent,
  watchAssignmentChanges,
} from 'services/background';
import { buildCalendarWeekQuery } from 'data/schedule';
import { PartialRefreshError } from 'helpers/errors';
import { startOfWeek } from 'helpers/schedule';
import { formatBeijingDate } from 'helpers/serverTime';
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { defaultSettings, setSetting } from 'data/settings';
import { getNotifiedKeys, resetNotified } from 'data/notified';
import { ContentDiff } from 'data/contentDiff';
import { resetSyncLog, useSyncLogStore } from 'data/syncLog';
import { logEvent, recordError } from 'services/crashReporting';
import { checkForUpdate } from 'services/updateNotifications';
import { resetOtaChecks } from 'services/ota';
import * as Updates from 'expo-updates';
import { MenuBar } from 'modules/menubar';

jest.mock('expo-background-task', () => ({
  BackgroundTaskResult: { Success: 1, Failed: 2 },
  registerTaskAsync: jest.fn(),
}));
jest.mock('expo-task-manager', () => ({ defineTask: jest.fn() }));
jest.mock('modules/menubar', () => ({
  MenuBar: { showItem: jest.fn(), addListener: jest.fn() },
}));
jest.mock('services/updateNotifications', () => ({
  checkForUpdate: jest.fn(() => Promise.resolve()),
}));
jest.mock('services/crashReporting', () => ({
  logEvent: jest.fn(),
  recordError: jest.fn(),
  setCustomKey: jest.fn(),
}));

// The emulated server, as when a mock account is logged in.
jest.mock('data/source', () => ({
  dataSource: require('data/mockSource').mockSource,
  ensureSession: jest.fn(() => Promise.resolve()),
}));

const mockCredentials = {
  username: 'user',
  password: 'password',
  fingerPrint: 'fp',
  fingerGenPrint: 'fp2',
  fingerGenPrint3: 'fp3',
};
let mockSavedCredentials: typeof mockCredentials | null = mockCredentials;
jest.mock('data/credentials', () => ({
  ...jest.requireActual('data/credentials'),
  loadCredentials: () => Promise.resolve(mockSavedCredentials),
}));

// Defined on import; read before the calls are cleared for the first test.
const backgroundTask = jest.mocked(TaskManager.defineTask).mock.calls[0][1];

const semesterId = mockCurrentSemester;
const courseIds = new Set(
  mockCourses.filter(c => c.semesterId === semesterId).map(c => c.id),
);
const inSemester = <T extends { courseId: string }>(items: T[]) =>
  items.filter(i => courseIds.has(i.courseId));

/** Syncs, and returns the diff of a sync that fetched something. */
const sync = async () => {
  const result = await syncContent();
  if (result.status !== 'synced') {
    throw new Error(`Sync ${result.status}`);
  }
  return result.diff;
};

const seed = async () => {
  await queryClient.fetchQuery(buildCoursesQuery(semesterId));
  await queryClient.fetchQuery(noticesQuery(semesterId));
  await queryClient.fetchQuery(assignmentsQuery(semesterId));
  await queryClient.fetchQuery(filesQuery(semesterId));
};

beforeEach(() => {
  // A test that opens the app would otherwise leave it open for the next,
  // whose sync would then give way to it.
  Object.defineProperty(AppState, 'currentState', {
    value: 'background',
    configurable: true,
  });
  setMockNetworkConfig({ ...defaultMockNetworkConfig, latency: 'none' });
  clearQueryCache();
  resetUserData();
  setCurrentSemester(semesterId);
  mockSavedCredentials = mockCredentials;
  jest
    .mocked(Notifications.getPermissionsAsync)
    .mockResolvedValue({ granted: false, canAskAgain: true } as never);
  resetSyncLog();
});

it('logs in with the saved credentials and refetches every list', async () => {
  await seed();
  const notice = inSemester(mockNotices)[0];
  const assignment = inSemester(mockAssignments).find(a => !a.graded)!;
  const file = inSemester(mockFiles)[0];
  // What the app last saw: one item of each missing, one assignment ungraded
  // but now graded.
  queryClient.setQueryData(noticesQuery(semesterId).queryKey, old =>
    old!.filter(n => n.id !== notice.id),
  );
  queryClient.setQueryData(filesQuery(semesterId).queryKey, old =>
    old!.filter(f => f.id !== file.id),
  );
  const graded = inSemester(mockAssignments).find(a => a.graded)!;
  queryClient.setQueryData(assignmentsQuery(semesterId).queryKey, old =>
    old!
      .filter(a => a.id !== assignment.id)
      .map(a => (a.id === graded.id ? { ...a, graded: false } : a)),
  );

  const diff = await sync();

  expect(ensureSession).toHaveBeenCalled();
  expect(diff.notices.added.map(n => n.id)).toEqual([notice.id]);
  expect(diff.files.added.map(f => f.id)).toEqual([file.id]);
  expect(diff.assignments.added.map(a => a.id)).toEqual([assignment.id]);
  expect(diff.assignments.graded.map(c => c.after.id)).toEqual([graded.id]);
  expect(diff.assignments.deadlineChanged).toEqual([]);
  // The cache now holds the fresh lists.
  expect(
    queryClient.getQueryData(noticesQuery(semesterId).queryKey)!.map(n => n.id),
  ).toContain(notice.id);
});

it('reports nothing new on the first sync', async () => {
  await queryClient.fetchQuery(buildCoursesQuery(semesterId));
  const result = await syncContent();
  expect(result).toEqual({
    status: 'synced',
    diff: {
      notices: { added: [] },
      assignments: {
        added: [],
        graded: [],
        commented: [],
        deadlineChanged: [],
        groupSubmitted: [],
      },
      files: { added: [] },
    },
  });
  expect(
    queryClient.getQueryData(filesQuery(semesterId).queryKey),
  ).toHaveLength(inSemester(mockFiles).length);
});

it('keeps the lists that fetched when another fails', async () => {
  await seed();
  queryClient.setQueryData(noticesQuery(semesterId).queryKey, []);
  jest
    .spyOn(mockSource, 'getHomeworkList')
    .mockRejectedValue(new Error('server error'));
  const diff = await sync();
  expect(diff.notices.added).toHaveLength(inSemester(mockNotices).length);
  expect(diff.assignments.added).toEqual([]);
});

it('keeps a failed course as cached, and tells about the others', async () => {
  await seed();
  const key = assignmentsQuery(semesterId).queryKey;
  const graded = queryClient.getQueryData(key)!.filter(a => a.graded);
  // The emulated server fails its first course.
  const failing = mockCourses.find(c => c.semesterId === semesterId)!.id;
  const other = graded.find(a => a.courseId !== failing)!;
  // Both were ungraded when the app last looked.
  queryClient.setQueryData(
    key,
    old =>
      old!.map(a =>
        a.courseId === failing || a.id === other.id
          ? { ...a, graded: false }
          : a,
      ),
    { updatedAt: 1_000 },
  );
  const cached = queryClient
    .getQueryData(key)!
    .filter(a => a.courseId === failing);
  expect(cached.length).toBeGreaterThan(0);
  setMockNetworkConfig({ failure: 'oneCourse' });

  const diff = await sync();

  expect(diff.assignments.graded.map(c => c.after.id)).toEqual([other.id]);
  expect(diff.assignments.added).toEqual([]);
  expect(
    queryClient.getQueryData(key)!.filter(a => a.courseId === failing),
  ).toEqual(cached);
  expect(queryClient.getQueryState(key)!.dataUpdatedAt).toBe(1_000);
  const [run] = useSyncLogStore.getState().runs;
  expect(run.stopped).toBeUndefined();
  expect(run.courses!.assignments).toEqual({
    fetched: courseIds.size - 1,
    total: courseIds.size,
  });
});

it('puts a list right after a refresh in the app that missed a course', async () => {
  await seed();
  const query = noticesQuery(semesterId);
  setMockNetworkConfig({ failure: 'oneCourse' });
  await expect(
    queryClient.fetchQuery({ ...query, staleTime: 0 }),
  ).rejects.toThrow(PartialRefreshError);
  setMockNetworkConfig({ failure: 'none' });
  const startedAt = Date.now();

  const diff = await sync();

  // The course it missed was cached, so its items aren't new.
  expect(diff.notices.added).toEqual([]);
  const state = queryClient.getQueryState(query.queryKey)!;
  expect(state.status).toBe('success');
  expect(state.dataUpdatedAt).toBeGreaterThanOrEqual(startedAt);
});

it('updates the widgets and reminders once for the three lists', async () => {
  await seed();
  // `watchSurfaces` refreshes once for the changes of one turn.
  const turns: string[][] = [];
  let turn: string[] | undefined;
  const unsubscribe = queryClient.getQueryCache().subscribe(event => {
    const list = String(event.query.queryKey[0]);
    if (
      event.type !== 'updated' ||
      event.action.type !== 'success' ||
      !['assignments', 'notices', 'files'].includes(list)
    ) {
      return;
    }
    if (!turn) {
      turns.push((turn = []));
      setTimeout(() => {
        turn = undefined;
      }, 0);
    }
    turn.push(list);
  });

  await syncContent();
  unsubscribe();

  expect(turns).toEqual([['assignments', 'notices', 'files']]);
});

it('skips hidden courses and keeps their cached items', async () => {
  await seed();
  const hiddenNotice = inSemester(mockNotices)[0];
  const hidden = hiddenNotice.courseId;
  useUserDataStore.setState({ hiddenCourses: [hidden] });
  queryClient.setQueryData(noticesQuery(semesterId).queryKey, old =>
    old!.filter(n => n.id !== hiddenNotice.id),
  );
  const fetched = jest.spyOn(mockSource, 'getNotificationList');

  const startedAt = Date.now();

  const diff = await sync();

  // The hidden course doesn't leave the list out of date.
  expect(
    queryClient.getQueryState(noticesQuery(semesterId).queryKey)!.dataUpdatedAt,
  ).toBeGreaterThanOrEqual(startedAt);
  expect(fetched).not.toHaveBeenCalledWith(hidden);
  expect(fetched).toHaveBeenCalledTimes(courseIds.size - 1);
  expect(diff.notices.added).toEqual([]);
  // The hidden course's cached items stay, and nothing was added for it.
  const notices = queryClient.getQueryData(noticesQuery(semesterId).queryKey)!;
  expect(notices.filter(n => n.courseId === hidden)).toHaveLength(
    inSemester(mockNotices).filter(n => n.courseId === hidden).length - 1,
  );
});

it('keeps what came back when time runs out, deadlines first', async () => {
  await seed();
  const [slow] = courseIds;
  const getHomeworkList = mockSource.getHomeworkList;
  jest
    .spyOn(mockSource, 'getHomeworkList')
    .mockImplementation(((id: string) =>
      id === slow
        ? new Promise(() => {})
        : getHomeworkList(id)) as typeof getHomeworkList);
  const notices = jest.spyOn(mockSource, 'getNotificationList');
  const files = jest.spyOn(mockSource, 'getFileList');
  const key = assignmentsQuery(semesterId).queryKey;
  const fetchedAt = queryClient.getQueryState(key)!.dataUpdatedAt;
  queryClient.setQueryData(key, old => old!.slice(0, -1), {
    updatedAt: fetchedAt,
  });

  // On a fake clock the budget runs out only when the stuck course is all
  // that's left, however slow the machine.
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  const syncing = syncContent();
  await jest.runAllTimersAsync();
  const result = await syncing;

  expect(result.status).toBe('synced');
  // Everything after the stuck course still ran, assignments first.
  expect(notices).toHaveBeenCalledTimes(courseIds.size);
  expect(files).toHaveBeenCalledTimes(courseIds.size);
  // The list holds the other courses' fresh items but stays stale.
  expect(queryClient.getQueryState(key)!.dataUpdatedAt).toBe(fetchedAt);
  const [run] = useSyncLogStore.getState().runs;
  expect(run).toMatchObject({
    status: 'synced',
    stopped: 'time',
    courses: {
      assignments: { fetched: courseIds.size - 1, total: courseIds.size },
      notices: { fetched: courseIds.size, total: courseIds.size },
    },
  });
  // Counted, not reported as an error.
  expect(recordError).not.toHaveBeenCalled();
  expect(logEvent).toHaveBeenCalledWith(
    'background_sync',
    expect.objectContaining({
      trigger: 'system',
      status: 'synced',
      stopped: 'time',
    }),
  );
});

it('records each run', async () => {
  await seed();
  await syncContent();
  await syncContent({ trigger: 'manual' });
  const runs = useSyncLogStore.getState().runs;
  expect(runs).toHaveLength(2);
  expect(runs[0]).toMatchObject({ status: 'synced', stalledMs: 0 });
  expect(runs[0].stopped).toBeUndefined();
  expect(runs[0].loginMs).toBeGreaterThanOrEqual(0);
  expect(runs[0].manual).toBeUndefined();
  expect(runs[1].manual).toBe(true);
  expect(runs[0].duration).toBeGreaterThanOrEqual(0);
  expect(recordError).not.toHaveBeenCalled();
  // Only runs that weren't started by hand are counted.
  expect(logEvent).toHaveBeenCalledTimes(1);
  expect(logEvent).toHaveBeenCalledWith(
    'background_sync',
    expect.objectContaining({
      trigger: 'system',
      status: 'synced',
      stopped: 'none',
      fetched_percent: 100,
    }),
  );
});

it('fails when every list fails', async () => {
  await seed();
  setMockNetworkConfig({ failure: 'serverError' });
  expect(await syncContent()).toEqual({ status: 'failed' });
});

it('skips without saved credentials, a semester, or cached courses', async () => {
  await queryClient.fetchQuery(buildCoursesQuery(semesterId));
  mockSavedCredentials = null;
  expect(await syncContent()).toEqual({
    status: 'skipped',
    reason: 'loggedOut',
  });

  mockSavedCredentials = mockCredentials;
  resetUserData();
  expect(await syncContent()).toEqual({
    status: 'skipped',
    reason: 'noCourses',
  });

  setCurrentSemester(semesterId);
  clearQueryCache();
  expect(await syncContent()).toEqual({
    status: 'skipped',
    reason: 'noCourses',
  });
  expect(ensureSession).not.toHaveBeenCalled();
});

it('skips when the login fails, and records why', async () => {
  await seed();
  jest
    .mocked(ensureSession)
    .mockRejectedValueOnce({ reason: FailReason.NETWORK_ERROR });
  expect(await syncContent()).toEqual({ status: 'skipped', reason: 'offline' });
  expect(logEvent).toHaveBeenCalledWith(
    'background_sync',
    expect.objectContaining({ status: 'skipped', reason: 'offline' }),
  );
});

it('skips when the login takes longer than the budget', async () => {
  await seed();
  jest.mocked(ensureSession).mockReturnValueOnce(new Promise(() => {}));
  expect(await syncContent({ budget: 50 })).toEqual({ status: 'skipped' });
  const [run] = useSyncLogStore.getState().runs;
  expect(run).toMatchObject({ status: 'skipped', stopped: 'time' });
  expect(run.loginMs).toBeGreaterThanOrEqual(0);
  expect(recordError).not.toHaveBeenCalled();
});

it('stays on the shown semester when its check takes the budget', async () => {
  await seed();
  jest
    .spyOn(mockSource, 'getCurrentSemester')
    .mockImplementation(() => new Promise(() => {}));
  // On a fake clock only the check that never answers uses up the budget;
  // in real time a busy machine can spend it logging in first.
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  const syncing = syncContent();
  await jest.runAllTimersAsync();
  expect(await syncing).toEqual({ status: 'failed' });
  expect(getUserData().currentSemester).toBe(semesterId);
  expect(useSyncLogStore.getState().runs[0].stopped).toBe('time');
});

describe('giving way to the app', () => {
  const setAppState = (state: string) =>
    Object.defineProperty(AppState, 'currentState', {
      value: state,
      configurable: true,
    });
  /** Calls what the sync listens to with the app's new state. */
  const appStateListeners = () => {
    const listeners: ((state: string) => void)[] = [];
    const remove = jest.fn();
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((
      _type: string,
      listener: (state: string) => void,
    ) => {
      listeners.push(listener);
      return { remove };
    }) as never);
    return {
      change: (state: string) => listeners.forEach(l => l(state)),
      remove,
    };
  };

  it("doesn't start while the app is open", async () => {
    await seed();
    setAppState('active');
    const lists = jest.spyOn(mockSource, 'getNotificationList');
    expect(await syncContent()).toEqual({ status: 'skipped' });
    expect(ensureSession).not.toHaveBeenCalled();
    expect(lists).not.toHaveBeenCalled();
    expect(useSyncLogStore.getState().runs[0]).toMatchObject({
      status: 'skipped',
      stopped: 'app',
    });
    expect(logEvent).toHaveBeenCalledWith(
      'background_sync',
      expect.objectContaining({ status: 'skipped', stopped: 'app' }),
    );
  });

  it("runs on learnX's own timer while the app is open", async () => {
    await seed();
    setAppState('active');
    expect((await syncContent({ trigger: 'timer' })).status).toBe('synced');
    expect(AppState.addEventListener).not.toHaveBeenCalled();
  });

  it('stops fetching once the app opens, keeping what came back', async () => {
    await seed();
    setAppState('background');
    const app = appStateListeners();
    // Assignments come back; notices and files only once the test ends, so
    // they don't hold the fetch limiter's slots for the tests after it.
    const answers: (() => void)[] = [];
    const later = () =>
      new Promise<never>(resolve => answers.push(() => resolve([] as never)));
    jest.spyOn(mockSource, 'getNotificationList').mockImplementation(later);
    jest.spyOn(mockSource, 'getFileList').mockImplementation(later);
    const calendar = jest.spyOn(mockSource, 'getCalendar');
    // On a fake clock, moving it on lets everything that can answer do so;
    // in real time a busy machine may not have got to it yet.
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });

    const syncing = syncContent({ budget: 60_000 });
    await jest.advanceTimersByTimeAsync(50);
    app.change('active');
    const result = await syncing;

    expect(result.status).toBe('synced');
    const [run] = useSyncLogStore.getState().runs;
    expect(run.stopped).toBe('app');
    expect(run.courses).toMatchObject({
      assignments: { fetched: courseIds.size },
      notices: { fetched: 0 },
    });
    // The app fetches the timetable itself.
    expect(calendar).not.toHaveBeenCalled();
    expect(app.remove).toHaveBeenCalled();
    answers.forEach(answer => answer());
  });

  it('stops listening and ticking when a step throws', async () => {
    await seed();
    setAppState('background');
    const app = appStateListeners();
    const ticking = jest.spyOn(globalThis, 'setInterval');
    const stopped = jest.spyOn(globalThis, 'clearInterval');
    jest
      .spyOn(queryPersister, 'persistQueryByKey')
      .mockRejectedValueOnce(new Error('disk full'));

    await expect(syncContent()).rejects.toThrow('disk full');

    expect(app.remove).toHaveBeenCalled();
    const stallWatch = ticking.mock.results[0].value as unknown;
    expect(stopped).toHaveBeenCalledWith(stallWatch);
  });

  it('keeps going when the app only moves to the background', async () => {
    await seed();
    setAppState('background');
    const app = appStateListeners();
    const syncing = syncContent();
    app.change('inactive');
    app.change('background');
    await syncing;
    expect(useSyncLogStore.getState().runs[0].stopped).toBeUndefined();
  });
});

it('records how long the app was frozen during a run', async () => {
  await seed();
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
  let answer = () => {};
  jest.spyOn(mockSource, 'getCurrentSemester').mockImplementation(
    () =>
      new Promise(resolve => {
        answer = () => resolve(mockCurrentSemester as never);
      }),
  );
  const syncing = syncContent({ budget: 600_000 });
  await jest.advanceTimersByTimeAsync(1_000);
  // Frozen for two minutes: the clock moves on, no timer runs.
  jest.setSystemTime(Date.now() + 120_000);
  answer();
  await jest.runAllTimersAsync();
  await syncing;
  const [run] = useSyncLogStore.getState().runs;
  expect(run.stalledMs).toBeGreaterThanOrEqual(119_000);
  expect(logEvent).toHaveBeenCalledWith(
    'background_sync',
    expect.objectContaining({ stalled_ms: run.stalledMs }),
  );
});

it("moves to the school's new semester when a term starts", async () => {
  const previous = '2025-2026-2';
  useUserDataStore.setState({
    currentSemester: previous,
    latestSemester: previous,
  });
  queryClient.setQueryData(buildCoursesQuery(previous).queryKey, [
    { ...mockCourses[0], semesterId: previous },
  ]);

  const diff = await sync();

  expect(getUserData().currentSemester).toBe(semesterId);
  // Tests run in English, so courses come with their English names.
  expect(
    queryClient.getQueryData(buildCoursesQuery(semesterId).queryKey),
  ).toEqual(
    mockInEnglish()
      .mockCourses.filter(c => c.semesterId === semesterId)
      .map(c => ({ ...c, name: c.englishName })),
  );
  // The new semester's first fetch reports nothing new.
  expect(diff.notices.added).toEqual([]);
  expect(
    queryClient.getQueryData(noticesQuery(semesterId).queryKey),
  ).toHaveLength(inSemester(mockNotices).length);
});

it('stays on a semester the user picked', async () => {
  const picked = '2025-2026-1';
  useUserDataStore.setState({
    currentSemester: picked,
    latestSemester: semesterId,
  });
  queryClient.setQueryData(buildCoursesQuery(picked).queryKey, [
    { ...mockCourses[0], semesterId: picked },
  ]);
  await syncContent();
  expect(getUserData().currentSemester).toBe(picked);
});

describe('notifyContent', () => {
  const unread = {
    ...inSemester(mockNotices)[0],
    hasRead: false,
    publishTime: new Date().toISOString(),
  };
  const diff = (): ContentDiff => ({
    notices: { added: [unread] },
    assignments: {
      added: [],
      graded: [],
      commented: [],
      deadlineChanged: [],
      groupSubmitted: [],
    },
    files: { added: [] },
  });
  const setAppState = (state: string) =>
    Object.defineProperty(AppState, 'currentState', {
      value: state,
      configurable: true,
    });

  beforeEach(() => {
    resetNotified();
    setSetting('notifications', {
      ...defaultSettings.notifications,
      notices: true,
    });
    jest.mocked(Notifications.scheduleNotificationAsync).mockClear();
    jest
      .mocked(Notifications.getPermissionsAsync)
      .mockResolvedValue({ granted: true, canAskAgain: true } as never);
    setAppState('background');
  });

  it('posts what the user turned on, once', async () => {
    await notifyContent(diff());
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    expect(
      jest.mocked(Notifications.scheduleNotificationAsync).mock.calls[0][0]
        .content,
    ).toMatchObject({
      title: t('notifyNewNotice'),
      subtitle: unread.courseName,
      body: expect.stringMatching(
        new RegExp(`^${RegExp.escape(unread.title)}\n`),
      ),
      threadIdentifier: unread.courseId,
      data: { type: 'notice', id: unread.id },
    });

    await notifyContent(diff());
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });

  it("doesn't post while the app is open, and remembers what it saw", async () => {
    setAppState('active');
    await notifyContent(diff());
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    expect(getNotifiedKeys()).toContain(`notice:${unread.id}`);
  });

  it('posts only changes to assignments while the app is open', async () => {
    setSetting('notifications', {
      ...defaultSettings.notifications,
      notices: true,
      grades: true,
    });
    const before = { ...inSemester(mockAssignments)[0], graded: false };
    const after = { ...before, graded: true, grade: 95 };
    setAppState('active');
    const posted = await notifyContent({
      ...diff(),
      assignments: { ...diff().assignments, graded: [{ before, after }] },
    });
    expect(posted.map(n => n.kind)).toEqual(['grades']);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    expect(getNotifiedKeys()).toContain(`notice:${unread.id}`);
  });

  it("doesn't post without the permission", async () => {
    jest
      .mocked(Notifications.getPermissionsAsync)
      .mockResolvedValue({ granted: false, canAskAgain: false } as never);
    await notifyContent(diff());
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('records a notification that fails to post', async () => {
    const error = new Error('post failed');
    jest
      .mocked(Notifications.scheduleNotificationAsync)
      .mockRejectedValueOnce(error);
    await notifyContent(diff());
    expect(recordError).toHaveBeenCalledWith(
      error,
      'Posting a content notification',
    );
  });

  it('posts nothing with notifications off', async () => {
    setSetting('notifications', defaultSettings.notifications);
    await notifyContent(diff());
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    expect(getNotifiedKeys().size).toBe(0);
  });
});

describe('the timetable', () => {
  const graduate = defaultSettings.graduate;
  const weekKey = (offset: number) =>
    buildCalendarWeekQuery(
      startOfWeek(formatBeijingDate(Date.now()))
        .add(offset, 'day')
        .format('YYYY-MM-DD'),
      graduate,
    ).queryKey;

  it("fetches this week's and next week's after the lists", async () => {
    await seed();
    await sync();
    expect(queryClient.getQueryState(weekKey(0))?.status).toBe('success');
    expect(queryClient.getQueryState(weekKey(7))?.status).toBe('success');
  });

  it('keeps weeks fetched within the stale time', async () => {
    await seed();
    queryClient.setQueryData(weekKey(0), []);
    queryClient.setQueryData(weekKey(7), []);
    const getCalendar = jest.spyOn(mockSource, 'getCalendar');
    await sync();
    expect(getCalendar).not.toHaveBeenCalled();
    getCalendar.mockRestore();
  });

  it('is left for the next run when time is short', async () => {
    await seed();
    await syncContent({ budget: 1_000 });
    expect(queryClient.getQueryState(weekKey(0))).toBeUndefined();
  });

  it('keeps the saved week when the fetch fails', async () => {
    await seed();
    const getCalendar = jest
      .spyOn(mockSource, 'getCalendar')
      .mockRejectedValue(new Error('down'));
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    const run = syncContent();
    await jest.runAllTimersAsync();
    expect((await run).status).toBe('synced');
    jest.useRealTimers();
    expect(queryClient.getQueryData(weekKey(0))).toBeUndefined();
    getCalendar.mockRestore();
  });
});

describe('watchAssignmentChanges', () => {
  const key = assignmentsQuery(semesterId).queryKey;
  const setAppState = (state: string) =>
    Object.defineProperty(AppState, 'currentState', {
      value: state,
      configurable: true,
    });
  const assignment = () => inSemester(mockAssignments).find(a => a.graded)!;
  /** Sets the list with `assignment()` graded or not. */
  const setGraded = (graded: boolean) =>
    queryClient.setQueryData(key, old =>
      old!.map(a =>
        a.id === assignment().id
          ? { ...a, graded, gradeTime: new Date().toISOString() }
          : a,
      ),
    );
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));

  beforeAll(() => {
    watchAssignmentChanges();
    // Safe to call again.
    watchAssignmentChanges();
  });

  beforeEach(async () => {
    resetNotified();
    setSetting('notifications', {
      ...defaultSettings.notifications,
      grades: true,
    });
    jest
      .mocked(Notifications.getPermissionsAsync)
      .mockResolvedValue({ granted: true, canAskAgain: true } as never);
    setAppState('active');
    await seed();
    setGraded(false);
    jest.mocked(Notifications.scheduleNotificationAsync).mockClear();
  });

  it('posts a grade the app fetches while open', async () => {
    setGraded(true);
    await flush();
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    expect(
      jest.mocked(Notifications.scheduleNotificationAsync).mock.calls[0][0]
        .content.data,
    ).toMatchObject({ type: 'assignment', id: assignment().id });
  });

  it("leaves it to the background task while the app isn't open", async () => {
    setAppState('background');
    setGraded(true);
    await flush();
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
    // And the next change is compared with this list.
    setAppState('active');
    setGraded(true);
    await flush();
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('only remembers the first list of a semester', async () => {
    clearQueryCache();
    await flush();
    await seed();
    await flush();
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  it('posts a grade once, also when the background task finds it', async () => {
    setGraded(true);
    await flush();
    setGraded(false);
    setGraded(true);
    await flush();
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });

  it('records a failure to post', async () => {
    const error = new Error('no permission API');
    jest.mocked(Notifications.getPermissionsAsync).mockRejectedValueOnce(error);
    setGraded(true);
    await flush();
    expect(recordError).toHaveBeenCalledWith(
      error,
      'Posting assignment changes',
    );
  });
});

it('sends what is waiting before it fetches, in the session it has', async () => {
  await seed();
  const order: string[] = [];
  const flush = jest
    .spyOn(serverActions, 'flushServerActionsWithin')
    .mockImplementation(async () => {
      await new Promise(resolve => setTimeout(resolve, 0));
      order.push('sent');
    });
  const getNotices = mockSource.getNotificationList;
  const fetchNotices = jest
    .spyOn(mockSource, 'getNotificationList')
    .mockImplementationOnce((...args) => {
      order.push('fetched');
      return getNotices(...args);
    });
  await sync();
  expect(order).toEqual(['sent', 'fetched']);
  const [ms, options] = flush.mock.calls[0];
  expect(ms).toBeGreaterThan(0);
  expect(ms).toBeLessThanOrEqual(5_000);
  expect(options).toEqual({ requireLogin: false });
  flush.mockRestore();
  fetchNotices.mockRestore();
});

it('is over only once the widgets and reminders follow the new lists', async () => {
  await seed();
  let refreshed = false;
  const refresh = jest
    .spyOn(surfaces, 'refreshSurfaces')
    .mockImplementation(async () => {
      await new Promise(resolve => setTimeout(resolve, 0));
      refreshed = true;
    });
  await sync();
  expect(refreshed).toBe(true);
  refresh.mockRestore();
});

it('skips when every course is hidden', async () => {
  await seed();
  useUserDataStore.setState({ hiddenCourses: [...courseIds] });
  expect(await syncContent()).toEqual({
    status: 'skipped',
    reason: 'noCourses',
  });
});

describe('the background task', () => {
  const setAppState = (state: string) =>
    Object.defineProperty(AppState, 'currentState', {
      value: state,
      configurable: true,
    });
  /** Leaves an unread notice out of the cache, so the next sync finds it new. */
  const forgetANotice = () =>
    queryClient.setQueryData(noticesQuery(semesterId).queryKey, notices => {
      const unread = notices!.find(n => !n.hasRead)!;
      return notices!.filter(n => n !== unread);
    });

  beforeEach(async () => {
    resetNotified();
    setSetting('notifications', {
      ...defaultSettings.notifications,
      notices: true,
    });
    setAppState('background');
    jest
      .mocked(Notifications.getPermissionsAsync)
      .mockResolvedValue({ granted: true, canAskAgain: true } as never);
    await seed();
  });

  it('syncs and posts what is new', async () => {
    forgetANotice();
    jest.mocked(Notifications.scheduleNotificationAsync).mockClear();
    expect(await backgroundTask({} as never)).toBe(
      BackgroundTask.BackgroundTaskResult.Success,
    );
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
  });

  it('syncs in the Electron app with its window open too', async () => {
    setAppState('active');
    const list = jest.spyOn(mockSource, 'getNotificationList');
    await backgroundTask({} as never);
    expect(list).not.toHaveBeenCalled();
    jest.replaceProperty(Platform, 'OS', 'web');
    await backgroundTask({} as never);
    expect(list).toHaveBeenCalled();
  });

  it('checks for a new version too, even when the sync fails', async () => {
    setMockNetworkConfig({ failure: 'serverError' });
    await backgroundTask({} as never);
    expect(checkForUpdate).toHaveBeenCalled();
  });

  it('runs until the check for a new version is done', async () => {
    let finish!: () => void;
    jest
      .mocked(checkForUpdate)
      .mockReturnValueOnce(new Promise<void>(resolve => (finish = resolve)));
    let over = false;
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    const run = backgroundTask({} as never).then(() => {
      over = true;
    });
    await jest.advanceTimersByTimeAsync(50);
    expect(over).toBe(false);
    finish();
    await run;
  });

  it('downloads an over-the-air update too, even when the sync fails', async () => {
    jest.replaceProperty(Updates, 'isEnabled', true);
    resetOtaChecks(0);
    setMockNetworkConfig({ failure: 'serverError' });
    await backgroundTask({} as never);
    expect(Updates.checkForUpdateAsync).toHaveBeenCalled();
  });

  it('reports a failed sync to the system', async () => {
    setMockNetworkConfig({ failure: 'serverError' });
    expect(await backgroundTask({} as never)).toBe(
      BackgroundTask.BackgroundTaskResult.Failed,
    );
  });

  it('still succeeds when posting fails, and records why', async () => {
    forgetANotice();
    const error = new Error('no permission API');
    jest.mocked(Notifications.getPermissionsAsync).mockRejectedValue(error);
    expect(await backgroundTask({} as never)).toBe(
      BackgroundTask.BackgroundTaskResult.Success,
    );
    expect(recordError).toHaveBeenCalledWith(
      error,
      'Posting new content notifications',
    );
  });

  it('has no menu bar item or timer of its own off the Mac', () => {
    jest.useFakeTimers();
    runInMenuBar();
    expect(MenuBar!.showItem).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('runs about every 15 minutes', async () => {
    await setUpBackgroundFetch();
    expect(BackgroundTask.registerTaskAsync).toHaveBeenCalledWith(
      'FETCH_ALL_CONTENT_TASK',
      { minimumInterval: 15 },
    );
  });
});
