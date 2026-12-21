import { useMemo } from 'react';
import { queryOptions, useIsFetching, useQuery } from '@tanstack/react-query';
import { Language } from '@robertying/thu-learn-lib';
import { queryClient } from 'data/queryClient';
import { dataSource } from 'data/source';
import { useLoggedIn, useLoggingIn } from 'data/auth';
import { Course, User } from 'data/types/state';
import { useCurrentSemester } from 'data/userData';
import { isLocaleChinese } from 'helpers/i18n';
import { getLocalizedCourseName } from 'data/courseNames';
import { queryKeys } from 'data/queryKeys';

/** Asks for names in the app's language; the answer doesn't matter. */
const setLanguage = async () => {
  const lang = isLocaleChinese() ? Language.ZH : Language.EN;
  try {
    await dataSource.setLanguage(lang);
  } catch {}
  return lang;
};

export const semestersQuery = queryOptions({
  queryKey: queryKeys.semesters,
  queryFn: async () => (await dataSource.getSemesterIdList()).sort().reverse(),
});

/** A semester with its first and last day. */
export interface SemesterDates {
  id: string;
  /** As the server gives it, e.g. 2026-09-14; may be empty. */
  startDate: string;
  endDate: string;
}

/**
 * The school's current semester, which may not be the one being shown, with
 * its first and last day. One query for the semester check at launch, the
 * semester list and the timetable's teaching weeks.
 */
export const schoolSemesterQuery = queryOptions({
  queryKey: queryKeys.schoolSemester,
  queryFn: async (): Promise<SemesterDates> => {
    const { id, startDate, endDate } = await dataSource.getCurrentSemester();
    return { id, startDate, endDate };
  },
});

/** Picks the id out of `schoolSemesterQuery`'s data. */
export const selectSemesterId = (semester: SemesterDates) => semester.id;

export const userQuery = queryOptions({
  queryKey: queryKeys.user,
  queryFn: async (): Promise<User> => {
    await setLanguage();
    const user = await dataSource.getUserInfo();
    return {
      name: user?.name ?? null,
      // The server marks untranslated departments in English mode
      // oxlint-disable-next-line learnx/no-han-outside-translations --server text
      department: user?.department?.replace('(未译)', '') ?? null,
    };
  },
});

export const buildCoursesQuery = (semesterId: string) =>
  queryOptions({
    queryKey: queryKeys.courses(semesterId),
    // Courses rarely change during a term, and each fetch also asks for every
    // course's time and location; pull to refresh on Courses still refetches.
    staleTime: 24 * 60 * 60 * 1000,
    queryFn: async (): Promise<Course[]> => {
      const lang = await setLanguage();
      // Course sharing and the timetable use each course's time and location.
      const results = await dataSource.getCourseList(semesterId, {
        lang,
        timeAndLocation: true,
      });
      return results
        .map(course => ({
          ...course,
          // In the app's language even when asking for it failed.
          name: getLocalizedCourseName(course),
          semesterId,
        }))
        .sort((a, b) => a.id.localeCompare(b.id));
    },
  });

/**
 * Whether a list with nothing to show yet is on its way: it's being fetched,
 * or it will be once the login under way is done or the semester being shown
 * is known. Lists show a spinner meanwhile, not their empty state.
 */
export const useFirstLoad = ({
  isPending,
  isFetching,
}: {
  isPending: boolean;
  isFetching: boolean;
}) => {
  const loggingIn = useLoggingIn();
  const semesterId = useCurrentSemester();
  const semesterFetching =
    useIsFetching({ queryKey: queryKeys.schoolSemester }, queryClient) > 0;
  return (
    isPending && (isFetching || loggingIn || (!semesterId && semesterFetching))
  );
};

const noCourses: Course[] = [];

/** The courses of the semester being shown. */
export const useCourses = () => {
  const loggedIn = useLoggedIn();
  const semesterId = useCurrentSemester();
  const query = useQuery({
    ...buildCoursesQuery(semesterId ?? ''),
    enabled: loggedIn && !!semesterId,
  });
  return { ...query, courses: query.data ?? noCourses };
};

/**
 * Ids of the semester's courses, sorted. A new array only when the set
 * changes, so effects can depend on it (memoized on purpose: the compiler's
 * memoization isn't a guarantee).
 */
export const useCourseIds = () => {
  const { courses } = useCourses();
  const key = courses
    .map(course => course.id)
    .sort()
    .join(',');
  return useMemo(() => (key ? key.split(',') : []), [key]);
};

export const useCourse = (courseId: string) =>
  useCourses().courses.find(course => course.id === courseId);

/** Every course fetched so far, of any semester. */
export const getCachedCourses = () =>
  queryClient
    .getQueriesData<Course[]>({ queryKey: queryKeys.coursesAll })
    .flatMap(([, courses]) => courses ?? []);

/** The name and teacher shown next to a course's notices, assignments, files. */
export const getCourseNames = (courseId: string) => {
  const course = getCachedCourses().find(c => c.id === courseId);
  return {
    courseName: course?.name ?? '',
    courseTeacherName: course?.teacherName ?? '',
  };
};
