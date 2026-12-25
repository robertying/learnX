import {
  ApiError,
  CalendarResult,
  ContentType,
  DetailSelector,
  FailReason,
  type FavoriteItem,
  Language,
  SemesterInfo,
  SemesterType,
  sendDownload,
} from '@robertying/thu-learn-lib';
import dayjs from 'dayjs';
import { AppState } from 'react-native';
import { favoriteContentTypes } from 'data/pendingActions';
import type { MockScale } from 'data/mockScale';
import type { AppSource } from 'data/source';
import { buildSessionsFromCourses, type ClassSession } from 'helpers/schedule';
import { formatBeijingClock, formatBeijingDate } from 'helpers/serverTime';

/** The language the app last asked the emulated server for. */
let language: Language = Language.ZH;

let scale: MockScale = 'normal';
const large = new Map<Language, typeof import('data/mock')>();

/**
 * How much the emulated server holds (`mockScale` launch argument, for
 * performance runs). Set before the first request: a change shows at the next
 * refresh.
 */
export const setMockScale = (value: MockScale) => {
  scale = value;
};

/**
 * The mock data in the language asked for (English has its own texts), grown
 * to a large semester when `scale` asks, once per language.
 */
const getMock = (): typeof import('data/mock') => {
  const written: typeof import('data/mock') =
    language === Language.EN
      ? (
          require('data/mockEnglish') as typeof import('data/mockEnglish')
        ).mockInEnglish()
      : require('data/mock');
  if (scale === 'normal') {
    return written;
  }
  let data = large.get(language);
  if (!data) {
    data = (
      require('data/mockScale') as typeof import('data/mockScale')
    ).enlargeMock(written, language);
    large.set(language, data);
  }
  return data;
};

/** The id `mockNewNotice` is published with, or null while it isn't. */
let newNoticeId: string | null = null;
/** Waits for the app to leave the foreground, to publish the new notice. */
let newNoticeWait: { remove: () => void } | null = null;

/**
 * Whether the emulated server publishes `mockNewNotice` once the app has left
 * the foreground (`mockNewNotice` launch argument): no fetch made in front
 * has it, however many a launch makes, and every one after the app went to
 * the background (on the Mac, behind another app) does, as when a teacher
 * posts one while the app is away. Each launch publishes it under a new id,
 * as a new notice has, since the app notifies about an id only once. Asked
 * for again (every window applies the launch options), it carries on.
 */
export const setMockNewNotice = (value: boolean) => {
  if (value && (newNoticeWait || newNoticeId)) {
    return;
  }
  newNoticeWait?.remove();
  newNoticeWait = null;
  newNoticeId = null;
  if (!value) {
    return;
  }
  const { id } = getMock().mockNewNotice;
  const published =
    id.slice(0, -12) + Date.now().toString(16).padStart(12, '0');
  const wait = AppState.addEventListener('change', state => {
    if (state !== 'active' && newNoticeWait === wait) {
      newNoticeId = published;
      wait.remove();
      newNoticeWait = null;
    }
  });
  newNoticeWait = wait;
};

/** The notices the emulated server has for course `courseId` now. */
const getCourseNotices = (courseId: string) => {
  const notices = groupByCourse(getMock().mockNotices, [courseId])[courseId];
  const late = getMock().mockNewNotice;
  return newNoticeId && late.courseId === courseId
    ? [{ ...late, id: newNoticeId }, ...notices]
    : notices;
};

const MINUTE = 60 * 1000;
const SOON_CLASS_LENGTH = 45 * MINUTE;

/** When the class `setMockClassStartsIn` adds starts, and since when it's there. */
let soonClass: {
  addedAt: number;
  start: number;
  /** One per class. */
  ends: number[];
} | null = null;

/**
 * Adds a class to the calendar that starts in `minutes`, at the next whole
 * minute as the registrar's do (`mockClassStartsIn` launch argument): the
 * mock courses' own times are hours apart, and never at night. With a `count`
 * (`mockClassCount`), that many start together, each ending after the one
 * before. Null takes it away again. Asked for again (every window applies the launch options), it
 * keeps its time. A calendar the app has saved doesn't have it until a
 * refresh.
 */
export const setMockClassStartsIn = (minutes: number | null, count = 1) => {
  if (minutes === null) {
    soonClass = null;
    return;
  }
  if (soonClass) {
    return;
  }
  const addedAt = Date.now();
  const start = Math.ceil((addedAt + minutes * MINUTE) / MINUTE) * MINUTE;
  const ends = Array.from(
    { length: count },
    (_, i) => start + SOON_CLASS_LENGTH * (i + 1),
  );
  soonClass = { addedAt, start, ends };
};

