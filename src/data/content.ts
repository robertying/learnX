import {
  hashKey,
  QueryKey,
  queryOptions,
  useMutation,
  useQuery,
} from '@tanstack/react-query';
import {
  type ApiError,
  ContentType,
  type ExcellentHomework,
  type FavoriteItem,
  type Homework,
  type CourseNotificationBase,
  type HomeworkBase,
  type HomeworkDetail,
} from '@robertying/thu-learn-lib';
import dayjs from 'dayjs';
import {
  queryClient,
  queryPersister,
  saveQuerySoon,
  STALE_TIME,
} from 'data/queryClient';
import { buildCoursesQuery, getCourseNames } from 'data/queries';
import { queryKeys } from 'data/queryKeys';
import { useLoggedIn, useLoggingIn } from 'data/auth';
import { dataSource } from 'data/source';
import {
  Assignment,
  assignmentFields,
  type ContentListName,
  File,
  fileFields,
  Notice,
  noticeFields,
} from 'data/types/state';
import { getUserData, useCurrentSemester, useUserData } from 'data/userData';
import { getLocalChanges } from 'data/pendingActions';
import { sortAssignments } from 'helpers/assignments';
import { PartialRefreshError } from 'helpers/errors';
import { createLimiter } from 'helpers/limiter';
import { waitUntilAborted } from 'helpers/waitAtMost';
import { isSameServerTime } from 'helpers/serverTime';

/**
 * Course lists fetched at once, across notices, assignments and files. A
 * course's assignments take a few requests plus two per new or changed
 * assignment, so a few courses keep the connections busy, and the server
 * isn't hit with every course of every list at the same moment.
 */
const courseFetches = createLimiter(4);

const assignmentTimes = [
  'deadline',
  'lateSubmissionDeadline',
  'submitTime',
  'gradeTime',
] as const;

/** Newest first, then by id, so equal times keep a stable order. */
const createNewestSorter =
  <T extends { id: string }>(time: (item: T) => string) =>
  (items: T[]) => {
    const timestamps = new Map(items.map(i => [i.id, dayjs(time(i)).unix()]));
    return [...items].sort(
      (a, b) =>
        timestamps.get(b.id)! - timestamps.get(a.id)! ||
        b.id.localeCompare(a.id),
    );
  };

/** The semester's course ids, fetching the courses if they aren't cached. */
const fetchCourseIds = async (semesterId: string) =>
  (await queryClient.ensureQueryData(buildCoursesQuery(semesterId))).map(
    c => c.id,
  );

/** What a list's `fetchCourses` brought back. */
interface CoursesRun {
  /** When the fetches started (ms). */
  startedAt: number;
  /** The items of the courses that came back, by course id. */
  fetched: ReadonlyMap<string, object[]>;
  /** Why the others failed, by course id. */
  failed: ReadonlyMap<string, unknown>;
  /** Whether it ended before every course came back or failed. */
  stopped: boolean;
}

/**
 * Notices, assignments and files work the same way: one list per semester,
 * fetched course by course (a course that fails keeps its cached items, and the
 * fetch says so with a `PartialRefreshError`), and CourseDetail refreshing a
 * single course's items into it.
 */
