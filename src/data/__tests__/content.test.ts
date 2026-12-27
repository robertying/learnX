import dayjs from 'dayjs';
import {
  ContentType,
  FailReason,
  type HomeworkListOptions,
} from '@robertying/thu-learn-lib';
import {
  assignmentSemester,
  assignmentsQuery,
  contentLists,
  filesQuery,
  getFileCategory,
  markFileSeen,
  markNoticeRead,
  noticesQuery,
  refreshCourseAssignments,
  refreshCourseFiles,
  refreshCourseNotices,
  resetContentOverrides,
  showFavorite,
  useAssignment,
  useAssignmentDetail,
  useAssignments,
  useExcellentHomeworkDetail,
  useFiles,
  useNotice,
  useNotices,
  useRefreshCourseNotices,
} from 'data/content';
import { mockCurrentSemester, mockFavorites } from 'data/mock';
import { mockInEnglish } from 'data/mockEnglish';
import {
  defaultMockNetworkConfig,
  mockSource,
  setMockNetworkConfig,
} from 'data/mockSource';
import {
  clearQueryCache,
  queryClient,
  queryPersister,
  saveChangedQueries,
} from 'data/queryClient';
import {
  type Assignment,
  assignmentFields,
  Notice,
  noticeFields,
} from 'data/types/state';
import { createElement, type ReactNode } from 'react';
import { QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useAuthStore } from 'data/auth';
import {
  resetUserData,
  setCurrentSemester,
  useUserDataStore,
} from 'data/userData';
import { buildCoursesQuery } from 'data/queries';
import { sortAssignments } from 'helpers/assignments';
import { PartialRefreshError } from 'helpers/errors';

// The app runs in English here, so the emulated server answers in English.
const { mockAssignments, mockCourses, mockFiles, mockNotices } =
  mockInEnglish();

// The emulated server, as when a mock account is logged in.
jest.mock('data/source', () => ({
  dataSource: require('data/mockSource').mockSource,
}));

const semesterId = mockCurrentSemester;
const courseIds = new Set(
  mockCourses.filter(c => c.semesterId === semesterId).map(c => c.id),
);

const isNewestFirst = (notices: Notice[]) =>
  notices.every(
    (n, i) =>
      i === 0 ||
      dayjs(notices[i - 1].publishTime).unix() >= dayjs(n.publishTime).unix(),
  );

const fetchAgain = <T>(query: { queryKey: readonly unknown[] }) =>
  queryClient.fetchQuery({ ...(query as any), staleTime: 0 }) as Promise<T>;

beforeEach(() => {
  setMockNetworkConfig({ ...defaultMockNetworkConfig, latency: 'none' });
  clearQueryCache();
  // A course refreshed in an earlier test, in the same millisecond as this
  // test's fetch starts, would otherwise count as refreshed since.
  resetContentOverrides();
});

describe('notices', () => {
  it("lists the semester's notices newest first, with their course", async () => {
    const notices = await queryClient.fetchQuery(noticesQuery(semesterId));
    const expected = mockNotices.filter(n => courseIds.has(n.courseId));
    expect(notices.map(n => n.id).sort()).toEqual(
      expected.map(n => n.id).sort(),
    );
    expect(isNewestFirst(notices)).toBe(true);
    for (const notice of notices) {
      const course = mockCourses.find(c => c.id === notice.courseId)!;
      // Tests run in English, so courses come with their English names.
      expect(notice.courseName).toBe(course.englishName);
      expect(notice.courseTeacherName).toBe(course.teacherName);
    }
  });

  it('keeps only the fields the app uses', async () => {
    const notices = await queryClient.fetchQuery(noticesQuery(semesterId));
    // The list names an attachment; the app keeps the attachment itself.
    expect(notices.some(n => 'attachmentName' in n)).toBe(false);
    const assignments = await queryClient.fetchQuery(
      assignmentsQuery(semesterId),
    );
    for (const item of [...notices, ...assignments]) {
      for (const key of Object.keys(item)) {
        expect([...noticeFields, ...assignmentFields]).toContain(key);
      }
    }
  });

  it("refreshes one course's notices and saves the list", async () => {
    const key = noticesQuery(semesterId).queryKey;
    const notices = await queryClient.fetchQuery(noticesQuery(semesterId));
    const courseId = notices[0].courseId;
    const others = notices.filter(n => n.courseId !== courseId);

    // The course's notices are gone from the list until it is refreshed.
    queryClient.setQueryData(key, others);
    await refreshCourseNotices(semesterId, courseId);

    const refreshed = queryClient.getQueryData(key)!;
    expect(refreshed.map(n => n.id).sort()).toEqual(
      notices.map(n => n.id).sort(),
    );
    expect(isNewestFirst(refreshed)).toBe(true);

    queryClient.clear();
    await queryPersister.restoreQueries(queryClient);
    expect(queryClient.getQueryData(key)).toEqual(refreshed);
  });
});

describe('a course refreshed while the list is fetched', () => {
  it('keeps the course’s refreshed items when the older list fetch lands', async () => {
    const key = noticesQuery(semesterId).queryKey;
    const notices = await queryClient.fetchQuery(noticesQuery(semesterId));
    const courseId = notices[0].courseId;

    // The list fetch gets this course's notices before the refresh, and
    // lands after it.
    const getNotificationList = mockSource.getNotificationList;
    let land: () => void = () => {};
    const landed = new Promise<void>(resolve => (land = resolve));
    let delayed = false;
    jest
      .spyOn(mockSource, 'getNotificationList')
      .mockImplementation(async (...args) => {
        const result = await getNotificationList(...args);
        if (args[0] !== courseId || delayed) {
          return result;
        }
        delayed = true;
        await landed;
        return result.map(n => ({ ...n, title: 'stale' }));
      });
    const refetch = queryClient.fetchQuery({
      ...noticesQuery(semesterId),
      staleTime: 0,
    });
    // Let the list fetch start before the course is refreshed.
    await new Promise(resolve => setTimeout(resolve, 0));
    await refreshCourseNotices(semesterId, courseId);
    land();
    await refetch;

    const after = queryClient.getQueryData(key)!;
    expect(after.filter(n => n.title === 'stale')).toEqual([]);
    expect(after.map(n => n.id).sort()).toEqual(notices.map(n => n.id).sort());
  });
});