/**
 * `sessions` of the Beijing days `from` to `to` (YYYY-MM-DD) with the class
 * that starts soon, the first course's in its usual room (the second's too for
 * two classes, and so on). The courses' own classes from now until it ends make
 * way, so it's always the next one.
 */
const addSoonClass = (sessions: ClassSession[], from: string, to: string) => {
  if (!soonClass) {
    return sessions;
  }
  const { addedAt, start, ends } = soonClass;
  const others = sessions.filter(
    s => s.end <= addedAt || s.start >= ends.at(-1)!,
  );
  const day = formatBeijingDate(start);
  if (day < from || day > to) {
    return others;
  }
  const { mockCourses, mockSemesterStart } = getMock();
  const added = ends.map((end, i) => {
    const [usual] = buildSessionsFromCourses(
      mockCourses.slice(i, i + 1),
      mockSemesterStart.format('YYYY-MM-DD'),
      mockSemesterStart,
    );
    return { ...usual, start, end };
  });
  return [...others, ...added];
};

export type MockLatency = 'none' | 'normal' | 'slow';

export type MockFailure =
  /** Every request succeeds. */
  | 'none'
  /** Requests fail fast, like a device without a connection. */
  | 'offline'
  /** The server answers with an unexpected status. */
  | 'serverError'
  /** As `serverError`, but only for the lists of the semester's first course. */
  | 'oneCourse'
  /**
   * Logins are refused for a device fingerprint the SSO server no longer
   * trusts (it asks for a second factor); other requests go through.
   */
  | 'untrustedDevice'
  /** Requests hang, then fail like a timed-out fetch. */
  | 'timeout'
  /**
   * As `timeout`, with that wait and the app's quiet login retries while
   * offline cut to a fifth (`getMockTimeScale`), so a test reaches offline and
   * reconnecting in seconds rather than a minute.
   */
  | 'quickTimeout';

export interface MockNetworkConfig {
  latency: MockLatency;
  /** Applies to every request, login included. */
  failure: MockFailure;
  /**
   * Logins are rejected as if the password had changed: every one for `true`,
   * or the next so many for a number (E2E flows reject a few, then log in).
   */
  loginFails: boolean | number;
  /**
   * What happens to the session after the next login that goes through, as
   * the real server's session runs out: `renews` (the next request finds it
   * expired and logs in again, which goes through) or `passwordChanged` (the
   * same, but the login is rejected from then on, as after a password change
   * on the website while the app is open).
   */
  sessionExpiry: MockSessionExpiry;
  /** The session has run out: the next request logs in again first. */
  sessionExpired: boolean;
}

export type MockSessionExpiry = 'none' | 'renews' | 'passwordChanged';

export const defaultMockNetworkConfig: MockNetworkConfig = {
  latency: 'normal',
  failure: 'none',
  loginFails: false,
  sessionExpiry: 'none',
  sessionExpired: false,
};

/** Ranges in ms; a request takes a random time in its range. */
const latencyRanges: Record<MockLatency, [number, number]> = {
  none: [0, 0],
  normal: [300, 1200],
  slow: [3000, 6000],
};

export const MOCK_TIMEOUT_MS = 20 * 1000;

/**
 * What the emulated server's timeout and, in a mock session, the app's quiet
 * login retries (`getRetryDelayScale` in data/source) are scaled by.
 */
export const getMockTimeScale = () =>
  config.failure === 'quickTimeout' ? 0.2 : 1;

let config = defaultMockNetworkConfig;
const listeners = new Set<() => void>();

export const getMockNetworkConfig = () => config;

export const setMockNetworkConfig = (change: Partial<MockNetworkConfig>) => {
  config = { ...config, ...change };
  listeners.forEach(listener => listener());
};

export const subscribeMockNetworkConfig = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const wait = (ms: number) =>
  ms > 0
    ? new Promise<void>(resolve => setTimeout(resolve, ms))
    : Promise.resolve();

const pickLatency = () => {
  const [min, max] = latencyRanges[config.latency];
  return min + Math.random() * (max - min);
};

const createApiError = (reason: FailReason, extra?: unknown): ApiError => ({
  reason,
  extra,
});

const getFirstCourseId = () =>
  getMock().mockCourses.find(
    course => course.semesterId === getMock().mockCurrentSemester,
  )?.id;

/**
 * Waits like a round trip, then throws if a failure is switched on, with the
 * errors thu-learn-lib gives. `courseId` is the course whose list is asked for.
 */
