import { createElement, type ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { FailReason } from '@robertying/thu-learn-lib';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useAuthStore } from 'data/auth';
import { buildCoursesQuery, schoolSemesterQuery } from 'data/queries';
import { clearQueryCache, queryClient } from 'data/queryClient';
import dayjs from 'dayjs';
import {
  buildCalendarWeekQuery,
  fetchCalendarRange,
  getCachedWeekSessions,
  useWeekSchedule,
  getWeekSessions,
} from 'data/schedule';
import { resetSettings, setSetting } from 'data/settings';
import { dataSource } from 'data/source';
import type { Course } from 'data/types/state';
import { resetUserData, setCourseHidden } from 'data/userData';
import type { CalendarClass } from 'helpers/schedule';

jest.mock('data/source', () => ({
  dataSource: { getCalendar: jest.fn(), getCurrentSemester: jest.fn() },
}));

const getCalendar = jest.mocked(dataSource.getCalendar);

const course = (id: string, name: string, times: string[]): Course => ({
  id,
  name,
  chineseName: name,
  englishName: name,
  teacherName: '',
  teacherNumber: '',
  courseNumber: '',
  courseIndex: 0,
  timeAndLocation: times,
  semesterId: '2026-2027-1',
});

const courses = [
  course('calc', '微积分', ['星期一第2节(全周)，六教6A414']),
  course('phys', '物理', ['星期三第3节(全周)，四教4101']),
];

// Mondays: the term's first day and its third week.
const termStart = '2026-09-14';
const week3 = '2026-09-28';

/** A class on `date` (YYYY-MM-DD). */
const day = (date: string): CalendarClass => ({
  courseName: '物理',
  location: '四教4102',
  start: `${date}T13:30:00+08:00`,
  end: `${date}T15:05:00+08:00`,
});

const calendar: CalendarClass[] = [
  {
    courseName: '物理',
    location: '四教4102',
    start: '2026-09-30T13:30:00+08:00',
    end: '2026-09-30T15:05:00+08:00',
  },
];

describe('getWeekSessions', () => {
  const base = {
    courses,
    startDate: termStart,
    weekStart: week3,
    hiddenCourses: [],
  };

  it("prefers the registrar's calendar over the courses' times", () => {
    const { sessions, source } = getWeekSessions({ ...base, calendar });
    expect(source).toBe('calendar');
    expect(sessions).toEqual([
      expect.objectContaining({ courseId: 'phys', location: '四教4102' }),
    ]);
  });

  it("works the week out from the courses' times without a calendar", () => {
    const { sessions, source } = getWeekSessions({
      ...base,
      calendar: undefined,
    });
    expect(source).toBe('courses');
    expect(sessions.map(s => s.courseId)).toEqual(['calc', 'phys']);
  });

  it('has nothing to go on without courses or the first day', () => {
    expect(
      getWeekSessions({ ...base, calendar: undefined, courses: [] }),
    ).toEqual({ sessions: [], source: 'none' });
    expect(
      getWeekSessions({ ...base, calendar: undefined, startDate: '' }),
    ).toEqual({ sessions: [], source: 'none' });
  });

  it('leaves hidden courses out, keeping classes of unknown courses', () => {
    const unmatched = { ...calendar[0], courseName: 'Seminar' };
    const { sessions } = getWeekSessions({
      ...base,
      calendar: [...calendar, unmatched],
      hiddenCourses: ['phys'],
    });
    expect(sessions).toEqual([
      expect.objectContaining({ courseName: 'Seminar', courseId: undefined }),
    ]);
  });

  it('keeps the classes of the courses that are not hidden', () => {
    const { sessions } = getWeekSessions({
      ...base,
      calendar,
      hiddenCourses: ['calc'],
    });
    expect(sessions.map(s => s.courseId)).toEqual(['phys']);
  });
});