const createContent = <T extends { id: string; courseId: string }, Run = void>({
  name,
  fetchCourse: fetchFromServer,
  startRun,
  fields,
  sort,
  priority,
}: {
  name: ContentListName;
  /** What the app keeps of an item (`data/types/state`). */
  fields: readonly string[];
  /**
   * Fetches a course's items. `cached` holds what the list has for the course
   * (possibly nothing), to skip the per-item requests for items that didn't
   * change and fill those items in from it. With `refresh`, every item gets
   * its per-item requests; `cached` still fills in what a failed side request
   * left out.
   */
  fetchCourse: (
    courseId: string,
    cached: T[],
    options: { refresh: boolean },
    run?: Run,
  ) => Promise<object[]>;
  /**
   * What the courses fetched together share (`fetchCourses`, so a list
   * fetch or a background sync), e.g. one request every course needs the
   * answer of. Courses fetched one at a time get none.
   */
  startRun?: () => Run;
  sort: (items: T[]) => T[];
  /** Lower lists get their courses fetched first when several refresh. */
  priority: number;
}) => {
  /**
   * Changes made in the app (marking an item read) that the server may not
   * report yet, applied to every response for the rest of the session, so a
   * fetch that was already under way doesn't undo them.
   */
  const overrides = new Map<string, Partial<T>>();
  /**
   * When each course (`semesterId/courseId`) was last refreshed on its own
   * (ms, when its fetch started), so a list fetch that started earlier and
   * lands later doesn't put back older items.
   */
  const refreshedAt = new Map<string, number>();
  /** When a semester's list was last fetched with some courses failing (ms). */
  const missedAt = new Map<string, number>();
  /**
   * What an item's own fetch (`putDetail`) last changed, and when it landed
   * (ms), so a list fetch that started earlier and lands later doesn't put
   * back the older detail it kept from the cache.
   */
  const putDetails = new Map<string, { detail: Partial<T>; at: number }>();
  /**
   * Counts how often the account's data was forgotten. Items whose fetch
   * started before the last time belong to whoever was logged in then, and
   * must not land in the list of whoever is now.
   */
  let account = 0;
  /** The list's fetch time as it is, for a write that isn't a full fetch. */
  const getFetchedAt = (queryKey: QueryKey) =>
    queryClient.getQueryState(queryKey)?.dataUpdatedAt ?? 0;

  /**
   * Keeps what the app uses of each item the server lists for a course, so
   * the cache doesn't save the rest, and adds the course's id and names.
   */
  const tag = (courseId: string, items: object[]) => {
    const course = { courseId, ...getCourseNames(courseId) };
    return items.map(item => {
      const kept: Record<string, unknown> = {};
      for (const field of fields) {
        const value = (item as Record<string, unknown>)[field];
        if (value !== undefined) {
          kept[field] = value;
        }
      }
      return { ...kept, ...course } as unknown as T;
    });
  };
  /**
   * Lays over a response fetched since `startedAt` (ms) the details that came
   * in on their own since then, and what the user changed in the app: the
   * session's overrides, then the server actions still waiting or taken since
   * the fetch started (`data/pendingActions`).
   */
  const withOverrides = (items: T[], startedAt: number) => {
    const pending = getLocalChanges(
      name,
      getUserData().pendingActions,
      startedAt,
    );
    return overrides.size === 0 && pending.size === 0 && putDetails.size === 0
      ? items
      : items.map(item => {
          const put = putDetails.get(item.id);
          const detail = put && put.at >= startedAt ? put.detail : undefined;
          const change = overrides.get(item.id);
          const local = pending.get(item.id);
          return detail || change || local
            ? { ...item, ...detail, ...change, ...local }
            : item;
        });
  };

  /** What the semester list has cached for a course. */
  const getCached = (semesterId: string, courseId: string) =>
    (
      queryClient.getQueryData<T[]>(queryKeys.content(name, semesterId)) ?? []
    ).filter(item => item.courseId === courseId);

  /** Fetches a course's items, reusing what the semester list has cached. */
  const fetchCourse = (semesterId: string, courseId: string, run?: Run) =>
    fetchFromServer(
      courseId,
      getCached(semesterId, courseId),
      { refresh: false },
      run,
    );

  /**
   * Fetches these courses' items through the limiter shared by every list,
   * the screens' refreshes and the background sync alike. Once `signal`
   * aborts, courses not started yet aren't fetched and it resolves right
   * away; a course still running is left out of `fetched` and `failed`, and
   * the run counts as `stopped`. So does every course if the account's data
   * was forgotten while they were fetched.
   */
  const fetchCourses = async (
    semesterId: string,
    courseIds: readonly string[],
    { signal }: { signal?: AbortSignal } = {},
  ): Promise<CoursesRun> => {
    const startedAt = Date.now();
    const fetched = new Map<string, object[]>();
    const failed = new Map<string, unknown>();
    const startedFor = account;
    let done = false;
    const run = startRun?.();
    const runs = courseIds.map(courseId =>
      courseFetches(async () => {
        if (signal?.aborted) {
          return;
        }
        try {
          const items = await fetchCourse(semesterId, courseId, run);
          if (!done) {
            fetched.set(courseId, items);
          }
        } catch (error) {
          if (!done) {
            failed.set(courseId, error);
          }
        }
      }, priority),
    );
    await waitUntilAborted(Promise.all(runs), signal);
    done = true;
    if (account !== startedFor) {
      return { startedAt, fetched: new Map(), failed, stopped: true };
    }
    return {
      startedAt,
      fetched,
      failed,
      stopped: fetched.size + failed.size < courseIds.length,
    };
  };

  /**
   * The semester's list with `fetched` courses' items in place of the cached
   * ones, keeping the cached items of the courses `keep` names.
   */
  const merge = (
    semesterId: string,
    allFetched: ReadonlyMap<string, object[]>,
    startedAt: number,
    keep: (courseId: string) => boolean,
  ) => {
    const cached =
      queryClient.getQueryData<T[]>(queryKeys.content(name, semesterId)) ?? [];
    // A course refreshed on its own since these fetches started has newer
    // items in the cache than what they brought back, so it keeps those.
    const isNewer = (courseId: string) =>
      (refreshedAt.get(`${semesterId}/${courseId}`) ?? -Infinity) >= startedAt;
    const fetched = new Map(
      [...allFetched].filter(([courseId]) => !isNewer(courseId)),
    );
    return sort(
      withOverrides(
        [
          ...cached.filter(
            item =>
              !fetched.has(item.courseId) &&
              (keep(item.courseId) || isNewer(item.courseId)),
          ),
          ...[...fetched].flatMap(([courseId, list]) => tag(courseId, list)),
        ],
        startedAt,
      ),
    );
  };

  /**
   * Puts what a `fetchCourses` brought back into the semester list, for the
   * screens and the background sync alike, and returns the new list, or
   * undefined when nothing came back. A course that failed, or wasn't asked
   * for, keeps its cached items; one the semester no longer lists goes. Unless
   * every course asked for came back, the list keeps its old fetch time, so it
   * still counts as out of date.
   */
  const applyCourses = (
    semesterId: string,
    { startedAt, fetched, failed, stopped }: CoursesRun,
  ) => {
    const complete = failed.size === 0 && !stopped;
    if (!complete && fetched.size === 0) {
      return undefined;
    }
    const listed = queryClient
      .getQueryData(buildCoursesQuery(semesterId).queryKey)
      ?.map(course => course.id);
    const items = merge(
      semesterId,
      fetched,
      startedAt,
      courseId => !listed || listed.includes(courseId),
    );
    const queryKey = queryKeys.content(name, semesterId);
    queryClient.setQueryData<T[]>(queryKey, items, {
      updatedAt: complete ? Date.now() : getFetchedAt(queryKey),
    });
    return items;
  };

  const buildQuery = (semesterId: string) =>
    queryOptions({
      queryKey: queryKeys.content(name, semesterId),
      queryFn: async ({ queryKey }): Promise<T[]> => {
        const run = await fetchCourses(
          semesterId,
          await fetchCourseIds(semesterId),
        );
        const items = applyCourses(semesterId, run);
        if (run.failed.size > 0) {
          const [error] = run.failed.values();
          if (!items) {
            throw error;
          }
          missedAt.set(semesterId, Date.now());
          // Only a fetch that succeeds is saved by itself.
          saveQuerySoon(queryKey);
          throw new PartialRefreshError(error);
        }
        // None when the account's data was forgotten meanwhile, and the
        // query with it.
        return items ?? [];
      },
      // A list missing some courses is out of date, but the next screens to
      // show it don't each fetch all of it again right away.
      refetchOnMount: () =>
        Date.now() - (missedAt.get(semesterId) ?? -Infinity) >= STALE_TIME,
    });

  /**
   * Replaces one course's items in the semester list and saves it. Every item
   * gets its per-item requests again, as the user asked for it (or it follows
   * a submission), so details changed in place show up too. What a side
   * request that failed leaves out (the excellent homework) stays as cached.
   * The list keeps its fetch time, as its other courses are as old as before.
   * Does nothing if the account's data was forgotten while it fetched.
   */
  const refreshCourse = async (semesterId: string, courseId: string) => {
    const startedAt = Date.now();
    const startedFor = account;
    const items = withOverrides(
      tag(
        courseId,
        await fetchFromServer(courseId, getCached(semesterId, courseId), {
          refresh: true,
        }),
      ),
      startedAt,
    );
    if (account !== startedFor) {
      return;
    }
    refreshedAt.set(`${semesterId}/${courseId}`, startedAt);
    const { queryKey } = buildQuery(semesterId);
    queryClient.setQueryData<T[]>(
      queryKey,
      old =>
        sort([...(old ?? []).filter(i => i.courseId !== courseId), ...items]),
      { updatedAt: getFetchedAt(queryKey) },
    );
    await queryPersister.persistQueryByKey(queryKey, queryClient);
  };

  /** `applyCourses`, and saves the list: resolves once it's on disk. */
  const putCourses = async (semesterId: string, run: CoursesRun) => {
    const items = applyCourses(semesterId, run);
    if (items) {
      const { queryKey } = buildQuery(semesterId);
      await queryPersister.persistQueryByKey(queryKey, queryClient);
    }
    return items;
  };

  /**
   * Changes one cached item of the semester being shown and saves the list,
   * e.g. to mark it read before the server says so. Unless `keep` is false,
   * later responses this session keep the change.
   */
  const updateItem = (
    id: string,
    change: Partial<T>,
    {
      keep = true,
      semesterId = getUserData().currentSemester,
    }: { keep?: boolean; semesterId?: string | null } = {},
  ) => {
    if (keep) {
      overrides.set(id, { ...overrides.get(id), ...change });
    }
    if (!semesterId) {
      return;
    }
    const { queryKey } = buildQuery(semesterId);
    const items = queryClient.getQueryData<T[]>(queryKey);
    if (!items?.some(item => item.id === id)) {
      return;
    }
    queryClient.setQueryData<T[]>(
      queryKey,
      old => old?.map(item => (item.id === id ? { ...item, ...change } : item)),
      { updatedAt: getFetchedAt(queryKey) },
    );
    saveQuerySoon(queryKey);
  };

  const empty: T[] = [];

  /**
   * The items of the semester being shown, with the server actions still
   * waiting laid over them, so the cache read at launch (or changed by a
   * notification action while the app wasn't running) shows them too.
   */
  const useList = () => {
    const loggedIn = useLoggedIn();
    const semesterId = useCurrentSemester();
    const pendingActions = useUserData(data => data.pendingActions);
    const result = useQuery({
      ...buildQuery(semesterId ?? ''),
      enabled: loggedIn && !!semesterId,
    });
    const data = result.data ?? empty;
    const pending = getLocalChanges(name, pendingActions, Infinity);
    const items =
      pending.size === 0
        ? data
        : data.map(item => {
            const change = pending.get(item.id);
            return change ? { ...item, ...change } : item;
          });
    return { ...result, items };
  };

  /**
   * The item with `id`, from the semester being shown or else from another
   * semester's cached list, so a detail screen left open keeps showing its item
   * after the semester is switched.
   */
  const useItem = (id: string) =>
    useList().items.find(item => item.id === id) ?? getItem(id);

  /** The first item that `matches` in any semester's cached list, outside React. */
  const findItem = (matches: (item: T) => boolean) =>
    queryClient
      .getQueriesData<T[]>({ queryKey: queryKeys.contentAll(name) })
      .flatMap(([, items]) => items ?? [])
      .find(matches);

  /** The item with `id` in any semester's cached list, outside React. */
  const getItem = (id: string) => findItem(item => item.id === id);

  /**
   * The semester whose cached list has the item with `id`: the shown one
   * first, else an earlier one (a detail kept open after a semester switch).
   */
  const findSemester = (id: string) => {
    const shown = getUserData().currentSemester;
    const holding = queryClient
      .getQueriesData<T[]>({ queryKey: queryKeys.contentAll(name) })
      .filter(([, items]) => items?.some(item => item.id === id))
      .map(([queryKey]) => queryKey[1] as string);
    return holding.find(semesterId => semesterId === shown) ?? holding[0];
  };

  /**
   * Puts an item's detail, fetched on its own, into its cached list, whichever
   * semester's that is. A detail that is as cached changes nothing, so nothing
   * is saved or drawn again.
   */
  const putDetail = (id: string, detail: Partial<T>) => {
    const item = getItem(id);
    const keys = Object.keys(detail) as (keyof T)[];
    if (
      !item ||
      hashKey(keys.map(key => item[key])) ===
        hashKey(keys.map(key => detail[key]))
    ) {
      return;
    }
    putDetails.set(id, { detail, at: Date.now() });
    updateItem(id, detail, { keep: false, semesterId: findSemester(id) });
  };

  /** Refreshes one course's items; `isPending` while it runs. */
  const useRefreshCourse = (courseId: string) => {
    const semesterId = useCurrentSemester();
    return useMutation({
      mutationFn: () => refreshCourse(semesterId!, courseId),
    });
  };

  return {
    buildQuery,
    resetOverrides: () => {
      overrides.clear();
      refreshedAt.clear();
      putDetails.clear();
      missedAt.clear();
      account += 1;
    },
    fetchCourses,
    putCourses,
    refreshCourse,
    updateItem,
    putDetail,
    useList,
    useItem,
    getItem,
    findItem,
    findSemester,
    useRefreshCourse,
  };
};

