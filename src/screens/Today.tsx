import { useLayoutEffect } from 'react';
import { useIsFocused } from '@react-navigation/native';
import dayjs from 'dayjs';
import ItemRow from 'components/ItemRow';
import {
  Form,
  FormEmpty,
  FormLink,
  FormScreen,
  FormSection,
} from 'components/Form';
import { SyncStatusSection, useSyncStatus } from 'components/SyncStatus';
import { useAssignments, useFiles, useNotices } from 'data/content';
import { useCourse } from 'data/queries';
import { getSettings, setSetting } from 'data/settings';
import { useWeekSchedule } from 'data/schedule';
import { useUserData } from 'data/userData';
import { Assignment } from 'data/types/state';
import {
  formatDeadline,
  deadlineTone,
  getDeadlineUrgency,
  isDueSoon,
} from 'helpers/assignments';
import {
  formatDate,
  formatRelativeTime,
  t,
  tCount,
  formatTimeAgo,
} from 'helpers/i18n';
import {
  ClassSession,
  formatClassDetails,
  findCurrentAndNext,
  getSessionsOn,
} from 'helpers/schedule';
import { formatBeijingDate, showsBeijingTime } from 'helpers/serverTime';
import { isShownBy } from 'helpers/shown';
import useFirstListDrawn from 'hooks/useFirstListDrawn';
import useDetailNavigator, {
  isSameDetailRoot,
  useDetailRoot,
  useShowDetail,
} from 'hooks/useDetailNavigator';
import useItemStepping from 'hooks/useItemStepping';
import usePendingTarget from 'hooks/usePendingTarget';
import { useWindowRestoration, useWindowTitle } from 'hooks/useWindow';
import { useMinute } from 'hooks/useClock';
import usePullToRefresh from 'hooks/usePullToRefresh';
import useRefreshCommand from 'hooks/useRefreshCommand';
import useSettingsBadge from 'hooks/useSettingsBadge';
import { debugTitle, getTitleOptions } from 'navigation/options';
import useHeaderButtons from 'hooks/useHeaderButtons';
import { settingsTab } from 'navigation/layout';
import {
  DetailStackParams,
  MainStackScreenProps,
  TodayStackParams,
} from 'navigation/types';

type Props = MainStackScreenProps<TodayStackParams, 'Today'>;