describe('assignments', () => {
  const ids = (items: { id: string }[]) => items.map(i => i.id);

  it("lists the semester's assignments in the app's order", async () => {
    const assignments = await queryClient.fetchQuery(
      assignmentsQuery(semesterId),
    );
    const expected = mockAssignments.filter(a => courseIds.has(a.courseId));
    expect(ids(assignments).sort()).toEqual(ids(expected).sort());
    expect(ids(assignments)).toEqual(ids(sortAssignments(assignments)));
    const course = mockCourses.find(c => c.id === assignments[0].courseId)!;
    expect(assignments[0].courseName).toBe(course.englishName);
  });

  it("refreshes one course's assignments and keeps the order", async () => {
    const key = assignmentsQuery(semesterId).queryKey;
    const assignments = await queryClient.fetchQuery(
      assignmentsQuery(semesterId),
    );
    const courseId = assignments[0].courseId;

    queryClient.setQueryData(
      key,
      assignments.filter(a => a.courseId !== courseId),
    );
    await refreshCourseAssignments(semesterId, courseId);

    const refreshed = queryClient.getQueryData(key)!;
    expect(ids(refreshed).sort()).toEqual(ids(assignments).sort());
    expect(ids(refreshed)).toEqual(ids(sortAssignments(refreshed)));
  });
});