describe('buildCalendarWeekQuery', () => {
  beforeEach(() => {
    clearQueryCache();
  });

  it('asks for the Monday-to-Sunday range and keeps the class fields', async () => {
    getCalendar.mockResolvedValue({
      events: calendar.map(c => ({ ...c, extra: 'dropped' })),
      failedRanges: [],
    } as never);
    const classes = await queryClient.fetchQuery(
      buildCalendarWeekQuery(week3, true),
    );
    expect(getCalendar).toHaveBeenCalledWith('20260928', '20261004', {
      graduate: true,
    });
    expect(classes).toEqual(calendar);
  });

  it('forgets the saved weeks that are over as a week arrives, of either timetable', async () => {
    // Wednesday of the week of Sep 21, in Beijing.
    jest
      .spyOn(Date, 'now')
      .mockReturnValue(Date.parse('2026-09-23T07:00:00+08:00'));
    const saved = (monday: string, graduate = false) =>
      queryClient.getQueryData(
        buildCalendarWeekQuery(monday, graduate).queryKey,
      );
    for (const [monday, graduate] of [
      ['2026-09-07', false],
      ['2026-09-14', true],
      ['2026-09-21', false],
      ['2026-09-21', true],
    ] as const) {
      queryClient.setQueryData(
        buildCalendarWeekQuery(monday, graduate).queryKey,
        [day(monday)],
      );
    }
    getCalendar.mockResolvedValue({ events: [], failedRanges: [] } as never);

    await queryClient.fetchQuery(buildCalendarWeekQuery('2026-09-28', false));

    expect(saved('2026-09-07')).toBeUndefined();
    expect(saved('2026-09-14', true)).toBeUndefined();
    expect(saved('2026-09-21')).toEqual([day('2026-09-21')]);
    expect(saved('2026-09-21', true)).toEqual([day('2026-09-21')]);
    expect(saved('2026-09-28')).toEqual([]);
  });

  it('keeps the saved weeks when a week fails', async () => {
    jest
      .spyOn(Date, 'now')
      .mockReturnValue(Date.parse('2026-09-23T07:00:00+08:00'));
    queryClient.setQueryData(
      buildCalendarWeekQuery('2026-09-14', false).queryKey,
      [day('2026-09-14')],
    );
    getCalendar.mockResolvedValue({
      events: [],
      failedRanges: [['20260928', '20261004']],
    } as never);

    await expect(
      queryClient.fetchQuery({
        ...buildCalendarWeekQuery('2026-09-28', false),
        retry: false,
      }),
    ).rejects.toThrow('Calendar unavailable for 20260928–20261004');
    expect(
      queryClient.getQueryData(
        buildCalendarWeekQuery('2026-09-14', false).queryKey,
      ),
    ).toEqual([day('2026-09-14')]);
  });

  it('fails a week the registrar could not list, never counting it as empty', async () => {
    getCalendar.mockResolvedValue({
      events: [],
      failedRanges: [['20260928', '20261004']],
    } as never);
    await expect(
      queryClient.fetchQuery({
        ...buildCalendarWeekQuery(week3, false),
        retry: 0,
      }),
    ).rejects.toThrow('Calendar unavailable for 20260928–20261004');
  });

  it('retries once, and not while offline', () => {
    const { retry, retryDelay } = buildCalendarWeekQuery(week3, false);
    const retryFn = retry as (failures: number, error: unknown) => boolean;
    const delay = retryDelay as (attempt: number) => number;
    expect(retryFn(0, new Error('500'))).toBe(true);
    expect(retryFn(1, new Error('500'))).toBe(true);
    expect(retryFn(2, new Error('500'))).toBe(false);
    expect(
      retryFn(0, {
        reason: FailReason.NETWORK_ERROR,
        extra: new TypeError('Network request failed'),
      }),
    ).toBe(false);
    expect([0, 1, 3, 10].map(delay)).toEqual([1000, 2000, 8000, 10000]);
  });

  it('keys weeks by graduate or undergraduate', () => {
    expect(buildCalendarWeekQuery(week3, true).queryKey).toEqual([
      'calendar',
      week3,
      'graduate',
    ]);
    expect(buildCalendarWeekQuery(week3, false).queryKey).toEqual([
      'calendar',
      week3,
      'undergraduate',
    ]);
  });
});

