import { Assignment } from 'data/types/state';
import {
  clearShortcuts,
  saveUpcomingClasses,
  saveUpcomingDeadlines,
} from 'services/shortcuts';
import { getUpcomingDeadlines } from 'helpers/widgetDeadlines';

jest.mock('../../../modules/shortcuts', () => ({
  __esModule: true,
  default: {
    setUpcomingDeadlines: jest.fn(),
    setUpcomingClasses: jest.fn(),
  },
}));
jest.mock('helpers/widgetDeadlines', () => ({
  getUpcomingDeadlines: jest.fn(),
}));

const Shortcuts = jest.requireMock('../../../modules/shortcuts').default as {
  setUpcomingDeadlines: jest.Mock;
  setUpcomingClasses: jest.Mock;
};

const deadline = (title: string) => ({
  title,
  courseName: 'Calculus',
  deadline: 1,
});
const deadlinesAre = (...titles: string[]) =>
  jest
    .mocked(getUpcomingDeadlines)
    .mockReturnValue({ deadlines: titles.map(deadline) } as never);

const cls = (courseName: string) => ({
  courseName,
  location: 'Room 1',
  start: 1,
  end: 2,
  // Dropped: the intent only reads the four fields above.
  extra: true,
});

const filters = { hiddenCourses: ['hidden'], archived: ['archived'] };
const assignments = [] as Assignment[];

// Each case starts from empty intents, without counting that save.
beforeEach(() => {
  deadlinesAre();
  clearShortcuts();
  Shortcuts.setUpcomingDeadlines.mockClear();
  Shortcuts.setUpcomingClasses.mockClear();
});

it('saves up to 20 open deadlines, without hidden or archived ones', () => {
  deadlinesAre('A');
  saveUpcomingDeadlines(assignments, filters);

  expect(getUpcomingDeadlines).toHaveBeenLastCalledWith(assignments, {
    ...filters,
    limit: 20,
  });
  expect(Shortcuts.setUpcomingDeadlines).toHaveBeenCalledWith([deadline('A')]);
});

it('skips deadlines that have not changed', () => {
  deadlinesAre('A');
  saveUpcomingDeadlines(assignments, filters);
  saveUpcomingDeadlines(assignments, filters);
  deadlinesAre('A', 'B');
  saveUpcomingDeadlines(assignments, filters);

  expect(Shortcuts.setUpcomingDeadlines.mock.calls).toEqual([
    [[deadline('A')]],
    [[deadline('A'), deadline('B')]],
  ]);
});

it('saves the next classes with only the fields the intent reads', () => {
  saveUpcomingClasses([cls('Physics')] as never);
  saveUpcomingClasses([cls('Physics')] as never);

  expect(Shortcuts.setUpcomingClasses.mock.calls).toEqual([
    [[{ courseName: 'Physics', location: 'Room 1', start: 1, end: 2 }]],
  ]);
});

it('throws when the native module does, and tries again next time', () => {
  deadlinesAre('A');
  Shortcuts.setUpcomingDeadlines.mockImplementationOnce(() => {
    throw new Error('UserDefaults');
  });
  expect(() => saveUpcomingDeadlines(assignments, filters)).toThrow(
    'UserDefaults',
  );
  saveUpcomingDeadlines(assignments, filters);

  expect(Shortcuts.setUpcomingDeadlines).toHaveBeenLastCalledWith([
    deadline('A'),
  ]);
  expect(Shortcuts.setUpcomingDeadlines).toHaveBeenCalledTimes(2);
});

it('empties both intents', () => {
  deadlinesAre('A');
  saveUpcomingDeadlines(assignments, filters);
  saveUpcomingClasses([cls('Physics')] as never);

  deadlinesAre();
  clearShortcuts();

  expect(Shortcuts.setUpcomingDeadlines).toHaveBeenLastCalledWith([]);
  expect(Shortcuts.setUpcomingClasses).toHaveBeenLastCalledWith([]);
});
