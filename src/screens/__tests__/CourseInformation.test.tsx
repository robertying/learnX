import { render, screen, userEvent } from '@testing-library/react-native';
import { mockCourses } from 'data/mock';
import { useCourse } from 'data/queries';
import { t } from 'helpers/i18n';
import { showsBeijingTime } from 'helpers/serverTime';
import useDetailNavigator from 'hooks/useDetailNavigator';
import CourseInformation from 'screens/CourseInformation';
import { buildScreenProps } from 'test-utils/screenProps';

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useIsFocused: () => true,
}));
jest.mock('data/queries', () => ({ useCourse: jest.fn() }));
jest.mock('hooks/useDetailNavigator', () => jest.fn());
jest.mock('helpers/serverTime', () => ({
  ...jest.requireActual('helpers/serverTime'),
  showsBeijingTime: jest.fn(),
}));

// Meets in two rooms, one of them in odd weeks.
const course = mockCourses.find(c => c.chineseName === '工程图学基础')!;
const navigation = { navigate: jest.fn() };
const renderScreen = () =>
  render(
    <CourseInformation
      {...buildScreenProps({
        navigation,
        route: { params: { id: course.id } },
      })}
    />,
  );

beforeEach(() => {
  jest.mocked(useCourse).mockReturnValue(course);
  jest.mocked(useDetailNavigator).mockReturnValue(undefined);
  jest.mocked(showsBeijingTime).mockReturnValue(true);
});

it('lists the rooms with their class times', async () => {
  await renderScreen();
  expect(screen.getByText(t('classTimesAndLocations'))).toBeOnTheScreen();
  expect(screen.getByText('李兆基科技大楼A302')).toBeOnTheScreen();
  expect(screen.getByText('Mon 09:50–12:15')).toBeOnTheScreen();
  expect(screen.getByText('三教2300')).toBeOnTheScreen();
  expect(screen.getByText('Wed 08:00–09:35 (odd weeks)')).toBeOnTheScreen();
});

it('shows the time alone for a class without a room', async () => {
  jest
    .mocked(useCourse)
    .mockReturnValue({ ...course, timeAndLocation: ['星期日第6节（全周），'] });
  await renderScreen();
  expect(screen.getByText('Sun 19:20–21:45')).toBeOnTheScreen();
});

it("says the times are Beijing's on a phone elsewhere", async () => {
  jest.mocked(showsBeijingTime).mockReturnValue(false);
  await renderScreen();
  expect(
    screen.getByText(`${t('classTimesAndLocations')} · ${t('beijingTime')}`),
  ).toBeOnTheScreen();
});

it('leaves only courseX for a course that lists no classes', async () => {
  jest
    .mocked(useCourse)
    .mockReturnValue({ ...course, timeAndLocation: undefined });
  await renderScreen();
  expect(screen.queryByText(t('classTimesAndLocations'))).toBeNull();
  expect(screen.getByText(t('courseX'))).toBeOnTheScreen();
});

it("opens the course's courseX page, in the detail pane where there is one", async () => {
  await renderScreen();
  await userEvent.press(screen.getByText(t('courseX')));
  expect(navigation.navigate).toHaveBeenCalledWith('CourseXStack', {
    screen: 'CourseX',
    params: { id: course.id },
  });

  const push = jest.fn();
  jest.mocked(useDetailNavigator).mockReturnValue({ push } as never);
  await screen.unmount();
  await renderScreen();
  await userEvent.press(screen.getByText(t('courseX')));
  expect(push).toHaveBeenCalledWith('CourseX', { id: course.id });
});

it('shows Not Found for a course no longer listed', async () => {
  jest.mocked(useCourse).mockReturnValue(undefined);
  await renderScreen();
  expect(screen.getByText(t('itemNotFound'))).toBeOnTheScreen();
});