const simulateRoundTrip = async ({
  isLogin = false,
  courseId,
}: { isLogin?: boolean; courseId?: string } = {}) => {
  switch (config.failure) {
    case 'offline':
      // No connection fails before the request leaves the device.
      await wait(Math.min(pickLatency(), 300));
      throw createApiError(
        FailReason.NETWORK_ERROR,
        new TypeError('Network request failed'),
      );
    case 'timeout':
    case 'quickTimeout':
      await wait(MOCK_TIMEOUT_MS * getMockTimeScale());
      throw createApiError(FailReason.REQUEST_TIMEOUT);
    case 'serverError':
      await wait(pickLatency());
      throw createApiError(
        isLogin ? FailReason.ERROR_FETCH_FROM_ID : FailReason.UNEXPECTED_STATUS,
      );
    case 'oneCourse':
      await wait(pickLatency());
      if (courseId && courseId === getFirstCourseId()) {
        throw createApiError(FailReason.UNEXPECTED_STATUS);
      }
      break;
    case 'untrustedDevice':
      await wait(pickLatency());
      if (isLogin) {
        throw createApiError(FailReason.DEVICE_NOT_TRUSTED);
      }
      break;
    case 'none':
      await wait(pickLatency());
  }
  if (isLogin) {
    if (config.loginFails) {
      if (typeof config.loginFails === 'number') {
        setMockNetworkConfig({ loginFails: config.loginFails - 1 });
      }
      throw createApiError(FailReason.BAD_CREDENTIAL);
    }
    const expiry = config.sessionExpiry;
    setMockNetworkConfig({
      sessionExpired: expiry !== 'none',
      sessionExpiry: 'none',
      loginFails: expiry === 'passwordChanged' || config.loginFails,
    });
  } else if (config.sessionExpired) {
    // As thu-learn-lib does: log in again, then send the request; a rejected
    // login fails the request and leaves the session expired.
    await simulateRoundTrip({ isLogin: true });
  }
};

const request = async <T>(
  getResult: () => T,
  courseId?: string,
): Promise<T> => {
  await simulateRoundTrip({ courseId });
  // A fresh copy for every response, as if parsed off the wire.
  const result = getResult();
  return result === undefined ? result : JSON.parse(JSON.stringify(result));
};

const omit = (item: object, keys: string[]) => {
  const copy = { ...item } as Record<string, unknown>;
  keys.forEach(key => delete copy[key]);
  return copy;
};

/** Drops the fields the app adds after fetching, to answer like the server. */
const stripCourseFields = (item: object) =>
  omit(item, ['courseId', 'courseName', 'courseTeacherName']);

const groupByCourse = <T extends { courseId: string }>(
  items: T[],
  courseIds: string[],
) =>
  Object.fromEntries(
    courseIds.map(id => [
      id,
      items.filter(item => item.courseId === id).map(stripCourseFields),
    ]),
  );

const isSelected = <T>(selector: DetailSelector<T> | undefined, item: T) =>
  selector === 'all' || (typeof selector === 'function' && selector(item));

/** The fields of an assignment the list leaves out, as the server does. */
const homeworkDetailFields = [
  'description',
  'attachment',
  'answerContent',
  'answerAttachment',
  'submittedContent',
  'submittedAttachment',
  'gradeAttachment',
];

const pick = (item: object, keys: string[]) =>
  Object.fromEntries(
    Object.entries(item).filter(([key]) => keys.includes(key)),
  );

/**
 * A notice as the list has it: the attachment only by name, unless
 * `attachments` selects the notice.
 */
const toListedNotice = (
  notice: object,
  attachments: DetailSelector<any> | undefined,
) => {
  const { attachment, ...rest } = notice as { attachment?: { name: string } };
  const listed = attachment
    ? { ...rest, attachmentName: attachment.name }
    : rest;
  return attachment && isSelected(attachments, listed)
    ? { ...listed, attachment }
    : listed;
};

/**
 * An assignment as the list has it: without its detail unless `details`
 * selects it, and with its excellent homework never detailed.
 */
const toListedAssignment = (
  assignment: object,
  details: DetailSelector<any> | undefined,
) => {
  const { excellentHomeworkList, ...rest } = assignment as {
    id: string;
    excellentHomeworkList?: object[];
  };
  const listed = {
    ...omit(rest, homeworkDetailFields),
    baseId: rest.id,
    ...(excellentHomeworkList && {
      excellentHomeworkList: excellentHomeworkList.map(item =>
        omit(item, homeworkDetailFields),
      ),
    }),
  };
  return isSelected(details, listed)
    ? { ...listed, ...pick(rest, homeworkDetailFields) }
    : listed;
};