describe('per-item details', () => {
  it('fetches assignment details only for new or changed assignments', async () => {
    const query = assignmentsQuery(semesterId);
    const first = await queryClient.fetchQuery(query);
    const described = mockAssignments.filter(
      a => courseIds.has(a.courseId) && a.description,
    );
    for (const a of described) {
      expect(first.find(f => f.id === a.id)!.description).toBe(a.description);
    }

    const list = jest.spyOn(mockSource, 'getHomeworkList');
    // One assignment changed on the server since the last fetch.
    const changed = described[0];
    queryClient.setQueryData(query.queryKey, old =>
      old!.map(a =>
        a.id === changed.id
          ? { ...a, submitted: !a.submitted, description: 'stale' }
          : a,
      ),
    );

    const second = await fetchAgain<typeof first>(query);
    // Each course's selector, asked about that course's assignments.
    const calls = list.mock.calls as unknown as [
      string,
      HomeworkListOptions?,
    ][];
    const selected = calls.flatMap(([courseId, options]) => {
      const select = options?.details;
      return mockAssignments.filter(
        a =>
          a.courseId === courseId &&
          typeof select === 'function' &&
          select(a as never),
      );
    });
    expect(selected.map(a => a.id)).toEqual([changed.id]);
    // The unchanged ones keep their cached detail; the changed one is new.
    for (const a of described) {
      expect(second.find(f => f.id === a.id)!.description).toBe(a.description);
    }
  });

  it('keeps the cached excellent homework when its list fails', async () => {
    const query = assignmentsQuery(semesterId);
    const first = await queryClient.fetchQuery(query);
    const withExcellent = first.find(a => a.excellentHomeworkList?.length)!;
    expect(withExcellent).toBeDefined();

    // thu-learn-lib leaves the list out when the course's request for it fails.
    const getList = mockSource.getHomeworkList;
    jest
      .spyOn(mockSource, 'getHomeworkList')
      .mockImplementation(async (...args) =>
        (await getList(...args)).map(a => ({
          ...a,
          excellentHomeworkList: undefined,
        })),
      );

    const second = await fetchAgain<typeof first>(query);
    expect(
      second.find(a => a.id === withExcellent.id)!.excellentHomeworkList,
    ).toEqual(withExcellent.excellentHomeworkList);

    // Refreshing the course on its own keeps it too.
    await refreshCourseAssignments(semesterId, withExcellent.courseId);
    expect(
      queryClient
        .getQueryData(query.queryKey)!
        .find(a => a.id === withExcellent.id)!.excellentHomeworkList,
    ).toEqual(withExcellent.excellentHomeworkList);
  });

  it('keeps the cached detail of an assignment whose detail failed, and asks for it again next time', async () => {
    const query = assignmentsQuery(semesterId);
    const first = await queryClient.fetchQuery(query);
    const target = first.find(a => a.description)!;
    expect(target).toBeDefined();

    // thu-learn-lib returns the assignment as the list gave it, with the error.
    const getList = mockSource.getHomeworkList;
    const failing = jest
      .spyOn(mockSource, 'getHomeworkList')
      .mockImplementation((async (...args: Parameters<typeof getList>) =>
        (await getList(...args)).map(a =>
          a.id === target.id
            ? {
                ...a,
                description: undefined,
                attachment: undefined,
                detailError: { reason: FailReason.REQUEST_TIMEOUT, extra: {} },
              }
            : a,
        )) as typeof getList);
    // Changed on the server, so its detail is asked for.
    queryClient.setQueryData(query.queryKey, old =>
      old!.map(a => (a.id === target.id ? { ...a, title: 'old title' } : a)),
    );
    const second = await fetchAgain<typeof first>(query);
    const kept = second.find(a => a.id === target.id)!;
    expect(kept.title).toBe(target.title);
    expect(kept.description).toBe(target.description);
    expect(kept.attachment).toEqual(target.attachment);
    expect(kept.detailError).toEqual({ reason: FailReason.REQUEST_TIMEOUT });
    failing.mockRestore();

    // Unchanged in the list, but its detail is asked for again.
    const list = jest.spyOn(mockSource, 'getHomeworkList');
    const third = await fetchAgain<typeof first>(query);
    const calls = list.mock.calls as unknown as [
      string,
      HomeworkListOptions?,
    ][];
    const selected = calls.flatMap(([courseId, options]) => {
      const select = options?.details;
      return mockAssignments.filter(
        a =>
          a.courseId === courseId &&
          typeof select === 'function' &&
          select(a as never),
      );
    });
    expect(selected.map(a => a.id)).toEqual([target.id]);
    const retried = third.find(a => a.id === target.id)!;
    expect(retried.description).toBe(target.description);
    expect(retried).not.toHaveProperty('detailError');
  });

  it('keeps the cached attachment of a notice whose attachment failed, and asks for it again next time', async () => {
    const query = noticesQuery(semesterId);
    const first = await queryClient.fetchQuery(query);
    const target = first.find(n => n.attachment)!;
    expect(target).toBeDefined();

    const getList = mockSource.getNotificationList;
    const failing = jest
      .spyOn(mockSource, 'getNotificationList')
      .mockImplementation((async (...args: Parameters<typeof getList>) =>
        (await getList(...args)).map(n =>
          n.id === target.id
            ? {
                ...n,
                attachment: undefined,
                detailError: { reason: FailReason.UNEXPECTED_STATUS },
              }
            : n,
        )) as typeof getList);
    const second = await fetchAgain<typeof first>(query);
    const kept = second.find(n => n.id === target.id)!;
    expect(kept.attachment).toEqual(target.attachment);
    expect(kept.detailError).toEqual({ reason: FailReason.UNEXPECTED_STATUS });
    failing.mockRestore();

    const list = jest.spyOn(mockSource, 'getNotificationList');
    const third = await fetchAgain<typeof first>(query);
    const selected = list.mock.calls.flatMap(([courseId, options]) => {
      const select = options?.attachments;
      return mockNotices.filter(
        n =>
          n.courseId === courseId &&
          typeof select === 'function' &&
          select({ ...n, attachmentName: n.attachment?.name } as never),
      );
    });
    expect(selected.map(n => n.id)).toEqual([target.id]);
    const retried = third.find(n => n.id === target.id)!;
    expect(retried.attachment).toEqual(target.attachment);
    expect(retried).not.toHaveProperty('detailError');
  });

  it("doesn't keep another attachment's cached file when the notice's attachment failed", async () => {
    const query = noticesQuery(semesterId);
    const first = await queryClient.fetchQuery(query);
    const target = first.find(n => n.attachment)!;

    const getList = mockSource.getNotificationList;
    jest.spyOn(mockSource, 'getNotificationList').mockImplementation((async (
      ...args: Parameters<typeof getList>
    ) =>
      (await getList(...args)).map(n =>
        n.id === target.id
          ? {
              ...n,
              attachmentName: 'replaced.pdf',
              attachment: undefined,
              detailError: { reason: FailReason.NETWORK_ERROR },
            }
          : n,
      )) as typeof getList);
    const second = await fetchAgain<typeof first>(query);
    expect(second.find(n => n.id === target.id)).not.toHaveProperty(
      'attachment',
    );
  });

  it('fetches notice attachments only for new or changed notices', async () => {
    const query = noticesQuery(semesterId);
    const withAttachment = mockNotices.filter(
      n => courseIds.has(n.courseId) && n.attachment,
    );
    expect(withAttachment.length).toBeGreaterThan(0);
    const first = await queryClient.fetchQuery(query);
    for (const n of withAttachment) {
      expect(first.find(f => f.id === n.id)!.attachment).toEqual(n.attachment);
    }

    const list = jest.spyOn(mockSource, 'getNotificationList');
    const second = await fetchAgain<typeof first>(query);
    const selected = list.mock.calls.flatMap(([courseId, options]) => {
      const select = options?.attachments;
      return mockNotices.filter(
        n =>
          n.courseId === courseId &&
          typeof select === 'function' &&
          select({ ...n, attachmentName: n.attachment?.name } as never),
      );
    });
    expect(selected).toEqual([]);
    for (const n of withAttachment) {
      expect(second.find(f => f.id === n.id)!.attachment).toEqual(n.attachment);
    }
  });

  it('sees the same time written another way as unchanged', async () => {
    const query = noticesQuery(semesterId);
    const first = await queryClient.fetchQuery(query);
    expect(first.length).toBeGreaterThan(0);

    // the same moments in UTC instead of with the Beijing offset
    const inUtc = (time: string) => dayjs(time).toISOString();
    const getNotificationList = mockSource.getNotificationList;
    const list = jest
      .spyOn(mockSource, 'getNotificationList')
      .mockImplementation((async (
        ...args: Parameters<typeof getNotificationList>
      ) =>
        (await getNotificationList(...args)).map(n => ({
          ...n,
          publishTime: inUtc(n.publishTime),
        }))) as typeof getNotificationList);
    await fetchAgain<typeof first>(query);
    const selected = list.mock.calls.flatMap(([courseId, options]) => {
      const select = options?.attachments;
      return mockNotices.filter(
        n =>
          n.courseId === courseId &&
          typeof select === 'function' &&
          select({
            ...n,
            publishTime: inUtc(n.publishTime),
            attachmentName: n.attachment?.name,
          } as never),
      );
    });
    expect(selected).toEqual([]);
  });

  it("refreshing a course fetches every item's details again", async () => {
    const query = assignmentsQuery(semesterId);
    const assignments = await queryClient.fetchQuery(query);
    const courseId = assignments[0].courseId;
    queryClient.setQueryData(query.queryKey, old =>
      old!.map(a => ({ ...a, description: 'stale' })),
    );

    await refreshCourseAssignments(semesterId, courseId);

    const refreshed = queryClient.getQueryData(query.queryKey)!;
    for (const a of refreshed.filter(r => r.courseId === courseId)) {
      expect(a.description).toBe(
        mockAssignments.find(m => m.id === a.id)!.description,
      );
    }
  });
});