/**
 * What the cache keeps of a failed per-item request (thu-learn-lib's
 * `detailError`): only that it failed, so the next fetch asks for that item's
 * detail again, whatever the list says, while the item shows what was cached.
 */
const toDetailError = (error: ApiError | undefined) =>
  error && { reason: error.reason };

/**
 * A course's notices. The list only names a notice's attachment and fetching
 * it takes a request per notice, so only new or changed notices get it, and
 * those whose request failed last time; the others keep the one cached.
 */
const fetchNotices = async (
  courseId: string,
  cached: Notice[],
  { refresh }: { refresh: boolean },
) => {
  const known = new Map(cached.map(notice => [notice.id, notice]));
  const isUnchanged = (notice: CourseNotificationBase) => {
    const old = known.get(notice.id);
    return (
      !refresh &&
      !!old &&
      !old.detailError &&
      isSameServerTime(old.publishTime, notice.publishTime) &&
      old.attachment?.name === notice.attachmentName
    );
  };
  const notices = await dataSource.getNotificationList(courseId, {
    attachments: notice => !isUnchanged(notice),
  });
  return notices.map(notice => {
    const old = known.get(notice.id);
    const keep =
      notice.attachmentName &&
      !notice.attachment &&
      old?.attachment?.name === notice.attachmentName &&
      (notice.detailError || isUnchanged(notice));
    return {
      ...notice,
      ...(keep && { attachment: old.attachment }),
      detailError: toDetailError(notice.detailError),
    };
  });
};

