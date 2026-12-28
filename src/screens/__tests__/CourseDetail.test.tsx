import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import DeviceInfo from 'constants/DeviceInfo';
import { initialAuth, useAuthStore } from 'data/auth';
import {
  mockAssignments,
  mockCourses,
  mockFiles,
  mockNotices,
} from 'data/mock';
import { useCourse } from 'data/queries';
import { resetUserData, setArchived } from 'data/userData';
import { toggleArchived, toggleFavorite } from 'services/listActions';
import { login } from 'data/login';
import { toast } from 'components/Toast';
import { t } from 'helpers/i18n';
import useDetailNavigator from 'hooks/useDetailNavigator';
import * as options from 'navigation/options';
import CourseDetail from 'screens/CourseDetail';
import { fireLayout } from 'test-utils/layout';
import { buildScreenProps } from 'test-utils/screenProps';

const mockPush = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ push: mockPush }),
  useIsFocused: () => true,
}));
jest.mock('data/queries', () => ({ useCourse: jest.fn() }));
const mockRefresh = {
  notice: { isPending: false, mutateAsync: jest.fn(() => Promise.resolve()) },
  assignment: {
    isPending: false,
    mutateAsync: jest.fn(() => Promise.resolve()),
  },
  file: { isPending: false, mutateAsync: jest.fn(() => Promise.resolve()) },
};
jest.mock('data/login', () => ({ login: jest.fn() }));
jest.mock('components/Toast', () => ({ toast: jest.fn() }));
jest.mock('data/content', () => ({
  useNotices: () => ({ notices: require('data/mock').mockNotices }),
  useAssignments: () => ({
    assignments: require('data/mock').mockAssignments,
  }),
  useFiles: () => ({ files: require('data/mock').mockFiles }),
  useRefreshCourseNotices: () => mockRefresh.notice,
  useRefreshCourseAssignments: () => mockRefresh.assignment,
  useRefreshCourseFiles: () => mockRefresh.file,
}));
jest.mock('hooks/useDetailNavigator', () => jest.fn(() => undefined));
jest.mock('services/listActions', () => ({
  toggleArchived: jest.fn(),
  toggleFavorite: jest.fn(),
}));

jest.mock('components/FlatList', () => require('react-native').FlatList);
// The pager, showing the selected tab's page, its props recorded.
const mockTabView = jest.fn();
jest.mock('react-native-tab-view', () => ({
  TabView: (props: {
    navigationState: { index: number; routes: { key: string }[] };
    renderScene: (props: object) => React.ReactNode;
    renderTabBar: (props: object) => React.ReactNode;
    onIndexChange: (index: number) => void;
    swipeEnabled?: boolean;
  }) => {
    mockTabView(props);
    const { navigationState, renderScene, renderTabBar, onIndexChange } = props;
    const jumpTo = (key: string) =>
      onIndexChange(navigationState.routes.findIndex(r => r.key === key));
    return (
      <>
        {renderTabBar({ navigationState, jumpTo })}
        {renderScene({
          route: navigationState.routes[navigationState.index],
          jumpTo,
        })}
      </>
    );
  },
}));

// A course with notices, assignments and files in the mock data.
const course = mockCourses.find(
  c =>
    mockNotices.some(n => n.courseId === c.id) &&
    mockAssignments.some(a => a.courseId === c.id) &&
    mockFiles.some(f => f.courseId === c.id),
)!;
const of = <T extends { courseId: string }>(items: T[]) =>
  items.filter(i => i.courseId === course.id);

const navigation = { setOptions: jest.fn(), navigate: jest.fn() };
const renderScreen = () =>
  render(
    <CourseDetail
      {...buildScreenProps({
        navigation,
        route: { params: { id: course.id } },
      })}
    />,
  );

const selectTab = (index: number) =>
  fireEvent(screen.getByText(t('files')), 'selectionChange', index);

beforeEach(() => {
  jest.mocked(useCourse).mockReturnValue(course);
});

afterEach(() => {
  useAuthStore.setState(initialAuth);
  resetUserData();
});

it('shows Not Found for a course no longer listed', async () => {
  jest.mocked(useCourse).mockReturnValue(undefined);
  await renderScreen();
  expect(screen.getByText(t('itemNotFound'))).toBeTruthy();
});

it("lists the course's notices, and its assignments and files by tab", async () => {
  await renderScreen();
  expect(navigation.setOptions).toHaveBeenCalledWith(
    expect.objectContaining({ title: course.name }),
  );
  expect(screen.getByText(of(mockNotices)[0].title)).toBeTruthy();
  // Separators between the rows, none under the last.
  expect(screen.queryAllByTestId('card-separator')).toHaveLength(
    of(mockNotices).length - 1,
  );
  const other = mockNotices.find(n => n.courseId !== course.id)!;
  expect(screen.queryByText(other.title)).toBeNull();

  await selectTab(1);
  expect(screen.getByText(of(mockAssignments)[0].title)).toBeTruthy();
  await selectTab(2);
  expect(screen.getByText(of(mockFiles)[0].title)).toBeTruthy();
});