describe('fetching course by course', () => {
  it('keeps the cached items of a course that fails', async () => {
    const key = noticesQuery(semesterId).queryKey;
    const notices = await queryClient.fetchQuery(noticesQuery(semesterId));
    const failing = notices[0].courseId;
    const kept = notices.filter(n => n.courseId === failing);
    const getNotificationList = mockSource.getNotificationList;
    jest
      .spyOn(mockSource, 'getNotificationList')
      .mockImplementation(((id: string) =>
        id === failing
          ? Promise.reject(new Error('server error'))
          : getNotificationList(id)) as typeof getNotificationList);

    await expect(
      queryClient.fetchQuery({ ...noticesQuery(semesterId), staleTime: 0 }),
    ).rejects.toThrow(PartialRefreshError);

    const refetched = queryClient.getQueryData(key)!;
    expect(refetched.map(n => n.id).sort()).toEqual(
      notices.map(n => n.id).sort(),
    );
    expect(refetched.filter(n => n.courseId === failing)).toEqual(kept);
    expect(isNewestFirst(queryClient.getQueryData(key)!)).toBe(true);
  });

  it('says so when a course fails, and stays out of date until it comes back', async () => {
    const query = assignmentsQuery(semesterId);
    const key = query.queryKey;
    const before = await queryClient.fetchQuery(query);
    const failing = before[0];
    const other = before.find(a => a.courseId !== failing.courseId)!;
    const edit = (title: string) =>
      queryClient.setQueryData(
        key,
        old => old!.map(a => (a.id === other.id ? { ...a, title } : a)),
        { updatedAt: 1_000 },
      );
    edit('stale');
    const getHomeworkList = mockSource.getHomeworkList;
    const failure = { reason: FailReason.UNEXPECTED_STATUS };
    const list = jest
      .spyOn(mockSource, 'getHomeworkList')
      .mockImplementation(((id: string, options: HomeworkListOptions) =>
        id === failing.courseId
          ? Promise.reject(failure)
          : getHomeworkList(id, options)) as typeof getHomeworkList);
    const persist = jest.spyOn(queryPersister, 'persistQueryByKey');

    const observer = new QueryObserver(queryClient, query);
    const unsubscribe = observer.subscribe(() => {});
    const result = await observer.refetch({ cancelRefetch: false });

    expect(result.isError).toBe(true);
    expect(result.error).toBeInstanceOf(PartialRefreshError);
    expect(result.error?.cause).toBe(failure);
    expect(result.data!.find(a => a.id === other.id)!.title).toBe(other.title);
    expect(result.data!.find(a => a.id === failing.id)).toEqual(failing);
    expect(result.dataUpdatedAt).toBe(1_000);
    // What came back is on disk soon too.
    await saveChangedQueries();
    expect(persist).toHaveBeenCalledWith(key, queryClient);

    // Another screen that shows the list in the next minute doesn't fetch
    // every course again; one after that does.
    const mountAnother = async () => {
      list.mockClear();
      new QueryObserver(queryClient, query).subscribe(() => {})();
      await waitFor(() => expect(queryClient.isFetching()).toBe(0));
      return list.mock.calls.length;
    };
    expect(await mountAnother()).toBe(0);
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now + 60_000);
    expect(await mountAnother()).toBe(courseIds.size);
    clock.mockRestore();

    list.mockRestore();
    const again = await observer.refetch({ cancelRefetch: false });
    unsubscribe();
    expect(again.isError).toBe(false);
    expect(again.dataUpdatedAt).toBeGreaterThan(1_000);
  });

  it('fetches again on a mount only once it is out of date', async () => {
    const query = noticesQuery(semesterId);
    const notices = await queryClient.fetchQuery(query);
    const list = jest.spyOn(mockSource, 'getNotificationList');
    const mount = async () => {
      new QueryObserver(queryClient, query).subscribe(() => {})();
      await waitFor(() => expect(queryClient.isFetching()).toBe(0));
      return list.mock.calls.length;
    };
    expect(await mount()).toBe(0);
    queryClient.setQueryData(query.queryKey, notices, { updatedAt: 1_000 });
    expect(await mount()).toBe(courseIds.size);
  });

  it('fails when every course fails', async () => {
    await queryClient.fetchQuery(filesQuery(semesterId));
    jest
      .spyOn(mockSource, 'getFileList')
      .mockRejectedValue(new Error('server error'));
    await expect(
      queryClient.fetchQuery({ ...filesQuery(semesterId), staleTime: 0 }),
    ).rejects.toThrow('server error');
  });
  it('stops when aborted, leaving out the courses still running', async () => {
    const ids = [...courseIds];
    const slow = ids[0];
    const getFileList = mockSource.getFileList;
    jest
      .spyOn(mockSource, 'getFileList')
      .mockImplementation(((id: string, ...rest: unknown[]) =>
        id === slow
          ? new Promise(() => {})
          : (getFileList as (...args: unknown[]) => Promise<unknown>)(
              id,
              ...rest,
            )) as typeof getFileList);

    // On a fake clock the abort comes only when the stuck course is all
    // that's left, however slow the machine.
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 200);
    const run = contentLists.files.fetchCourses(semesterId, ids, {
      signal: stop.signal,
    });
    await jest.runAllTimersAsync();
    const { fetched, failed, stopped } = await run;

    expect(stopped).toBe(true);
    expect(fetched.has(slow)).toBe(false);
    expect(failed.size).toBe(0);
    expect(fetched.size).toBe(ids.length - 1);
  });

  it('leaves out courses that answer after the abort', async () => {
    const [late, lateFailing] = [...courseIds];
    let answer = () => {};
    let fail = () => {};
    jest.spyOn(mockSource, 'getFileList').mockImplementation(
      ((id: string) =>
        new Promise((resolve, reject) => {
          if (id === late) {
            answer = () => resolve([]);
          } else if (id === lateFailing) {
            fail = () => reject(new Error('server error'));
          }
        })) as typeof mockSource.getFileList,
    );

    const { fetched, failed } = await contentLists.files.fetchCourses(
      semesterId,
      [late, lateFailing],
      { signal: AbortSignal.timeout(50) },
    );
    answer();
    fail();
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(fetched.size).toBe(0);
    expect(failed.size).toBe(0);
  });
});

describe('a change to part of a list', () => {
  const fetchedAt = () =>
    queryClient.getQueryState(noticesQuery(semesterId).queryKey)?.dataUpdatedAt;

  // Otherwise the list would pass for just fetched: not refetched when shown,
  // and the last-updated time newer than its other courses are.
  it('keeps the list’s fetch time when one course is refreshed', async () => {
    const key = noticesQuery(semesterId).queryKey;
    const notices = await queryClient.fetchQuery(noticesQuery(semesterId));
    queryClient.setQueryData(key, notices, { updatedAt: 1_000 });

    await refreshCourseNotices(semesterId, notices[0].courseId);

    expect(fetchedAt()).toBe(1_000);
  });

  it('keeps the list’s fetch time when an item is marked read', async () => {
    resetUserData();
    setCurrentSemester(semesterId);
    const key = noticesQuery(semesterId).queryKey;
    const notices = await queryClient.fetchQuery(noticesQuery(semesterId));
    queryClient.setQueryData(key, notices, { updatedAt: 1_000 });

    markNoticeRead(notices.find(n => !n.hasRead)!.id);

    expect(fetchedAt()).toBe(1_000);
    await saveChangedQueries();
  });
});

