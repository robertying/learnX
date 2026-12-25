import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import DeviceInfo from 'constants/DeviceInfo';
import { initialAuth, useAuthStore } from 'data/auth';
import { mockCourses, mockFiles } from 'data/mock';
import { useCourse } from 'data/queries';
import { t } from 'helpers/i18n';
import { useItemRestoration, useWindowTitle } from 'hooks/useWindow';
import CourseFileCategory from 'screens/CourseFileCategory';

import { buildScreenProps } from 'test-utils/screenProps';

const mockPush = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ push: mockPush }),
  useIsFocused: () => true,
}));
jest.mock('data/queries', () => ({ useCourse: jest.fn() }));
jest.mock('data/login', () => ({ login: jest.fn() }));
const mockRefresh = {
  isPending: false,
  mutateAsync: jest.fn(() => Promise.resolve()),
};
jest.mock('data/content', () => ({
  useFiles: () => ({ files: require('data/mock').mockFiles }),
  useRefreshCourseFiles: () => mockRefresh,
}));
jest.mock('services/listActions', () => ({
  toggleArchived: jest.fn(),
  toggleFavorite: jest.fn(),
}));
jest.mock('hooks/useWindow', () => ({
  ...jest.requireActual('hooks/useWindow'),
  useItemRestoration: jest.fn(),
  useWindowTitle: jest.fn(),
}));
jest.mock('components/FlatList', () => require('react-native').FlatList);

// A course with files in several categories and some in none.
const course = mockCourses.find(c => {
  const own = mockFiles.filter(f => f.courseId === c.id);
  return own.some(f => f.category) && own.some(f => !f.category);
})!;
const files = mockFiles.filter(f => f.courseId === course.id);
const category = files.find(f => f.category)!.category!;
const inCategory = files.filter(f => f.category?.id === category.id);
const uncategorized = files.filter(f => !f.category);

const navigation = { setOptions: jest.fn() };
const renderScreen = (categoryId?: string) =>
  render(
    <CourseFileCategory
      {...buildScreenProps({
        navigation,
        route: { params: { id: course.id, categoryId } },
      })}
    />,
  );

beforeEach(() => {
  jest.mocked(useCourse).mockReturnValue(course);
});

afterEach(async () => {
  mockRefresh.isPending = false;
  await act(() => useAuthStore.setState(initialAuth));
});

it("lists only the category's files, without naming it on each", async () => {
  await renderScreen(category.id);
  expect(navigation.setOptions).toHaveBeenCalledWith(
    expect.objectContaining({ title: category.title }),
  );
  expect(screen.getAllByTestId('file-card')).toHaveLength(inCategory.length);
  expect(screen.getByText(inCategory[0].title)).toBeTruthy();
  expect(screen.queryByText(new RegExp(`${category.title} ·`))).toBeNull();
});

it('lists the files in no category', async () => {
  await renderScreen();
  expect(navigation.setOptions).toHaveBeenCalledWith(
    expect.objectContaining({ title: t('uncategorized') }),
  );
  expect(screen.getAllByTestId('file-card')).toHaveLength(uncategorized.length);
});

it('opens a file on top', async () => {
  await renderScreen(category.id);
  await userEvent.press(screen.getByText(inCategory[0].title));
  expect(mockPush).toHaveBeenCalledWith('FileDetail', { id: inCategory[0].id });
});

it("refreshes the course's files when pulled", async () => {
  useAuthStore.setState({ loggedIn: true });
  await renderScreen(category.id);
  let list = screen.getByText(inCategory[0].title);
  while (list.type !== 'RCTScrollView') {
    list = list.parent!;
  }
  await fireEvent(list, 'refresh');
  expect(mockRefresh.mutateAsync).toHaveBeenCalledTimes(1);
});

it('refreshes from the header on the Mac, once at a time', async () => {
  jest.spyOn(DeviceInfo, 'isMac').mockReturnValue(true);
  useAuthStore.setState({ loggedIn: true });
  const refreshButton = () =>
    navigation.setOptions.mock.calls
      .findLast(([o]) => o.unstable_headerRightItems)![0]
      .unstable_headerRightItems()[0];
  const { unmount } = await renderScreen(category.id);
  expect(refreshButton()).toMatchObject({
    label: t('refresh'),
    disabled: false,
  });
  await act(async () => refreshButton().onPress());
  expect(mockRefresh.mutateAsync).toHaveBeenCalledTimes(1);
  await unmount();

  mockRefresh.isPending = true;
  await renderScreen(category.id);
  expect(refreshButton().disabled).toBe(true);
});

it('names its window after the category, and reopens it at the course', async () => {
  await renderScreen(category.id);
  expect(useWindowTitle).toHaveBeenLastCalledWith(category.title);
  expect(useItemRestoration).toHaveBeenLastCalledWith({
    type: 'course',
    id: course.id,
  });
});

it('shows Not Found once the category has no files, or the course is gone', async () => {
  const { unmount } = await renderScreen('gone');
  expect(screen.getByText(t('itemNotFound'))).toBeTruthy();
  await unmount();
  jest.mocked(useCourse).mockReturnValue(undefined);
  await renderScreen(category.id);
  expect(screen.getByText(t('itemNotFound'))).toBeTruthy();
});