/** A YYYYMMDD date, as the calendar takes it. */
const parseDay = (day: string) =>
  dayjs(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`);

const getSemesterInfo = (id: string): SemesterInfo => {
  const [startYear, endYear, term] = id.split('-');
  return {
    id,
    ...(id === getMock().mockCurrentSemester
      ? {
          startDate: getMock().mockSemesterStart.format('YYYY-MM-DD'),
          endDate: getMock()
            .mockSemesterStart.add(18, 'week')
            .format('YYYY-MM-DD'),
        }
      : { startDate: '', endDate: '' }),
    startYear: Number(startYear),
    endYear: Number(endYear),
    type:
      term === '1'
        ? SemesterType.FALL
        : term === '2'
          ? SemesterType.SPRING
          : SemesterType.SUMMER,
  };
};

/**
 * The emulated account's favorites, by item id: seeded from `mockFavorites`
 * and changed by add and remove. Kept in memory, so they start over when the
 * JS reloads, as the rest of the emulated server does.
 */
let favorites: Map<string, ContentType> | undefined;
const getMockFavoriteIds = () =>
  (favorites ??= new Map(
    (
      Object.keys(favoriteContentTypes) as (keyof typeof favoriteContentTypes)[]
    ).flatMap(type =>
      getMock().mockFavorites[type].map(
        id => [id, favoriteContentTypes[type]] as const,
      ),
    ),
  ));

/** The mock items that can be favorited, with their type. */
const listFavoritable = () => [
  ...getMock().mockNotices.map(item => ({
    item,
    type: ContentType.NOTIFICATION,
  })),
  ...getMock().mockAssignments.map(item => ({
    item,
    type: ContentType.HOMEWORK,
  })),
  ...getMock().mockFiles.map(item => ({
    item,
    type: ContentType.FILE,
  })),
];

const withFavorite = <T extends { id: string }>(item: T) => ({
  ...item,
  isFavorite: getMockFavoriteIds().has(item.id),
});

/**
 * Stands in for learn.tsinghua.edu.cn when a mock account is logged in.
 *
 * Every call answers with the data in `data/mock.ts` after a network-like
 * delay, and can be made to fail the way the real server and network do, so
 * refreshes, spinners, errors and the re-login flow can be exercised without a
 * real account. Debug builds change the behavior from Network Emulation on the
 * Debug page (`screens/MockNetwork.tsx`), which also applies to file downloads
 * (`services/files/downloads.ts`).
 *
 * The mock data holds the app's slimmer state types, not the library's full
 * types, so results are cast at this one boundary.
 */
export const mockSource: AppSource = {
  login: () => simulateRoundTrip({ isLogin: true }),
  // The emulated server's round trip before a download starts (latency,
  // failures, session expiry); the bytes still come from the mock file's
  // real URL, so the file can be shown, and thu-learn-lib checks the answer
  // as it does a real download's (no connection, a status other than 2xx).
  download: async (url, transport) => {
    await simulateRoundTrip();
    return sendDownload(transport, { url, headers: {} });
  },
  // One request, which logs in again first once the emulated session has
  // expired (`simulateRoundTrip`).
  ensureSession: () => simulateRoundTrip(),
  // Not awaited by callers; never fails.
  logout: () => Promise.resolve(),
  getCSRFToken: () => 'mock-csrf-token',
  setLanguage: lang =>
    request(() => {
      language = lang;
    }),
  getUserInfo: () => request(() => getMock().mockUser as any),
  getSemesterIdList: () => request(() => getMock().mockSemesters),
  getCurrentSemester: () =>
    request(() => getSemesterInfo(getMock().mockCurrentSemester)),
  // Names come in the language asked for, as the server does.
  getCourseList: (semesterId, options) =>
    request(
      () =>
        getMock()
          .mockCourses.filter(course => course.semesterId === semesterId)
          .map(course =>
            omit(
              options?.lang === Language.EN
                ? { ...course, name: course.englishName }
                : course,
              options?.timeAndLocation
                ? ['semesterId']
                : ['semesterId', 'timeAndLocation'],
            ),
          ) as any,
    ),
  getNotificationList: (courseId, options) =>
    request(
      () =>
        getCourseNotices(courseId).map(notice =>
          toListedNotice(
            withFavorite(notice as { id: string }),
            options?.attachments,
          ),
        ) as any,
      courseId,
    ),
  getHomeworkList: ((courseId: string, options?: any) =>
    request(
      () =>
        groupByCourse(getMock().mockAssignments, [courseId])[courseId].map(
          assignment =>
            toListedAssignment(
              withFavorite(assignment as { id: string }),
              options?.details,
            ),
        ) as any,
      courseId,
    )) as AppSource['getHomeworkList'],
  // The app passes the whole item; the mock tells them apart by id.
  getHomeworkDetail: homework =>
    request(() =>
      pick(
        getMock().mockAssignments.find(
          item => item.id === (homework as { id?: string }).id,
        ) ?? {},
        homeworkDetailFields,
      ),
    ),
  getExcellentHomeworkDetail: homework =>
    request(() =>
      pick(
        getMock()
          .mockAssignments.flatMap(
            assignment => assignment.excellentHomeworkList ?? [],
          )
          .find(item => item.id === (homework as { id?: string }).id) ?? {},
        homeworkDetailFields,
      ),
    ),
  // Like thu-learn-lib's, the list has `isFavorite` only when asked for:
  // from the account's favorites, or from the favorites passed in.
  getFileList: (courseId, options) =>
    request(() => {
      const given = Array.isArray(options?.favorites)
        ? new Set(
            options.favorites
              .filter(f => f.type === ContentType.FILE)
              .map(f => f.id),
          )
        : undefined;
      return groupByCourse(getMock().mockFiles, [courseId])[courseId].map(
        file =>
          given
            ? { ...file, isFavorite: given.has((file as { id: string }).id) }
            : options?.favorites
              ? withFavorite(file as { id: string })
              : omit(file, ['isFavorite']),
      ) as any;
    }, courseId),
  // The account's favorites of every course, of one type when asked.
  getFavorites: options =>
    request(() =>
      listFavoritable()
        .filter(
          ({ item, type }) =>
            getMockFavoriteIds().has(item.id) &&
            (!options?.type || type === options.type) &&
            (!options?.courseID || item.courseId === options.courseID),
        )
        .map(({ item, type }): FavoriteItem => ({
          id: item.id,
          type,
          title: item.title,
          time: '',
          state: '',
          semesterId: getMock().mockCurrentSemester,
          courseId: item.courseId,
          pinned: false,
          addedTime: '',
          itemId: `favorite-${item.id}`,
        })),
    ),
  // An id the server doesn't know answers HTTP 500; adding twice keeps one.
  addToFavorites: (type, id) =>
    request(() => {
      if (!listFavoritable().some(f => f.type === type && f.item.id === id)) {
        throw createApiError(FailReason.UNEXPECTED_STATUS);
      }
      getMockFavoriteIds().set(id, type);
    }),
  // Removing an item that isn't a favorite succeeds.
  removeFromFavorites: id =>
    request(() => {
      getMockFavoriteIds().delete(id);
    }),
  // The registrar's calendar, worked out from the courses' times.
  getCalendar: (start, end) =>
    request((): CalendarResult => {
      const from = parseDay(start);
      const to = parseDay(end);
      const sessions = buildSessionsFromCourses(
        getMock().mockCourses.filter(
          course => course.semesterId === getMock().mockCurrentSemester,
        ),
        getMock().mockSemesterStart.format('YYYY-MM-DD'),
        from,
        to.diff(from, 'day') + 1,
      );
      const events = addSoonClass(
        sessions,
        from.format('YYYY-MM-DD'),
        to.format('YYYY-MM-DD'),
      ).map(session => ({
        courseName: session.courseName,
        location: session.location,
        status: '',
        // the registrar writes Beijing dates and times
        start: `${formatBeijingDate(session.start)}T${formatBeijingClock(session.start)}:00+08:00`,
        end: `${formatBeijingDate(session.end)}T${formatBeijingClock(session.end)}:00+08:00`,
      }));
      return { events, failedRanges: [] };
    }),
  // The requests the app wraps.
  markNoticeRead: () => mockMarkNoticeRead(),
  submitAssignment: (_id, { onProgress }) => mockSubmitAssignment(onProgress),
};

/** Emulates loading a notice's page, which marks it read. */
export const mockMarkNoticeRead = () => simulateRoundTrip();

/** Emulates the assignment upload, reporting progress along the way. */
export const mockSubmitAssignment = async (
  onProgress?: (progress: number) => void,
) => {
  // Upload first, then wait for the server's answer.
  const steps = 4;
  const uploadTime = pickLatency();
  for (let step = 1; step <= steps; step++) {
    await wait(uploadTime / steps);
    onProgress?.(step / steps);
  }
  await simulateRoundTrip();
};
