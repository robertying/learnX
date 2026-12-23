import dayjs from 'dayjs';
import ItemRow from 'components/ItemRow';
import { Form, FormEmpty, FormScreen, FormSection } from 'components/Form';
import { useWeekSchedule } from 'data/schedule';
import { formatDate, t, formatTimeAgo } from 'helpers/i18n';
import { formatClassDetails } from 'helpers/schedule';
import { formatBeijingDate, showsBeijingTime } from 'helpers/serverTime';
import { useMinute } from 'hooks/useClock';
import useHeaderButtons from 'hooks/useHeaderButtons';
import usePullToRefresh from 'hooks/usePullToRefresh';
import useRefreshCommand from 'hooks/useRefreshCommand';
import { MainStackScreenProps, ScheduleParamList } from 'navigation/types';

type Props = MainStackScreenProps<ScheduleParamList, 'Schedule'>;

const DAYS = 7;

/**
 * The classes of the next seven days, a section for each day that has any,
 * as Calendar's list does; today's is always there. Opens from Today, beside
 * it in a split view.
 */
const Schedule: React.FC<Props> = ({ navigation }) => {
  const now = useMinute();

  // Beijing days, as the timetable follows the school's days. Seven days from
  // today reach into next week.
  const today = dayjs(formatBeijingDate(now));
  const thisWeek = useWeekSchedule(today);
  const nextWeek = useWeekSchedule(today.add(7, 'day'));
  const sessions = [...thisWeek.sessions, ...nextWeek.sessions];

  const days = Array.from({ length: DAYS }, (_, i) => {
    const day = today.add(i, 'day');
    const date = day.format('YYYY-MM-DD');
    return {
      date,
      title: [
        i === 0
          ? t('scheduleToday')
          : i === 1
            ? t('scheduleTomorrow')
            : undefined,
        formatDate(day, 'todayDateFormat'),
      ]
        .filter(Boolean)
        .join(' · '),
      classes: sessions.filter(s => formatBeijingDate(s.start) === date),
    };
  }).filter((day, i) => i === 0 || day.classes.length > 0);

  // Class times are Beijing's; a phone elsewhere says so in the header of the
  // first day with classes.
  const labeled = showsBeijingTime(now)
    ? -1
    : days.findIndex(day => day.classes.length > 0);

  const handleRefresh = async () => {
    const results = await Promise.all([thisWeek.refetch(), nextWeek.refetch()]);
    return { isError: results.some(r => r.isError) };
  };
  const pullToRefresh = usePullToRefresh(handleRefresh);
  useHeaderButtons(navigation, 'right', [useRefreshCommand(pullToRefresh)]);

  // As on Today: classes worked out from the courses, or a timetable kept
  // from an earlier update (the oldest, when both weeks failed).
  const weeks = [thisWeek, nextWeek];
  const stale = weeks.filter(w => w.source === 'calendar' && w.failed);
  const note = weeks.some(w => w.source === 'courses')
    ? t('todayFromCourses')
    : stale.length > 0
      ? t('todayCalendarFailed', {
          time: formatTimeAgo(now, Math.min(...stale.map(w => w.updatedAt))),
        })
      : undefined;

  return (
    <FormScreen>
      <Form testID="schedule" onRefresh={pullToRefresh.onRefresh}>
        {days.map((day, i) => (
          <FormSection
            key={day.date}
            title={
              i === labeled ? `${day.title} · ${t('beijingTime')}` : day.title
            }
            footer={i === days.length - 1 ? note : undefined}
          >
            {day.classes.length === 0 ? (
              <FormEmpty
                text={
                  days.length === 1
                    ? t('scheduleNothingAhead')
                    : t('todayNoClasses')
                }
              />
            ) : (
              day.classes.map(session => (
                <ItemRow
                  key={session.key}
                  title={session.courseName}
                  subtitle={formatClassDetails(session)}
                  done={session.end <= now}
                  onPress={
                    session.courseId
                      ? () =>
                          navigation.push('CourseDetail', {
                            id: session.courseId!,
                          })
                      : undefined
                  }
                />
              ))
            )}
          </FormSection>
        ))}
      </Form>
    </FormScreen>
  );
};

export default Schedule;