describe('fetchCalendarRange', () => {
  const offline = {
    reason: FailReason.NETWORK_ERROR,
    extra: new TypeError('Network request failed'),
  };

  beforeEach(() => {
    // The ranges below start in the week under way.
    jest
      .spyOn(Date, 'now')
      .mockReturnValue(Date.parse('2026-09-14T07:00:00+08:00'));
    clearQueryCache();
    getCalendar.mockReset();
  });

  it('fetches each week once, reuses saved weeks and keeps the days asked for', async () => {
    queryClient.setQueryData(
      buildCalendarWeekQuery('2026-09-21', false).queryKey,
      [day('2026-09-23')],
    );
    getCalendar.mockImplementation(
      async start =>
        ({
          events: [
            day(`${start.slice(0, 4)}-${start.slice(4, 6)}-${start.slice(6)}`),
          ],
          failedRanges: [],
        }) as never,
    );

    const { classes, failedRanges } = await fetchCalendarRange(
      dayjs('2026-09-16'),
      dayjs('2026-09-28'),
      false,
    );

    // Weeks of Sep 14 and Sep 28 fetched; Sep 21 came from the cache.
    expect(getCalendar.mock.calls.map(([start]) => start)).toEqual([
      '20260914',
      '20260928',
    ]);
    // Sep 14 is before the range and is left out.
    expect(classes.map(c => c.start.slice(0, 10))).toEqual([
      '2026-09-23',
      '2026-09-28',
    ]);
    expect(failedRanges).toEqual([]);
  });

  it('keeps a class on the first day asked for', async () => {
    getCalendar.mockResolvedValue({
      events: [day('2026-09-15'), day('2026-09-16'), day('2026-09-17')],
      failedRanges: [],
    } as never);
    const { classes } = await fetchCalendarRange(
      dayjs('2026-09-16'),
      dayjs('2026-09-16'),
      false,
    );
    expect(classes.map(c => c.start.slice(0, 10))).toEqual(['2026-09-16']);
  });

  it('lists the days of a failed week, within the range', async () => {
    getCalendar.mockRejectedValueOnce(offline).mockResolvedValueOnce({
      events: [day('2026-09-23')],
      failedRanges: [],
    } as never);

    const result = await fetchCalendarRange(
      dayjs('2026-09-16'),
      dayjs('2026-09-23'),
      false,
    );

    expect(result).toEqual({
      classes: [day('2026-09-23')],
      failedRanges: [{ startDate: '20260916', endDate: '20260920' }],
    });
  });

  it('asks again for a saved week when fresh, and ends a failed week at the range', async () => {
    queryClient.setQueryData(
      buildCalendarWeekQuery('2026-09-14', false).queryKey,
      [day('2026-09-15')],
    );
    getCalendar
      .mockResolvedValueOnce({
        events: [day('2026-09-16')],
        failedRanges: [],
      } as never)
      .mockRejectedValueOnce(offline);

    const result = await fetchCalendarRange(
      dayjs('2026-09-14'),
      dayjs('2026-09-23'),
      false,
      { fresh: true },
    );

    expect(getCalendar.mock.calls.map(([start]) => start)).toEqual([
      '20260914',
      '20260921',
    ]);
    expect(result).toEqual({
      classes: [day('2026-09-16')],
      failedRanges: [{ startDate: '20260921', endDate: '20260923' }],
    });
  });

  it('rejects when every week failed', async () => {
    getCalendar.mockRejectedValue(offline);
    await expect(
      fetchCalendarRange(dayjs('2026-09-14'), dayjs('2026-09-27'), true),
    ).rejects.toBe(offline);
  });
});

