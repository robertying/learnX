import { act, render, screen, userEvent } from '@testing-library/react-native';
import type { SearchBarProps } from 'react-native-screens';
import { Notice } from 'data/types/state';
import { resetUserData, setArchived } from 'data/userData';
import Search from 'screens/Search';
import { buildScreenProps } from 'test-utils/screenProps';

const mockNotices: Notice[] = [
  {
    id: 'n1',
    courseId: 'c1',
    courseName: 'Calculus',
    courseTeacherName: 'Prof. Li',
    title: 'Midterm room change',
    content: 'Moved to Room 101',
    publisher: 'TA Wang',
    publishTime: '2026-03-08T12:00:00+08:00',
    markedImportant: false,
    hasRead: true,
  } as Notice,
];

jest.mock('data/content', () => ({
  useNotices: () => ({ notices: mockNotices }),
  useAssignments: () => ({ assignments: [] }),
  useFiles: () => ({ files: [] }),
}));

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(async () => {
  await act(() => resetUserData());
});

const setup = async () => {
  const navigation = {
    setOptions: jest.fn(),
    push: jest.fn(),
    addListener: jest.fn(() => jest.fn()),
    getParent: jest.fn(),
    goBack: jest.fn(),
    isFocused: jest.fn(() => true),
  };
  await render(
    <Search
      {...buildScreenProps({
        navigation,
        route: { key: 'Search', name: 'Search', params: undefined },
      })}
    />,
  );
  const options = (): SearchBarProps =>
    navigation.setOptions.mock.calls.findLast(
      ([o]) => o.headerSearchBarOptions,
    )[0].headerSearchBarOptions;
  const type = async (text: string) => {
    await act(() =>
      options().onChangeText!({ nativeEvent: { text } } as never),
    );
    await act(() => jest.advanceTimersByTime(600));
  };
  const searchBar = { focus: jest.fn(), setText: jest.fn(), blur: jest.fn() };
  (options().ref as React.RefObject<unknown>).current = searchBar;
  return { navigation, type, options, searchBar };
};

describe('Search (Android)', () => {
  it('shows chips for the kinds and the filter menu beside them, not in the toolbar', async () => {
    await act(() => setArchived('notice', ['n1'], true));
    const { navigation, type } = await setup();
    // Up before anything is typed, beside the prompt
    expect(screen.getByTestId('filter')).toBeTruthy();
    await type('midterm');
    expect(screen.getByRole('checkbox', { name: 'All' })).toBeChecked();
    expect(
      navigation.setOptions.mock.calls.some(([o]) => 'headerRight' in o),
    ).toBe(false);
    expect(screen.getByText('Midterm room change')).toBeTruthy();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    await user.press(screen.getByTestId('filter'));
    await user.press(screen.getByTestId('filter-archived'));
    expect(screen.queryByText('Midterm room change')).toBeNull();
    await user.press(screen.getByText('Notices'));
    expect(screen.getByRole('checkbox', { name: 'Notices' })).toBeChecked();
  });

  it("puts the keyboard away with the keyboard's search key", async () => {
    const { options, searchBar } = await setup();
    await act(() => options().onSearchButtonPress!({} as never));
    expect(searchBar.blur).toHaveBeenCalled();
  });

  it('leaves Search when the search field closes, which covers the Close button', async () => {
    const { navigation, options } = await setup();
    await act(() => options().onClose!());
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
    // Not once Search is gone or behind a result.
    navigation.isFocused.mockReturnValue(false);
    await act(() => options().onClose!());
    expect(navigation.goBack).toHaveBeenCalledTimes(1);
  });
});