describe('fetches under way when the account’s data is forgotten', () => {
  it('leaves a refreshed course out of the list', async () => {
    const refresh = refreshCourseNotices(semesterId, [...courseIds][0]);
    clearQueryCache();
    resetContentOverrides();
    await refresh;

    expect(
      queryClient.getQueryData(noticesQuery(semesterId).queryKey),
    ).toBeUndefined();
  });

  it('leaves the list out of the cache, with nothing for who asked', async () => {
    await queryClient.fetchQuery(buildCoursesQuery(semesterId));
    const landing: (() => void)[] = [];
    jest
      .spyOn(mockSource, 'getNotificationList')
      .mockImplementation(
        () => new Promise(resolve => landing.push(() => resolve([]))),
      );
    const query = noticesQuery(semesterId);
    const list = (query.queryFn as (context: object) => Promise<Notice[]>)({
      queryKey: query.queryKey,
    });
    await waitFor(() => expect(landing.length).toBeGreaterThan(0));
    resetContentOverrides();
    while (landing.length) {
      landing.splice(0).forEach(land => land());
      await new Promise(resolve => setTimeout(resolve, 0));
    }

    expect(await list).toEqual([]);
    expect(queryClient.getQueryData(query.queryKey)).toBeUndefined();
  });

  it("doesn't put off the next account's fetch for courses this one missed", async () => {
    const query = noticesQuery(semesterId);
    const notices = await queryClient.fetchQuery(query);
    const getNotificationList = mockSource.getNotificationList;
    const list = jest
      .spyOn(mockSource, 'getNotificationList')
      .mockImplementation(((id: string) =>
        id === notices[0].courseId
          ? Promise.reject(new Error('server error'))
          : getNotificationList(id)) as typeof getNotificationList);
    await expect(fetchAgain(query)).rejects.toThrow(PartialRefreshError);

    clearQueryCache();
    resetContentOverrides();
    list.mockClear();
    queryClient.setQueryData(query.queryKey, notices, { updatedAt: 1_000 });
    new QueryObserver(queryClient, query).subscribe(() => {})();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(list).toHaveBeenCalled();
  });

  it('brings back no courses', async () => {
    const run = contentLists.notices.fetchCourses(semesterId, [...courseIds]);
    resetContentOverrides();

    expect(await run).toMatchObject({ fetched: new Map(), stopped: true });
  });
});

describe('a list not cached yet', () => {
  it('starts it with a refreshed course', async () => {
    const courseId = [...courseIds][0];
    await refreshCourseNotices(semesterId, courseId);
    const notices = queryClient.getQueryData(
      noticesQuery(semesterId).queryKey,
    )!;
    expect(notices.length).toBeGreaterThan(0);
    expect(notices.every(n => n.courseId === courseId)).toBe(true);
  });

  it('keeps it due for a fetch when only some courses came back', async () => {
    const courseId = [...courseIds][0];
    await contentLists.files.putCourses(semesterId, {
      startedAt: Date.now(),
      fetched: new Map([[courseId, []]]),
      failed: new Map([['other', new Error('server error')]]),
      stopped: false,
    });
    expect(
      queryClient.getQueryState(filesQuery(semesterId).queryKey)?.dataUpdatedAt,
    ).toBe(0);
  });
});

describe('courses fetched apart from the list', () => {
  it("replace their own files, keep the other courses', and are saved by then", async () => {
    const files = await queryClient.fetchQuery(filesQuery(semesterId));
    const courseId = files[0].courseId;
    const others = files.filter(f => f.courseId !== courseId);
    expect(others.length).toBeGreaterThan(0);
    let saved = false;
    const persist = jest
      .spyOn(queryPersister, 'persistQueryByKey')
      .mockImplementation(async () => {
        await new Promise(resolve => setTimeout(resolve, 0));
        saved = true;
      });

    const items = (await contentLists.files.putCourses(semesterId, {
      startedAt: Date.now(),
      fetched: new Map([[courseId, []]]),
      failed: new Map(),
      stopped: false,
    }))!;

    expect(saved).toBe(true);
    expect(items.map(f => f.id).sort()).toEqual(others.map(f => f.id).sort());
    expect(queryClient.getQueryData(filesQuery(semesterId).queryKey)).toEqual(
      items,
    );
    persist.mockRestore();
  });
});

it('drops the items of a course the semester no longer lists', async () => {
  const notices = await queryClient.fetchQuery(noticesQuery(semesterId));
  const gone = notices[0].courseId;
  queryClient.setQueryData(buildCoursesQuery(semesterId).queryKey, old =>
    old!.filter(course => course.id !== gone),
  );
  const refetched = await queryClient.fetchQuery({
    ...noticesQuery(semesterId),
    staleTime: 0,
  });
  expect(refetched.map(n => n.id)).toEqual(
    notices.filter(n => n.courseId !== gone).map(n => n.id),
  );
});