it('shows the file categories above all the files, and opens one', async () => {
  const mixed = mockCourses.find(c => {
    const own = mockFiles.filter(f => f.courseId === c.id);
    return own.some(f => f.category) && own.some(f => !f.category);
  })!;
  jest.mocked(useCourse).mockReturnValue(mixed);
  const push = jest.fn();
  await render(
    <CourseDetail
      {...buildScreenProps({
        navigation: { ...navigation, push },
        route: { params: { id: mixed.id } },
      })}
    />,
  );
  await selectTab(2);
  const own = mockFiles.filter(f => f.courseId === mixed.id);
  const { id: categoryId, title } = own.find(f => f.category)!.category!;
  expect(screen.getByRole('header', { name: t('all') })).toBeTruthy();
  expect(screen.getAllByTestId('file-card')).toHaveLength(own.length);
  const rows = screen.getAllByTestId('file-category');
  expect(rows.at(-1)).toHaveTextContent(new RegExp(`^\\(Uncategorized\\)`));
  // None under the last category, nor under the last file.
  expect(screen.queryAllByTestId('card-separator')).toHaveLength(
    rows.length - 1 + own.length - 1,
  );

  await userEvent.press(screen.getByText(title));
  expect(push).toHaveBeenLastCalledWith('CourseFileCategory', {
    id: mixed.id,
    categoryId,
  });
  await userEvent.press(screen.getByText(t('uncategorized')));
  expect(push).toHaveBeenLastCalledWith('CourseFileCategory', {
    id: mixed.id,
    categoryId: undefined,
  });
});

it('shows the files alone when none has a category', async () => {
  const plain = mockCourses.find(c => {
    const own = mockFiles.filter(f => f.courseId === c.id);
    return own.length && own.every(f => !f.category);
  })!;
  jest.mocked(useCourse).mockReturnValue(plain);
  await renderScreen();
  await selectTab(2);
  expect(screen.getAllByTestId('file-card').length).toBeGreaterThan(0);
  expect(screen.queryByTestId('file-category')).toBeNull();
  expect(screen.queryByRole('header')).toBeNull();
});

it('says so when a tab has nothing yet', async () => {
  jest.mocked(useCourse).mockReturnValue({ ...course, id: 'new-course' });
  await renderScreen();
  expect(screen.getByText(t('noNotices'))).toBeTruthy();
});

it('opens an item on top of the course', async () => {
  await renderScreen();
  const notice = of(mockNotices)[0];
  await userEvent.press(screen.getByText(notice.title));
  expect(mockPush).toHaveBeenCalledWith('NoticeDetail', { id: notice.id });
});

// A pull on the list that holds the first row. Not waited for: without
// a session it only ends after the login, which is after React has rendered
// what `act` holds back.
const pull = () => {
  let list = screen.getByText(of(mockNotices)[0].title);
  while (list.type !== 'RCTScrollView') {
    list = list.parent!;
  }
  return act(async () => {
    void list.props.refreshControl.props.onRefresh();
  });
};

it("refreshes the tab's list while logged in", async () => {
  useAuthStore.setState({ loggedIn: true });
  await renderScreen();
  await pull();
  expect(mockRefresh.notice.mutateAsync).toHaveBeenCalledTimes(1);
  expect(login).not.toHaveBeenCalled();
  expect(toast).not.toHaveBeenCalled();
});

it("logs in without a session, and refreshes the course's list after it", async () => {
  jest
    .mocked(login)
    .mockImplementationOnce(async () =>
      useAuthStore.setState({ loggingIn: true }),
    );
  await renderScreen();
  await pull();
  expect(login).toHaveBeenCalledTimes(1);
  expect(mockRefresh.notice.mutateAsync).not.toHaveBeenCalled();

  await act(() => useAuthStore.setState({ loggingIn: false, loggedIn: true }));
  expect(mockRefresh.notice.mutateAsync).toHaveBeenCalledTimes(1);
  expect(login).toHaveBeenCalledTimes(1);
});

it("refreshes the selected tab's list from the header on the Mac", async () => {
  jest.spyOn(DeviceInfo, 'isMac').mockReturnValue(true);
  useAuthStore.setState({ loggedIn: true });
  await renderScreen();
  await selectTab(2);
  const [refreshButton] = navigation.setOptions.mock.calls
    .findLast(([o]) => o.unstable_headerRightItems)![0]
    .unstable_headerRightItems();
  expect(refreshButton.label).toBe(t('refresh'));
  await act(async () => refreshButton.onPress());
  expect(mockRefresh.file.mutateAsync).toHaveBeenCalledTimes(1);
  expect(mockRefresh.notice.mutateAsync).not.toHaveBeenCalled();
});