const notices = createContent<Notice>({
  name: 'notices',
  fields: noticeFields,
  priority: 1,
  fetchCourse: fetchNotices,
  sort: createNewestSorter(notice => notice.publishTime),
});

export const noticesQuery = notices.buildQuery;
export const refreshCourseNotices = notices.refreshCourse;
export const useNotice = notices.useItem;
export const getNotice = notices.getItem;
export const useRefreshCourseNotices = notices.useRefreshCourse;
/** Opening a notice marks it read on the server; the list shows it now. */
export const markNoticeRead = (id: string) =>
  notices.updateItem(id, { hasRead: true });
export const useNotices = () => {
  const { items, ...result } = notices.useList();
  return { ...result, notices: items };
};

/**
 * What the assignment list says about an assignment; its detail (description,
 * attachments, submission, answer) takes two more requests, so it's only
 * fetched for an assignment that is new, whose list entry changed, or whose
 * detail failed last time. Nothing here says that the teacher published the
 * answer or edited the description: `useAssignmentDetail` finds that out when
 * the assignment is opened.
 */
const listFields = [
  'title',
  'deadline',
  'lateSubmissionDeadline',
  'submitted',
  'submitTime',
  'isLateSubmission',
  'graded',
  'grade',
  'gradeLevel',
  'gradeTime',
  'graderName',
  'gradeContent',
] as const satisfies readonly (keyof Assignment & keyof Homework)[];