describe('files', () => {
  it("lists the semester's files newest first and refreshes one course", async () => {
    const key = filesQuery(semesterId).queryKey;
    const files = await queryClient.fetchQuery(filesQuery(semesterId));
    const expected = mockFiles.filter(f => courseIds.has(f.courseId));
    expect(files.map(f => f.id).sort()).toEqual(expected.map(f => f.id).sort());
    const newestFirst = files.every(
      (f, i) =>
        i === 0 ||
        dayjs(files[i - 1].uploadTime).unix() >= dayjs(f.uploadTime).unix(),
    );
    expect(newestFirst).toBe(true);

    const courseId = files[0].courseId;
    queryClient.setQueryData(
      key,
      files.filter(f => f.courseId !== courseId),
    );
    await refreshCourseFiles(semesterId, courseId);
    expect(queryClient.getQueryData(key)).toEqual(files);
  });

  it('finds a file category by the cached files in it', async () => {
    await queryClient.fetchQuery(filesQuery(semesterId));
    const { category } = mockFiles.find(
      f => f.category && courseIds.has(f.courseId),
    )!;
    expect(getFileCategory(category!.id)).toEqual(category);
    expect(getFileCategory('gone')).toBeUndefined();
  });

  it('asks for the file favorites once for every course of a fetch', async () => {
    const getFavorites = jest.spyOn(mockSource, 'getFavorites');
    const getFileList = jest.spyOn(mockSource, 'getFileList');
    const files = await queryClient.fetchQuery(filesQuery(semesterId));

    expect(getFavorites).toHaveBeenCalledTimes(1);
    expect(getFavorites).toHaveBeenCalledWith({ type: ContentType.FILE });
    const favorites = await getFavorites.mock.results[0].value;
    expect(favorites.length).toBeGreaterThan(0);
    expect(getFileList).toHaveBeenCalledTimes(courseIds.size);
    for (const [, options] of getFileList.mock.calls) {
      expect(options).toEqual({ favorites });
    }
    expect(
      files
        .filter(f => f.isFavorite)
        .map(f => f.id)
        .sort(),
    ).toEqual(
      mockFiles
        .filter(
          f => courseIds.has(f.courseId) && mockFavorites.file.includes(f.id),
        )
        .map(f => f.id)
        .sort(),
    );
  });

  it('keeps every course as cached when the file favorites fail', async () => {
    const cached = await queryClient.fetchQuery(filesQuery(semesterId));
    jest
      .spyOn(mockSource, 'getFavorites')
      .mockRejectedValue(new Error('server error'));
    await expect(
      queryClient.fetchQuery({ ...filesQuery(semesterId), staleTime: 0 }),
    ).rejects.toThrow('server error');
    expect(queryClient.getQueryData(filesQuery(semesterId).queryKey)).toEqual(
      cached,
    );
  });

  it("refreshing one course asks for that course's favorites with its list", async () => {
    await queryClient.fetchQuery(filesQuery(semesterId));
    const getFavorites = jest.spyOn(mockSource, 'getFavorites');
    const getFileList = jest.spyOn(mockSource, 'getFileList');
    const [courseId] = courseIds;
    await refreshCourseFiles(semesterId, courseId);
    expect(getFavorites).not.toHaveBeenCalled();
    expect(getFileList).toHaveBeenCalledWith(courseId, { favorites: true });
  });
});

describe('marking items read', () => {
  beforeEach(() => {
    resetUserData();
    setCurrentSemester(semesterId);
  });

  it('marks a notice read in the cached list and saves it', async () => {
    const notices = await queryClient.fetchQuery(noticesQuery(semesterId));
    const unread = notices.find(n => !n.hasRead)!;
    const persist = jest.spyOn(queryPersister, 'persistQueryByKey');

    markNoticeRead(unread.id);
    // Another change right after shares the save.
    markNoticeRead(notices.find(n => n.id !== unread.id)!.id);
    expect(persist).not.toHaveBeenCalled();

    const after = queryClient.getQueryData(noticesQuery(semesterId).queryKey)!;
    expect(after.find(n => n.id === unread.id)?.hasRead).toBe(true);
    await saveChangedQueries();
    expect(persist).toHaveBeenCalledTimes(1);
    expect(persist).toHaveBeenCalledWith(
      noticesQuery(semesterId).queryKey,
      queryClient,
    );
    persist.mockRestore();
  });

  it('marks a file seen', async () => {
    const files = await queryClient.fetchQuery(filesQuery(semesterId));
    const file = files.find(f => f.isNew) ?? files[0];
    markFileSeen(file.id);
    const after = queryClient.getQueryData(filesQuery(semesterId).queryKey)!;
    expect(after.find(f => f.id === file.id)?.isNew).toBe(false);
  });

  it('keeps the change when a fetch already under way lands', async () => {
    const files = await queryClient.fetchQuery(filesQuery(semesterId));
    const file = files.find(f => f.isNew)!;
    setMockNetworkConfig({ latency: 'normal' });
    // On a fake clock the emulated server's delays take no real time, so a
    // slow machine can't run the test out of its timeout.
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });

    const refetch = queryClient.fetchQuery({
      ...filesQuery(semesterId),
      staleTime: 0,
    });
    markFileSeen(file.id);
    await jest.runAllTimersAsync();
    const fetched = await refetch;

    expect(fetched.find(f => f.id === file.id)?.isNew).toBe(false);
    const after = queryClient.getQueryData(filesQuery(semesterId).queryKey)!;
    expect(after.find(f => f.id === file.id)?.isNew).toBe(false);
  });

  it('does nothing for an item that is not cached', () => {
    markNoticeRead('missing');
    expect(
      queryClient.getQueryData(noticesQuery(semesterId).queryKey),
    ).toBeUndefined();
  });
});

describe('a detail screen left open', () => {
  it('keeps its item after the semester is switched', async () => {
    useAuthStore.setState({ loggedIn: true });
    setCurrentSemester(semesterId);
    const notices = await queryClient.fetchQuery(noticesQuery(semesterId));
    const id = notices[0].id;
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: queryClient }, children);
    const { result } = await renderHook(() => useNotice(id), { wrapper });
    expect(result.current?.id).toBe(id);

    await act(async () => {
      setCurrentSemester('2025-2026-2');
    });
    expect(result.current?.id).toBe(id);
  });

  it("finds an assignment's own semester, preferring the one shown", async () => {
    const earlier = '2025-2026-2';
    const assignments = await queryClient.fetchQuery(
      assignmentsQuery(semesterId),
    );
    const { id } = assignments[0];
    setCurrentSemester(earlier);
    expect(assignmentSemester(id)).toBe(semesterId);
    expect(assignmentSemester('not-cached')).toBeUndefined();
    // Also listed in the shown semester's list.
    queryClient.setQueryData(assignmentsQuery(earlier).queryKey, assignments);
    expect(assignmentSemester(id)).toBe(earlier);
    resetUserData();
  });
});

describe('a signal already aborted', () => {
  it('starts no course, and counts the run as stopped', async () => {
    const getFileList = jest.spyOn(mockSource, 'getFileList');
    const { fetched, failed, stopped } = await contentLists.files.fetchCourses(
      semesterId,
      [...courseIds],
      { signal: AbortSignal.abort() },
    );
    // The courses' turns come after the run has already returned.
    await new Promise<void>(resolve => setImmediate(() => resolve()));
    expect(getFileList).not.toHaveBeenCalled();
    expect(fetched.size + failed.size).toBe(0);
    expect(stopped).toBe(true);
  });
});