it('says so when the refresh fails', async () => {
  useAuthStore.setState({ loggedIn: true });
  mockRefresh.notice.mutateAsync.mockRejectedValueOnce(new Error('offline'));
  await renderScreen();
  await pull();
  expect(toast).toHaveBeenCalledWith(t('refreshFailed'), 'error');
});

// The first notice's card.
const noticeCard = () => screen.getAllByTestId('notice-card')[0];
const actionNames = () =>
  noticeCard().props.accessibilityActions?.map((a: { name: string }) => a.name);
const swipeEnabled = () => screen.getAllByTestId('swipeable')[0].props.enabled;

it('favorites and archives a card from its actions, and keeps archived ones', async () => {
  const notice = of(mockNotices)[0];
  await renderScreen();
  expect(actionNames()).toEqual(['fav', 'archive']);
  await fireEvent(noticeCard(), 'accessibilityAction', {
    nativeEvent: { actionName: 'fav' },
  });
  expect(toggleFavorite).toHaveBeenCalledWith(
    'notice',
    notice.id,
    !!notice.isFavorite,
  );
  await fireEvent(noticeCard(), 'accessibilityAction', {
    nativeEvent: { actionName: 'archive' },
  });
  expect(toggleArchived).toHaveBeenCalledWith('notice', [notice.id], false);

  await act(() => setArchived('notice', [notice.id], true));
  expect(screen.getByText(notice.title)).toBeTruthy();
  expect(actionNames()).toEqual(['archive']);
  await fireEvent(noticeCard(), 'accessibilityAction', {
    nativeEvent: { actionName: 'archive' },
  });
  expect(toggleArchived).toHaveBeenLastCalledWith('notice', [notice.id], true);
});

it('swipes the cards, and changes tabs only from the tabs', async () => {
  await renderScreen();
  expect(swipeEnabled()).toBe(true);
  expect(mockTabView).toHaveBeenLastCalledWith(
    expect.objectContaining({ swipeEnabled: false }),
  );
});

describe('the information button', () => {
  const pressInformation = () =>
    navigation.setOptions.mock.calls
      .findLast(([o]) => o.unstable_headerRightItems)![0]
      .unstable_headerRightItems()[0]
      .onPress();
  const params = { id: course.id };

  it('opens when and where the course meets', async () => {
    await renderScreen();
    pressInformation();
    expect(navigation.navigate).toHaveBeenCalledWith('CourseInformationStack', {
      screen: 'CourseInformation',
      params,
    });
  });

  it('opens courseX for a course that says neither', async () => {
    jest
      .mocked(useCourse)
      .mockReturnValue({ ...course, timeAndLocation: ['星期第0节(全周)，'] });
    await renderScreen();
    pressInformation();
    expect(navigation.navigate).toHaveBeenCalledWith('CourseXStack', {
      screen: 'CourseX',
      params,
    });
  });

  it('opens them in the detail pane where there is one', async () => {
    const push = jest.fn();
    jest.mocked(useDetailNavigator).mockReturnValue({ push } as never);
    await renderScreen();
    pressInformation();
    expect(push).toHaveBeenLastCalledWith('CourseInformation', params);

    jest
      .mocked(useCourse)
      .mockReturnValue({ ...course, timeAndLocation: undefined });
    await renderScreen();
    pressInformation();
    expect(push).toHaveBeenLastCalledWith('CourseX', params);
    jest.mocked(useDetailNavigator).mockReturnValue(undefined);
  });
});

describe('from iOS 26', () => {
  beforeEach(() => {
    jest.replaceProperty(options, 'hasGlassHeader', true);
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows the selected list under floating tabs once they are laid out', async () => {
    await renderScreen();
    // No list until the tabs' height is known, so it starts below them.
    expect(screen.queryByText(of(mockNotices)[0].title)).toBeNull();
    await fireLayout(screen.getByText(t('files')), { height: 52 });
    expect(screen.getByText(of(mockNotices)[0].title)).toBeTruthy();

    await selectTab(2);
    expect(screen.getByText(of(mockFiles)[0].title)).toBeTruthy();
    expect(screen.queryByText(of(mockNotices)[0].title)).toBeNull();
  });

  it('swipes the cards', async () => {
    await renderScreen();
    await fireLayout(screen.getByText(t('files')), { height: 52 });
    expect(swipeEnabled()).toBe(true);
  });

  it("starts the list over at its top inset when the tabs' height changes", async () => {
    await renderScreen();
    const layout = (height: number) =>
      fireLayout(screen.getByText(t('files')), { height });
    const list = () => {
      let node = screen.getByText(of(mockNotices)[0].title);
      while (node.type !== 'RCTScrollView') {
        node = node.parent!;
      }
      return node;
    };
    await layout(16);
    const first = list();
    expect(first.props.contentInset).toEqual({ top: 16 });
    await layout(52);
    expect(list().props.contentInset).toEqual({ top: 52 });
    expect(list()).not.toBe(first);
  });
});