/** The fields of an assignment that come from its detail. */
const detailFields = [
  'description',
  'attachment',
  'answerContent',
  'answerAttachment',
  'submittedContent',
  'submittedAttachment',
  'gradeAttachment',
] as const satisfies readonly (keyof Assignment & keyof HomeworkDetail)[];

const fetchAssignments = async (
  courseId: string,
  cached: Assignment[],
  { refresh }: { refresh: boolean },
) => {
  const known = new Map(cached.map(assignment => [assignment.id, assignment]));
  const isUnchanged = (homework: HomeworkBase) => {
    const old = known.get(homework.id);
    return (
      !refresh &&
      !!old &&
      !old.detailError &&
      listFields.every(field =>
        (assignmentTimes as readonly string[]).includes(field)
          ? isSameServerTime(
              old[field] as string | undefined,
              homework[field] as string | undefined,
            )
          : old[field] === homework[field],
      )
    );
  };
  const homework = await dataSource.getHomeworkList(courseId, {
    details: item => !isUnchanged(item),
  });
  return homework.map(item => {
    const old = known.get(item.id);
    // The library leaves the excellent homework out (undefined, not `[]`)
    // when the course's list of it failed; the cached one stays.
    const withExcellent =
      item.excellentHomeworkList === undefined && old?.excellentHomeworkList
        ? { ...item, excellentHomeworkList: old.excellentHomeworkList }
        : item;
    const detailError = toDetailError(item.detailError);
    if (!old || !(detailError || isUnchanged(item))) {
      return { ...withExcellent, detailError };
    }
    const detail = Object.fromEntries(
      detailFields.map(field => [field, old[field]]),
    );
    return { ...withExcellent, ...detail, detailError };
  });
};