it('changes nothing in the cache before a semester is picked', async () => {
  resetUserData();
  queryClient.setQueryData(noticesQuery(semesterId).queryKey, [
    { id: 'n', hasRead: false } as Notice,
  ]);
  markNoticeRead('n');
  expect(
    queryClient.getQueryData(noticesQuery(semesterId).queryKey)?.[0].hasRead,
  ).toBe(false);
});

it("shows an item's favorite in the cached list", async () => {
  resetUserData();
  setCurrentSemester(semesterId);
  const files = await queryClient.fetchQuery(filesQuery(semesterId));
  showFavorite('files', files[0].id, true);
  expect(
    queryClient.getQueryData(filesQuery(semesterId).queryKey)![0].isFavorite,
  ).toBe(true);
});

describe('list hooks', () => {
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);

  beforeEach(() => {
    resetUserData();
    setCurrentSemester(semesterId);
    useAuthStore.setState({ loggedIn: true });
  });

  it('name each list after its items', async () => {
    const { result } = await renderHook(
      () => ({
        notices: useNotices().notices,
        assignments: useAssignments().assignments,
        files: useFiles().files,
      }),
      { wrapper },
    );
    await act(async () => {
      await queryClient.refetchQueries();
    });
    // React Query tells the hooks in a timer.
    await waitFor(() => {
      expect(result.current.notices.length).toBeGreaterThan(0);
      expect(result.current.assignments.length).toBeGreaterThan(0);
      expect(result.current.files.length).toBeGreaterThan(0);
    });
  });

  it('shows a read mark still waiting to be sent, on that notice only', async () => {
    const notices = await queryClient.fetchQuery(noticesQuery(semesterId));
    const [unread, other] = notices.filter(n => !n.hasRead);
    useUserDataStore.setState({
      pendingActions: [
        { kind: 'noticeRead', id: unread.id, url: '', queuedAt: 0, tries: 0 },
      ],
    });
    const { result } = await renderHook(() => useNotices().notices, {
      wrapper,
    });
    expect(result.current.find(n => n.id === unread.id)?.hasRead).toBe(true);
    expect(result.current.find(n => n.id === other.id)?.hasRead).toBe(false);
  });

  it("refreshes one course's notices", async () => {
    const notices = await queryClient.fetchQuery(noticesQuery(semesterId));
    const courseId = notices[0].courseId;
    queryClient.setQueryData(
      noticesQuery(semesterId).queryKey,
      notices.filter(n => n.courseId !== courseId),
    );
    const { result, unmount } = await renderHook(
      () => useRefreshCourseNotices(courseId),
      { wrapper },
    );
    await act(async () => {
      result.current.mutate();
    });
    await waitFor(() =>
      expect(
        queryClient
          .getQueryData(noticesQuery(semesterId).queryKey)!
          .some(n => n.courseId === courseId),
      ).toBe(true),
    );
    // A finished mutation keeps a timer to be collected, which clearing the
    // cache leaves running and which would keep Jest from exiting.
    await unmount();
    queryClient
      .getMutationCache()
      .getAll()
      .forEach(mutation => mutation.destroy());
  });

  describe('an open assignment', () => {
    const { queryKey } = assignmentsQuery(semesterId);
    const getCached = (id: string) =>
      queryClient.getQueryData(queryKey)!.find(a => a.id === id)!;
    const change = (id: string, fields: Partial<Assignment>) =>
      queryClient.setQueryData(queryKey, old =>
        old!.map(a => (a.id === id ? { ...a, ...fields } : a)),
      );
    /** The list as fetched, and an assignment with no answer yet. */
    const fetchList = async () => {
      const list = await queryClient.fetchQuery(assignmentsQuery(semesterId));
      return list.find(a => a.description && !a.answerContent)!;
    };
    /** What the screen does: shows the cached item and fetches its detail. */
    const openAssignment = (id: string) =>
      renderHook(
        () => {
          const assignment = useAssignment(id)!;
          return { assignment, missing: useAssignmentDetail(assignment) };
        },
        { wrapper },
      );

    it('shows and saves the answer and the edits its list entry says nothing of', async () => {
      const target = await fetchList();
      const detail = jest
        .spyOn(mockSource, 'getHomeworkDetail')
        .mockResolvedValue({
          description: 'edited',
          answerContent: 'the answer',
        });
      // The list alone keeps the old detail.
      await fetchAgain(assignmentsQuery(semesterId));
      expect(getCached(target.id).answerContent).toBeUndefined();
      expect(detail).not.toHaveBeenCalled();

      const updatedAt = queryClient.getQueryState(queryKey)!.dataUpdatedAt;
      const { result } = await openAssignment(target.id);
      await waitFor(() =>
        expect(result.current.assignment).toMatchObject({
          title: target.title,
          description: 'edited',
          answerContent: 'the answer',
        }),
      );
      // What the server no longer has is gone.
      expect(result.current.assignment.attachment).toBeUndefined();
      expect(detail).toHaveBeenCalledTimes(1);
      expect(detail).toHaveBeenCalledWith(
        expect.objectContaining({ url: target.url, baseId: target.baseId }),
      );
      expect(queryClient.getQueryState(queryKey)!.dataUpdatedAt).toBe(
        updatedAt,
      );

      await saveChangedQueries();
      queryClient.clear();
      await queryPersister.restoreQueries(queryClient);
      expect(getCached(target.id).answerContent).toBe('the answer');
      // Only the list is saved, not the detail a second time.
      expect(
        queryClient.getQueriesData({ queryKey: ['assignmentDetail'] }),
      ).toEqual([]);
    });

    it('leaves the list as it is when the detail has not changed', async () => {
      const target = await fetchList();
      const list = queryClient.getQueryData(queryKey);
      const updates = queryClient.getQueryState(queryKey)!.dataUpdateCount;
      const detail = jest.spyOn(mockSource, 'getHomeworkDetail');
      await openAssignment(target.id);
      await act(async () => {
        await detail.mock.results[0].value;
      });
      expect(queryClient.getQueryData(queryKey)).toBe(list);
      expect(queryClient.getQueryState(queryKey)!.dataUpdateCount).toBe(
        updates,
      );
    });

    it('keeps showing the cached detail when the fetch fails', async () => {
      const target = await fetchList();
      const detail = jest
        .spyOn(mockSource, 'getHomeworkDetail')
        .mockRejectedValue({ reason: FailReason.NETWORK_ERROR });
      const { result } = await openAssignment(target.id);
      await waitFor(() => expect(detail).toHaveBeenCalled());
      expect(result.current).toEqual({
        assignment: target,
        missing: undefined,
      });
    });

    it('is not put back by a list fetch that was already under way', async () => {
      const target = await fetchList();
      let land = () => {};
      const landing = new Promise<void>(resolve => {
        land = resolve;
      });
      const getList = mockSource.getHomeworkList;
      jest.spyOn(mockSource, 'getHomeworkList').mockImplementation((async (
        ...args: Parameters<typeof getList>
      ) => {
        const list = await getList(...args);
        await landing;
        return list;
      }) as typeof getList);
      const listFetch = fetchAgain(assignmentsQuery(semesterId));

      jest
        .spyOn(mockSource, 'getHomeworkDetail')
        .mockResolvedValue({ answerContent: 'the answer' });
      const { result } = await openAssignment(target.id);
      await waitFor(() =>
        expect(result.current.assignment.answerContent).toBe('the answer'),
      );
      await act(async () => {
        land();
        await listFetch;
      });
      expect(getCached(target.id).answerContent).toBe('the answer');
    });

    it('gives way to what later fetches bring, and stays with its account', async () => {
      const target = await fetchList();
      jest
        .spyOn(mockSource, 'getHomeworkDetail')
        .mockResolvedValue({ answerContent: 'the answer' });
      const { result, unmount } = await openAssignment(target.id);
      await waitFor(() =>
        expect(result.current.assignment.answerContent).toBe('the answer'),
      );
      await unmount();

      // A refresh that starts after the detail landed says there is none.
      const now = Date.now();
      const clock = jest.spyOn(Date, 'now').mockReturnValue(now + 1);
      await act(() => refreshCourseAssignments(semesterId, target.courseId));
      expect(getCached(target.id).answerContent).toBeUndefined();

      // Another account's fetch, by a clock set back.
      clock.mockReturnValue(now - 60_000);
      clearQueryCache();
      resetContentOverrides();
      await fetchAgain(assignmentsQuery(semesterId));
      expect(getCached(target.id).answerContent).toBeUndefined();
    });

    it('says a detail never fetched is loading, then shows it', async () => {
      const target = await fetchList();
      change(target.id, {
        description: undefined,
        attachment: undefined,
        submittedContent: undefined,
        submittedAttachment: undefined,
        gradeAttachment: undefined,
        answerAttachment: undefined,
        detailError: { reason: FailReason.REQUEST_TIMEOUT },
      });
      let answer = () => {};
      const detail = jest
        .spyOn(mockSource, 'getHomeworkDetail')
        .mockImplementation(
          () =>
            new Promise((resolve, reject) => {
              answer = () =>
                detail.mock.calls.length === 1
                  ? reject({ reason: FailReason.REQUEST_TIMEOUT })
                  : resolve({});
            }),
        );
      const { result } = await openAssignment(target.id);
      expect(result.current.missing).toBe('loading');
      await act(async () => answer());
      await waitFor(() => expect(result.current.missing).toBe('failed'));

      // Fetched again: the assignment turns out to have no description.
      await act(async () => {
        void queryClient.refetchQueries({ queryKey: ['assignmentDetail'] });
      });
      await waitFor(() => expect(result.current.missing).toBe('loading'));
      expect(detail).toHaveBeenCalledTimes(2);
      await act(async () => answer());
      await waitFor(() => expect(result.current.missing).toBeUndefined());
      expect(result.current.assignment.detailError).toBeUndefined();
    });

    it('updates an assignment of another semester than the one shown', async () => {
      const target = await fetchList();
      jest
        .spyOn(mockSource, 'getHomeworkDetail')
        .mockResolvedValue({ answerContent: 'the answer' });
      setCurrentSemester('another');
      queryClient.setQueryData(assignmentsQuery('another').queryKey, []);
      await openAssignment(target.id);
      await waitFor(() =>
        expect(getCached(target.id).answerContent).toBe('the answer'),
      );
    });

    it('waits for the login, and for the id a list cached by an older version lacks', async () => {
      const target = await fetchList();
      const detail = jest.spyOn(mockSource, 'getHomeworkDetail');
      change(target.id, { baseId: undefined });
      const { result } = await openAssignment(target.id);
      expect(detail).not.toHaveBeenCalled();
      expect(result.current.assignment.description).toBe(target.description);

      await act(async () => {
        useAuthStore.setState({ loggedIn: false });
      });
      await act(async () => {
        change(target.id, { baseId: target.baseId });
      });
      expect(detail).not.toHaveBeenCalled();
      await act(async () => {
        useAuthStore.setState({ loggedIn: true });
      });
      expect(detail).toHaveBeenCalledTimes(1);
    });
  });

  it("fetches an excellent homework's attachments unless listed with them", async () => {
    const homework = mockAssignments
      .flatMap(a => a.excellentHomeworkList ?? [])
      .find(h => h.attachment || h.gradeAttachment || h.submittedAttachment)!;
    const bare = {
      ...homework,
      attachment: undefined,
      gradeAttachment: undefined,
      submittedAttachment: undefined,
    };
    const detail = jest.spyOn(mockSource, 'getExcellentHomeworkDetail');

    const listed = {
      ...bare,
      gradeAttachment: homework.gradeAttachment ?? { id: 'g' },
    };
    const { result: shown } = await renderHook(
      () => useExcellentHomeworkDetail(listed as never),
      { wrapper },
    );
    expect(shown.current).toBe(listed);
    expect(detail).not.toHaveBeenCalled();

    const { result } = await renderHook(
      () => useExcellentHomeworkDetail(bare as never),
      { wrapper },
    );
    await act(async () => {
      await queryClient.refetchQueries();
    });
    expect(detail).toHaveBeenCalledWith(bare);
    expect(result.current).toMatchObject({ id: homework.id });
  });
});
