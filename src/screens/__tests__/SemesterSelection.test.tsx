import { refreshable } from '@expo/ui/swift-ui/modifiers';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import { toast } from 'components/Toast';
import { initialAuth, useAuthStore } from 'data/auth';
import { login } from 'data/login';
import { schoolSemesterQuery, semestersQuery } from 'data/queries';
import { clearQueryCache, queryClient } from 'data/queryClient';
import { dataSource } from 'data/source';
import {
  resetUserData,
  setCurrentSemester,
  useUserDataStore,
} from 'data/userData';
import { t } from 'helpers/i18n';
import { getSemesterTextFromId } from 'helpers/semester';
import SemesterSelection from 'screens/SemesterSelection';
import { buildScreenProps } from 'test-utils/screenProps';

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useIsFocused: () => true,
}));

jest.mock('data/login', () => ({ login: jest.fn() }));
jest.mock('components/Toast', () => ({ toast: jest.fn() }));
jest.mock('data/source', () => ({
  dataSource: {
    getSemesterIdList: jest.fn(),
    getCurrentSemester: jest.fn(),
  },
}));

const goBack = jest.fn();
const renderScreen = (params?: { closeOnSelect?: boolean }) =>
  render(
    <QueryClientProvider client={queryClient}>
      <SemesterSelection
        {...buildScreenProps({
          navigation: { setOptions: jest.fn(), goBack },
          route: { params },
        })}
      />
    </QueryClientProvider>,
  );

// Not waited for: without a session it only ends after the login, which is
// after React has rendered what `act` holds back.
const refresh = () =>
  act(async () => {
    void jest.mocked(refreshable).mock.calls.at(-1)![0]();
  });

beforeEach(() => {
  clearQueryCache();
  resetUserData();
  setCurrentSemester('2025-2026-2');
  queryClient.setQueryData(semestersQuery.queryKey, [
    '2025-2026-2',
    '2025-2026-1',
  ]);
});
afterEach(() => useAuthStore.setState(initialAuth));

it('lists the semesters, checking the current one, and switches on tap', async () => {
  await renderScreen();
  expect(screen.getByText(getSemesterTextFromId('2025-2026-2'))).toBeTruthy();
  expect(screen.getAllByTestId('icon-checkmark')).toHaveLength(1);

  await userEvent.press(screen.getByText(getSemesterTextFromId('2025-2026-1')));
  expect(useUserDataStore.getState().currentSemester).toBe('2025-2026-1');
});

it('stays open on a pick in Settings, and closes as a sheet', async () => {
  await renderScreen();
  await userEvent.press(screen.getByText(getSemesterTextFromId('2025-2026-1')));
  expect(goBack).not.toHaveBeenCalled();

  await renderScreen({ closeOnSelect: true });
  await userEvent.press(screen.getByText(getSemesterTextFromId('2025-2026-2')));
  expect(useUserDataStore.getState().currentSemester).toBe('2025-2026-2');
  expect(goBack).toHaveBeenCalledTimes(1);
});

it("puts the school's latest semester first before it is listed", async () => {
  queryClient.setQueryData(schoolSemesterQuery.queryKey, {
    id: '2026-2027-1',
    startDate: '2026-09-14',
    endDate: '2027-01-17',
  });
  await renderScreen();
  const titles = screen.getAllByText(/\d{4}/).map(node => node.props.children);
  expect(titles).toEqual(
    ['2026-2027-1', '2025-2026-2', '2025-2026-1'].map(getSemesterTextFromId),
  );
});

it('refreshes both lists while logged in, and logs in again otherwise', async () => {
  await renderScreen();
  await refresh();
  expect(dataSource.getSemesterIdList).not.toHaveBeenCalled();
  expect(login).toHaveBeenCalled();

  await act(() => useAuthStore.setState({ loggedIn: true }));
  jest
    .mocked(dataSource.getSemesterIdList)
    .mockResolvedValue(['2025-2026-1', '2026-2027-1']);
  jest.mocked(dataSource.getCurrentSemester).mockResolvedValue({
    id: '2026-2027-1',
    startDate: '2026-09-14',
    endDate: '2027-01-17',
  } as never);
  await renderScreen();
  await refresh();
  expect(dataSource.getSemesterIdList).toHaveBeenCalled();
  expect(dataSource.getCurrentSemester).toHaveBeenCalled();
  expect(
    await screen.findByText(getSemesterTextFromId('2026-2027-1')),
  ).toBeTruthy();
});

it('waits for a fetch under way on a pull, without starting another', async () => {
  await act(() => useAuthStore.setState({ loggedIn: true }));
  // Out of date, so the screen fetches both as it opens.
  const outOfDate = { updatedAt: 1_000 };
  queryClient.setQueryData(semestersQuery.queryKey, s => s, outOfDate);
  queryClient.setQueryData(
    schoolSemesterQuery.queryKey,
    { id: '2025-2026-2', startDate: '2026-02-23', endDate: '2026-06-28' },
    outOfDate,
  );
  jest
    .mocked(dataSource.getSemesterIdList)
    .mockReturnValue(new Promise(() => {}));
  jest
    .mocked(dataSource.getCurrentSemester)
    .mockReturnValue(new Promise(() => {}));
  await renderScreen();
  await refresh();
  expect(dataSource.getSemesterIdList).toHaveBeenCalledTimes(1);
  expect(dataSource.getCurrentSemester).toHaveBeenCalledTimes(1);
});

it('says when the refresh fails', async () => {
  await act(() => useAuthStore.setState({ loggedIn: true }));
  jest
    .mocked(dataSource.getSemesterIdList)
    .mockRejectedValue(new Error('offline'));
  jest
    .mocked(dataSource.getCurrentSemester)
    .mockRejectedValue(new Error('offline'));
  await renderScreen();
  await refresh();
  expect(toast).toHaveBeenCalledWith(t('refreshFailed'), 'error');
});