const assignments = createContent<Assignment>({
  name: 'assignments',
  fields: assignmentFields,
  priority: 0,
  fetchCourse: fetchAssignments,
  sort: sortAssignments,
});

export const assignmentsQuery = assignments.buildQuery;
export const refreshCourseAssignments = assignments.refreshCourse;
export const useAssignment = assignments.useItem;
export const getAssignment = assignments.getItem;
export const useRefreshCourseAssignments = assignments.useRefreshCourse;
export const assignmentSemester = assignments.findSemester;
export const useAssignments = () => {
  const { items, ...result } = assignments.useList();
  return { ...result, assignments: items };
};

/**
 * Fetches an assignment's detail again while it's shown, as the list doesn't
 * say when the answer, the description or an attachment changed, and puts it
 * into the cached list, which the screen shows meanwhile. A fetch that fails
 * leaves what is cached.
 *
 * Returns what to say in place of a detail that was never fetched (its
 * request failed when the list first had the assignment): that it's loading
 * or that it failed. Undefined when there is a detail to show.
 */
export const useAssignmentDetail = (
  assignment: Assignment,
): 'loading' | 'failed' | undefined => {
  const { id, url, baseId, detailError } = assignment;
  const loggedIn = useLoggedIn();
  const loggingIn = useLoggingIn();
  const { isFetching } = useQuery({
    queryKey: queryKeys.assignmentDetail(id),
    queryFn: async () => {
      const detail = await dataSource.getHomeworkDetail({
        id,
        url,
        baseId: baseId!,
      } as Pick<Homework, 'id' | 'url' | 'baseId'>);
      assignments.putDetail(id, {
        // Every field, so one the server no longer has goes.
        ...Object.fromEntries(detailFields.map(key => [key, detail[key]])),
        detailError: undefined,
      });
      return null;
    },
    // The list is what's saved.
    persister: undefined,
    enabled: loggedIn && !!baseId,
  });
  if (!detailError || detailFields.some(field => assignment[field])) {
    return undefined;
  }
  return isFetching || loggingIn ? 'loading' : 'failed';
};