describe('getCachedWeekSessions', () => {
  beforeEach(() => {
    clearQueryCache();
    resetSettings();
    resetUserData();
  });

  it('has nothing before anything is cached', () => {
    expect(getCachedWeekSessions('2026-09-30')).toEqual({
      sessions: [],
      source: 'none',
    });
  });

  it('works from the cached courses, then the cached calendar of the setting', () => {
    queryClient.setQueryData(schoolSemesterQuery.queryKey, {
      id: '2026-2027-1',
      startDate: termStart,
      endDate: '2027-01-17',
    });
    queryClient.setQueryData(
      buildCoursesQuery('2026-2027-1').queryKey,
      courses,
    );
    // Any day of the week finds its Monday.
    expect(getCachedWeekSessions('2026-10-03').source).toBe('courses');

    queryClient.setQueryData(
      buildCalendarWeekQuery(week3, true).queryKey,
      calendar,
    );
    expect(getCachedWeekSessions('2026-10-03').source).toBe('courses');
    setSetting('graduate', true);
    expect(getCachedWeekSessions('2026-10-03').source).toBe('calendar');

    setCourseHidden('phys', true);
    expect(getCachedWeekSessions('2026-10-03').sessions).toEqual([]);
  });
});

describe('useWeekSchedule', () => {
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
  const semester = {
    id: '2026-2027-1',
    startDate: termStart,
    endDate: '2027-01-17',
  };

  beforeEach(() => {
    clearQueryCache();
    resetSettings();
    resetUserData();
  });
  afterEach(() => act(() => useAuthStore.setState({ loggedIn: false })));

  it('asks for nothing while logged out, and has no teaching week', async () => {
    const { result } = await renderHook(() => useWeekSchedule('2026-09-30'), {
      wrapper,
    });
    expect(result.current).toMatchObject({
      sessions: [],
      source: 'none',
      week: null,
      fetching: false,
      failed: false,
    });
    expect(getCalendar).not.toHaveBeenCalled();
  });

  it("shows the week's calendar with its teaching week, and refreshes it", async () => {
    useAuthStore.setState({ loggedIn: true });
    queryClient.setQueryData(schoolSemesterQuery.queryKey, semester);
    queryClient.setQueryData(buildCoursesQuery(semester.id).queryKey, courses);
    getCalendar.mockResolvedValue({
      events: calendar,
      failedRanges: [],
    } as never);
    jest
      .mocked(dataSource.getCurrentSemester)
      .mockResolvedValue(semester as never);

    const { result } = await renderHook(() => useWeekSchedule('2026-09-30'), {
      wrapper,
    });
    await waitFor(() => expect(result.current.source).toBe('calendar'));
    expect(result.current.week).toBe(3);
    expect(result.current.sessions).toHaveLength(1);
    expect(result.current.updatedAt).toBeGreaterThan(0);

    let refreshed: { isError: boolean } | undefined;
    await act(async () => {
      refreshed = await result.current.refetch();
    });
    expect(refreshed).toEqual({ isError: false });
    expect(getCalendar).toHaveBeenCalledTimes(2);
  });

  it('works the week out from the courses when the calendar fails', async () => {
    useAuthStore.setState({ loggedIn: true });
    queryClient.setQueryData(schoolSemesterQuery.queryKey, semester);
    queryClient.setQueryData(buildCoursesQuery(semester.id).queryKey, courses);
    getCalendar.mockRejectedValue(new Error('500'));
    jest.useFakeTimers();

    const { result } = await renderHook(() => useWeekSchedule('2026-09-30'), {
      wrapper,
    });
    // Past its retries
    await act(() => jest.advanceTimersByTimeAsync(10 * 1000));
    jest.useRealTimers();
    expect(result.current.failed).toBe(true);
    expect(result.current.source).toBe('courses');
    expect(result.current.sessions).toHaveLength(2);
  });
});