const Today: React.FC<Props> = ({ navigation }) => {
  const show = useShowDetail(navigation);
  const now = useMinute();
  // The Schedule a Jump List task asked for (Electron).
  usePendingTarget('schedule', () => show('Schedule'));
  // The window comes back to Today after an over-the-air update reloads the
  // JS, and after the system ended the app in the background.
  useWindowRestoration({ type: 'today' });

  // The timetable follows Beijing days, also on a phone in another time zone.
  const schedule = useWeekSchedule(formatBeijingDate(now));
  const classes = getSessionsOn(schedule.sessions, now);
  const { current, next } = findCurrentAndNext(classes, now);

  const hiddenIds = useUserData(data => data.hiddenCourses);
  const archived = useUserData(data => data.archived);
  const filterVisible = <T extends { id: string; courseId: string }>(
    items: T[],
    archivedIds: string[],
  ) => items.filter(isShownBy(hiddenIds, archivedIds));

  const assignmentsQuery = useAssignments();
  const noticesQuery = useNotices();
  const filesQuery = useFiles();

  const dueSoon = filterVisible(
    assignmentsQuery.assignments,
    archived.assignment,
  )
    .filter(a => !a.submitted && isDueSoon(a.deadline, now))
    .sort((a, b) => dayjs(a.deadline).diff(b.deadline));
  const unreadNotices = filterVisible(
    noticesQuery.notices,
    archived.notice,
  ).filter(n => !n.hasRead).length;
  const newFiles = filterVisible(filesQuery.files, archived.file).filter(
    f => f.isNew,
  ).length;

  const settingsBadge = useSettingsBadge();
  const syncShown = !!useSyncStatus();

  const handleRefresh = async () => {
    const results = await Promise.all([
      schedule.refetch(),
      assignmentsQuery.refetch({ cancelRefetch: false }),
      noticesQuery.refetch({ cancelRefetch: false }),
      filesQuery.refetch({ cancelRefetch: false }),
    ]);
    return { isError: results.some(r => r.isError) };
  };
  const pullToRefresh = usePullToRefresh(handleRefresh);

  const openCourse = (courseId: string) =>
    show('CourseDetail', { id: courseId });
  const openAssignment = (assignment: Assignment) =>
    show('AssignmentDetail', { id: assignment.id });
  // The rows count the unread ones, so their tab opens on its Unread filter,
  // which then stays, as when picked from the tab's own filter menu.
  const showUnread = (type: 'notice' | 'file') =>
    setSetting('tabFilterSelections', {
      ...getSettings().tabFilterSelections,
      [type]: 'unread',
    });
  // Back to the tab's list, past an item left open on top of it (`pop`),
  // rather than a second list pushed over that item.
  const openUnreadNotices = () => {
    showUnread('notice');
    navigation.navigate('MainTab', {
      screen: 'NoticeStack',
      params: { screen: 'Notices', pop: true },
    });
  };
  const openNewFiles = () => {
    showUnread('file');
    navigation.navigate('MainTab', {
      screen: 'FileStack',
      params: { screen: 'Files', pop: true },
    });
  };
  const getPressHandler = (session: ClassSession) =>
    session.courseId ? () => openCourse(session.courseId!) : undefined;

  // Next Item and Previous Item step through the rows that open beside
  // Today, in their order: the classes' courses, Schedule, what's due.
  const detailRows = [
    ...[...current, ...next].flatMap(session =>
      session.courseId
        ? [{ name: 'CourseDetail' as const, id: session.courseId }]
        : [],
    ),
    { name: 'Schedule' as const, id: undefined },
    ...dueSoon.map(a => ({ name: 'AssignmentDetail' as const, id: a.id })),
  ].filter(
    // Two of the classes can be of one course.
    (row, i, rows) => rows.findIndex(r => isSameDetailRoot(r, row)) === i,
  );
  const detailRoot = useDetailRoot();
  // The window is named after what's open beside Today.
  const openedAssignment =
    detailRoot?.name === 'AssignmentDetail'
      ? assignmentsQuery.assignments.find(a => a.id === detailRoot.id)
      : undefined;
  const openedCourse = useCourse(
    detailRoot?.name === 'CourseDetail' ? (detailRoot.id ?? '') : '',
  );
  useWindowTitle(
    openedAssignment?.title ||
      openedCourse?.name ||
      t(detailRoot?.name === 'Schedule' ? 'schedule' : 'today'),
  );
  // The row whose page is open beside Today shows as selected.
  const isOpened = (name: keyof DetailStackParams, id?: string) =>
    isSameDetailRoot(detailRoot, { name, id });
  const isFocused = useIsFocused();
  // Drawn once the lists it counts have their first data (or failed).
  useFirstListDrawn(
    isFocused &&
      !assignmentsQuery.isPending &&
      !noticesQuery.isPending &&
      !filesQuery.isPending,
  );
  const detailNavigator = useDetailNavigator();
  useItemStepping(
    detailRows.length,
    detailRows.findIndex(row => isSameDetailRoot(row, detailRoot)),
    index => {
      const row = detailRows[index];
      if (row.name === 'Schedule') {
        show('Schedule');
      } else {
        show(row.name, { id: row.id });
      }
    },
    isFocused && !!detailNavigator,
  );

  // The timetable's day (Beijing), so the date matches the week and the
  // classes.
  const dateText = formatDate(formatBeijingDate(now), 'todayDateFormat');
  const subtitle =
    schedule.week && schedule.week > 0
      ? `${dateText} · ${t('todayWeek', { week: schedule.week })}`
      : dateText;

  // Settings sits in the sidebar on Mac and in the Electron app's navigation
  // pane, and behind this button elsewhere.
  const showSettings = !settingsTab;
  const openSettings = () => navigation.push('Settings');
  const refreshButton = useRefreshCommand(pullToRefresh);
  useLayoutEffect(() => {
    navigation.setOptions(getTitleOptions(t('today'), subtitle));
  }, [navigation, subtitle]);
  useHeaderButtons(navigation, 'right', [
    refreshButton,
    // Debug builds: the debug tools, in a group of their own.
    __DEV__ && {
      id: 'debug',
      label: debugTitle,
      icon: 'debug',
      onPress: () => navigation.push('Debug'),
      testID: 'today-debug',
      ownGroup: true,
    },
    {
      id: 'search',
      label: t('search'),
      icon: 'search',
      onPress: () => navigation.navigate('SearchStack'),
      testID: 'today-search',
      // Apart from Settings, as search sits alone in the lists' headers.
      ownGroup: true,
    },
    showSettings && {
      id: 'settings',
      label: t('settings'),
      icon: 'settings',
      badge: settingsBadge,
      onPress: openSettings,
      testID: 'today-settings',
    },
  ]);

  const remaining = classes.filter(s => s.end > now);
  const note =
    schedule.source === 'courses'
      ? t('todayFromCourses')
      : schedule.source === 'calendar' && schedule.failed
        ? t('todayCalendarFailed', {
            time: formatTimeAgo(now, schedule.updatedAt),
          })
        : undefined;
  // Class times are Beijing's; a phone elsewhere says so beside them.
  const classesTitle =
    classes.length > 0 && !showsBeijingTime(now)
      ? `${t('todayClasses')} · ${t('beijingTime')}`
      : t('todayClasses');
  // The day's total until a class ends, then the classes left, which count
  // the one going on.
  const classCount =
    classes.length === 0
      ? t('todayNoClasses')
      : remaining.length === 0
        ? t('todayNoMoreClasses')
        : remaining.length < classes.length
          ? tCount('todayOneClassLeft', 'todayClassesLeft', remaining.length)
          : tCount('todayOneClass', 'todayClassCount', classes.length);

  return (
    <FormScreen>
      <Form testID="today" onRefresh={pullToRefresh.onRefresh}>
        {/* In the Form, which scrolls under the header and collapses the
            large title; a view above it would sit behind the header. */}
        {syncShown && <SyncStatusSection />}
        {/* One section, and when a class ends or starts goes above its name
            rather than beside it, so a busy day keeps what's due on screen.
            The whole week is a tap away in Schedule. */}
        <FormSection title={classesTitle} footer={note}>
          {current.map(session => (
            <ItemRow
              key={session.key}
              overline={`${t('todayNow')} · ${t('todayEndsIn', {
                time: formatRelativeTime(now, session.end),
              })}`}
              title={session.courseName}
              subtitle={formatClassDetails(session)}
              progress={(now - session.start) / (session.end - session.start)}
              onPress={getPressHandler(session)}
              opened={isOpened('CourseDetail', session.courseId)}
            />
          ))}
          {next.map(session => (
            <ItemRow
              key={session.key}
              overline={`${t('todayNext')} · ${t('todayStartsIn', {
                time: formatRelativeTime(now, session.start),
              })}`}
              title={session.courseName}
              subtitle={formatClassDetails(session)}
              onPress={getPressHandler(session)}
              opened={isOpened('CourseDetail', session.courseId)}
            />
          ))}
          <FormLink
            icon="calendar"
            title={t('schedule')}
            detail={classCount}
            onPress={() => show('Schedule')}
            opened={isOpened('Schedule')}
            testID="today-schedule"
          />
        </FormSection>

        <FormSection title={t('todayDueSoon')}>
          {dueSoon.length === 0 ? (
            <FormEmpty text={t('todayNothingDue')} />
          ) : (
            dueSoon.map(assignment => (
              <FormLink
                key={assignment.id}
                item
                title={assignment.title}
                subtitle={assignment.courseName}
                detail={formatDeadline(assignment.deadline, now)}
                detailTint={
                  deadlineTone[
                    getDeadlineUrgency(assignment.deadline, now) ?? 'soon'
                  ]
                }
                onPress={() => openAssignment(assignment)}
                opened={isOpened('AssignmentDetail', assignment.id)}
              />
            ))
          )}
        </FormSection>

        {(unreadNotices > 0 || newFiles > 0) && (
          <FormSection title={t('todayNew')}>
            {unreadNotices > 0 && (
              <FormLink
                icon="notices"
                title={tCount(
                  'todayOneUnreadNotice',
                  'todayUnreadNotices',
                  unreadNotices,
                )}
                onPress={openUnreadNotices}
              />
            )}
            {newFiles > 0 && (
              <FormLink
                icon="files"
                title={tCount('todayOneNewFile', 'todayNewFiles', newFiles)}
                onPress={openNewFiles}
              />
            )}
          </FormSection>
        )}
      </Form>
    </FormScreen>
  );
};

export default Today;
