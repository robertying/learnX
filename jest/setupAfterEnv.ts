// A test fails when it logs an error or warning it doesn't expect (a React or
// act() warning, a failed prop type), so the test output stays clean. A test
// that expects one spies on it: jest.spyOn(console, 'error').mockImplementation().
const logged: string[] = [];

const withLogging = <T extends Pick<Console, 'error' | 'warn'>>(target: T) => {
  for (const level of ['error', 'warn'] as const) {
    const log = target[level];
    target[level] = (...args: unknown[]) => {
      logged.push(`console.${level}: ${args.map(String).join(' ')}`);
      log(...args);
    };
  }
  return target;
};

withLogging(console);

// Testing Library logs its own warnings (an event fired where it doesn't
// bubble, or that nothing handles) through Node's console, which Jest's global
// console doesn't see, so the one it gets is watched too. It's a copy: Node's
// own is shared by every test file of a worker.
jest.doMock('node:console', () =>
  withLogging({ ...jest.requireActual<typeof console>('node:console') }),
);

afterEach(() => {
  if (logged.length > 0) {
    const messages = logged.splice(0).join('\n\n');
    throw new Error(`Unexpected console output:\n\n${messages}`);
  }
});

// Work that libraries schedule on a timer of their own updates React outside
// the act() a test wraps its step in, which React warns about. Run it in act()
// while a test is rendering with React. (Named mock… so jest.mock() factories
// may use it.)
const { act } = require('react');
const mockInAct = (work: () => void) => {
  if (
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
      .IS_REACT_ACT_ENVIRONMENT
  ) {
    act(work);
  } else {
    work();
  }
};

// TanStack Query tells mounted components about cache changes from a timer.
const { notifyManager } = require('@tanstack/react-query');
notifyManager.setNotifyFunction(mockInAct);

// React Native's lists render more cells from a real 50 ms timer after each
// update (updateCellsBatchingPeriod), which fires outside act() whenever a
// test is between steps then; a slow machine makes that likely. The timer
// calls the list's _updateCellsToRender (an arrow function, so bound), so each
// list gets one that runs in act(). A mock rather than a patch made here, so
// the lists of every module registry (jest.isolateModules) get it too.
type VirtualizedList = { _updateCellsToRender: () => void };
const mockUpdateListsInAct = (list: {
  _scheduleCellsToRenderUpdate?: (this: VirtualizedList) => void;
}) => {
  const schedule = list._scheduleCellsToRenderUpdate;
  if (!schedule) {
    throw new Error(
      'VirtualizedList no longer has _scheduleCellsToRenderUpdate: update jest/setupAfterEnv.ts',
    );
  }
  const wrapped = new WeakSet<VirtualizedList>();
  list._scheduleCellsToRenderUpdate = function () {
    if (!wrapped.has(this)) {
      wrapped.add(this);
      const update = this._updateCellsToRender;
      this._updateCellsToRender = () => mockInAct(update);
    }
    schedule.call(this);
  };
};
jest.mock('@react-native/virtualized-lists/Lists/VirtualizedList', () => {
  const actual = jest.requireActual(
    '@react-native/virtualized-lists/Lists/VirtualizedList',
  );
  mockUpdateListsInAct(actual.default.prototype);
  return actual;
});

// Every test starts on real timers, in English (en-US) with a 24-hour clock,
// whatever the test before it switched to.
const { mockClock, mockLocale } = require('./locale');
afterEach(() => {
  jest.useRealTimers();
  if (mockLocale.current !== 'en-US') {
    mockLocale.current = 'en-US';
  }
  if (!mockClock.uses24hourClock) {
    mockClock.uses24hourClock = true;
  }
});