/**
 * The account's file favorites, of every course, asked for once the first
 * course of a run needs them and shared by the rest.
 */
const createFileFavoritesFetcher = () => {
  let favorites: Promise<readonly FavoriteItem[]> | undefined;
  return () =>
    (favorites ??= dataSource.getFavorites({ type: ContentType.FILE }));
};

/**
 * A course's files, with `isFavorite` filled in by thu-learn-lib from the file
 * favorites (the file list has no such field): the run's, fetched once for all
 * its courses instead of once a course, or else the course's own. If they
 * fail, so does the course, which keeps what was cached.
 */
const fetchFiles = async (
  courseId: string,
  _cached: File[],
  _options: { refresh: boolean },
  favorites?: () => Promise<readonly FavoriteItem[]>,
) =>
  dataSource.getFileList(courseId, {
    favorites: favorites ? await favorites() : true,
  });

const files = createContent<File, () => Promise<readonly FavoriteItem[]>>({
  name: 'files',
  fields: fileFields,
  priority: 2,
  fetchCourse: fetchFiles,
  startRun: createFileFavoritesFetcher,
  sort: createNewestSorter(file => file.uploadTime),
});

export const filesQuery = files.buildQuery;
export const refreshCourseFiles = files.refreshCourse;
export const useFile = files.useItem;
export const getFile = files.getItem;
/** A file category, which is only cached with the files in it. */
export const getFileCategory = (id: string) =>
  files.findItem(file => file.category?.id === id)?.category;
export const useRefreshCourseFiles = files.useRefreshCourse;
/** Downloading a file marks it seen on the server; the list shows it now. */
export const markFileSeen = (id: string) =>
  files.updateItem(id, { isNew: false });
export const useFiles = () => {
  const { items, ...result } = files.useList();
  return { ...result, files: items };
};

/**
 * An excellent homework's detail (its attachments). The assignment list leaves
 * it out, as it takes two requests each, so it's fetched when it's shown.
 */
export const useExcellentHomeworkDetail = (homework: ExcellentHomework) => {
  const loggedIn = useLoggedIn();
  const listed = !!(homework.gradeAttachment || homework.submittedAttachment);
  const { data } = useQuery({
    queryKey: queryKeys.excellentHomework(homework.id),
    queryFn: () => dataSource.getExcellentHomeworkDetail(homework),
    // An excellent homework doesn't change once it's picked.
    staleTime: Infinity,
    enabled: loggedIn && !listed,
  });
  return listed ? homework : { ...homework, ...data };
};

/** Shows an item's favorite in the cached list before the server has it. */
export const showFavorite = (
  list: ContentListName,
  id: string,
  isFavorite: boolean,
) => {
  // Not kept as an override: the pending action covers responses until the
  // server has it, and after that the server's answer counts.
  const change = { isFavorite };
  ({ notices, assignments, files })[list].updateItem(id, change, {
    keep: false,
  });
};

/**
 * Forgets the items marked read or seen this session, e.g. on logout, and
 * keeps fetches still under way out of the lists.
 */
export const resetContentOverrides = () => {
  notices.resetOverrides();
  assignments.resetOverrides();
  files.resetOverrides();
};

/**
 * Fetching some of a list's courses and saving them into it, as the
 * background sync does; the same steps the screens' refreshes take.
 */
export const contentLists = {
  notices: {
    fetchCourses: notices.fetchCourses,
    putCourses: notices.putCourses,
  },
  assignments: {
    fetchCourses: assignments.fetchCourses,
    putCourses: assignments.putCourses,
  },
  files: { fetchCourses: files.fetchCourses, putCourses: files.putCourses },
};
