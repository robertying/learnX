import { AppState, type AppStateStatus } from 'react-native';
import DeviceInfo from 'constants/DeviceInfo';
import type { UpcomingClass } from 'helpers/upNext';
import {
  cancelClassActivities,
  getLiveActivityPermission,
  MAX_CLASSES_WITH_ACTIVITIES,
  syncClassActivities,
} from 'services/classActivities';
import { planClassReminders } from 'services/classReminders';
import classActivity from 'widgets/ClassActivity';
import type { ClassActivityProps } from 'widgets/props';
import { mockLocale } from 'test-utils/locale';

const now = Date.parse('2026-11-09T00:00:00Z');
const minute = 60 * 1000;

const upcoming = (
  key: string,
  startsIn: number,
  overrides: Partial<UpcomingClass> = {},
): UpcomingClass => ({
  key,
  courseName: `Course ${key}`,
  courseId: key,
  location: '六教6A414',
  start: now + startsIn * minute,
  end: now + (startsIn + 95) * minute,
  ...overrides,
});

const on = {
  classReminders: true,
  classReminderOffset: 15,
  classLiveActivity: true,
};

const factory = jest.mocked(classActivity);

/** The keys of the classes whose activity comes in place of their reminder. */
const sync = async (...args: Parameters<typeof syncClassActivities>) =>
  (await syncClassActivities(...args)).scheduled;

/** What the system holds, as `schedule` adds to it and `end` takes away. */
let held: {
  props: ClassActivityProps;
  state: 'pending' | 'active' | 'stale';
}[] = [];

const list = () =>
  held.map(
    ({ props, state }) =>
      `${props.classes.map(c => c.courseName).join(' + ')} ${props.phase} ${state}`,
  );

const setAppState = (state: AppStateStatus) => {
  AppState.currentState = state;
};

/** Updates the app, for which iOS drops every activity. */
const updateApp = () => {
  held = [];
  factory.schedule.mockClear();
};

beforeEach(() => {
  jest.useFakeTimers({ now });
  held = [];
  jest.spyOn(DeviceInfo, 'hasScheduledLiveActivities').mockReturnValue(true);
  setAppState('active');
  factory.canSchedule.mockReturnValue(true);
  const toActivity = (item: (typeof held)[number]) =>
    ({
      getProps: () => item.props,
      getState: () => item.state,
      end: async () => {
        // iOS takes a moment, and holds the activity's place until then.
        for (let turn = 0; turn < 20; turn += 1) {
          await Promise.resolve();
        }
        held = held.filter(other => other !== item);
      },
    }) as never;
  factory.schedule.mockReset().mockImplementation((props, { alert }) => {
    // With no alert, it starts at once.
    held.push({ props, state: alert ? 'pending' : 'active' });
    return toActivity(held.at(-1)!);
  });
  factory.getInstances.mockImplementation(() => held.map(toActivity));
});

it('schedules both activities of a class, the first in place of its reminder', async () => {
  const reminded = await sync([upcoming('a', 60)], on);

  expect(reminded).toEqual(new Set(['a']));
  expect(factory.schedule).toHaveBeenCalledTimes(2);
  const [[before, first], [during, second]] = factory.schedule.mock.calls;
  expect(before).toMatchObject({
    phase: 'before',
    classes: [
      {
        courseName: 'Course a',
        location: '六教6A414',
        building: '六教',
        room: '6A414',
      },
    ],
    from: now + 45 * minute,
    start: now + 60 * minute,
    end: now + 155 * minute,
  });
  expect(first).toMatchObject({
    startDate: new Date(now + 45 * minute),
    staleDate: new Date(now + 60 * minute),
    url: 'learnx://course/a',
  });
  // The reminder's sound, then none.
  expect(first.alert).not.toHaveProperty('sound');
  expect(first.alert?.body).toContain('Course a');
  expect(during.phase).toBe('during');
  expect(second).toMatchObject({
    startDate: new Date(now + 60 * minute),
    staleDate: new Date(now + 155 * minute),
    alert: { sound: 'silence.wav' },
  });
});

it('opens Today for a class without a course', async () => {
  await sync([upcoming('a', 60, { courseId: undefined })], on);
  expect(factory.schedule.mock.calls[0][1].url).toBe('learnx://today');
});

it("clears the class's own reminder, whatever time it was set to", async () => {
  const [a, b] = [upcoming('a', 60), upcoming('b', 160)];
  await sync([a, b], on);
  const [reminderA, reminderB] = [15, 130].flatMap(classReminderOffset =>
    planClassReminders([a, b], {
      settings: { classReminders: true, classReminderOffset },
      now: now - 24 * 60 * minute,
    }).map(({ identifier }) => identifier),
  );
  for (const [props, { clearsNotifications }] of factory.schedule.mock.calls) {
    const isA = props.classes[0].courseName === a.courseName;
    const isCleared = (reminder: string) =>
      clearsNotifications!.some(prefix => reminder.startsWith(prefix));
    expect(isCleared(reminderA)).toBe(isA);
    expect(isCleared(reminderB)).toBe(!isA);
  }
});

describe('with two classes that start together', () => {
  const a = upcoming('a', 60);
  const b = upcoming('b', 60, { end: now + 205 * minute });

  it('counts down to both in one, in place of both reminders', async () => {
    expect(await sync([a, b], on)).toEqual(new Set(['a', 'b']));
    expect(list()).toEqual([
      'Course a + Course b before pending',
      'Course a during pending',
      'Course b during pending',
    ]);
    const [[, before], [, duringA]] = factory.schedule.mock.calls;
    expect(before.url).toBe('learnx://today');
    expect(before.alert?.body).toMatch(/Course a.*\nCourse b/);
    expect(before.clearsNotifications).toHaveLength(2);
    expect(duringA.url).toBe('learnx://course/a');
    expect(duringA.clearsNotifications).toHaveLength(1);
  });

  it('keeps each one showing until its own class is over', async () => {
    await sync([a, b], on);
    held.shift();
    held.forEach(item => (item.state = 'active'));
    jest.setSystemTime(now + 160 * minute);
    await sync([a, b], on);
    expect(list()).toEqual(['Course b during active']);
  });

  it('ends the one they share when either moves', async () => {
    await sync([a, b], on);
    held[0].state = 'active';
    jest.setSystemTime(now + 46 * minute);
    await sync([a, { ...b, location: '六教6B101' }], on);
    expect(list()).toEqual([
      'Course a during pending',
      'Course b during pending',
    ]);
  });
});

it('leaves what is scheduled as it is', async () => {
  await sync([upcoming('a', 60)], on);
  factory.schedule.mockClear();
  // In the background too, where nothing can be scheduled.
  setAppState('background');

  expect(await sync([upcoming('a', 60)], on)).toEqual(new Set(['a']));
  expect(factory.schedule).not.toHaveBeenCalled();
  expect(list()).toEqual([
    'Course a before pending',
    'Course a during pending',
  ]);
});

it('schedules them again in another language only while the app is open', async () => {
  await sync([upcoming('a', 60)], on);
  const written = held[0].props.next;
  mockLocale.current = 'zh';

  setAppState('background');
  expect(await sync([upcoming('a', 60)], on)).toEqual(new Set(['a']));
  expect(held.map(({ props }) => props.next)).toEqual([written, written]);

  setAppState('active');
  await sync([upcoming('a', 60)], on);
  expect(held.map(({ props }) => props.next)).toEqual(['下一节课', '下一节课']);
});

it('ends a second copy of a scheduled one', async () => {
  await sync([upcoming('a', 60)], on);
  held.push({ ...held[0] });
  await sync([upcoming('a', 60)], on);
  expect(list()).toHaveLength(2);
});

it('gives a class moved in the background its reminder until the app opens', async () => {
  await sync([upcoming('a', 60)], on);
  setAppState('background');

  const moved = [upcoming('a', 300)];
  expect(await sync(moved, on)).toEqual(new Set());
  expect(list()).toEqual([]);

  setAppState('active');
  expect(await sync(moved, on)).toEqual(new Set(['a']));
  expect(list()).toHaveLength(2);
});

it('schedules them for a new reminder time on the way out of the app', async () => {
  await sync([upcoming('a', 60)], on);
  setAppState('inactive');
  expect(
    await sync([upcoming('a', 60)], {
      ...on,
      classReminderOffset: 30,
    }),
  ).toEqual(new Set(['a']));
  expect(held.map(({ props }) => props.from)).toEqual([
    now + 60 * minute,
    now + 30 * minute,
  ]);
});

it('keeps the one during a class when the reminder time changes in the background', async () => {
  await sync([upcoming('a', 60)], on);
  setAppState('background');
  const earlier = { ...on, classReminderOffset: 30 };
  // The one before it can't be scheduled again, so its reminder comes.
  expect(await sync([upcoming('a', 60)], earlier)).toEqual(new Set());
  expect(list()).toEqual(['Course a during pending']);

  setAppState('active');
  expect(await sync([upcoming('a', 60)], earlier)).toEqual(new Set(['a']));
  expect(list()).toHaveLength(2);
});

it('gives a class both activities or its reminder when iOS takes no more', async () => {
  const add = factory.schedule.getMockImplementation()!;
  factory.schedule.mockImplementation((...args) => {
    if (held.length === 3) {
      throw new Error('targetMaximumExceeded');
    }
    return add(...args);
  });
  expect(
    await sync([upcoming('a', 60), upcoming('b', 300), upcoming('c', 600)], on),
  ).toEqual(new Set(['a']));
  // The first of the second class's is taken back, and iOS isn't asked again
  // for the class left.
  expect(list()).toEqual([
    'Course a before pending',
    'Course a during pending',
  ]);
  expect(factory.schedule).toHaveBeenCalledTimes(4);
});

describe('with five places', () => {
  const classes = Array.from({ length: 6 }, (_, i) =>
    upcoming(`c${i}`, 200 + i * 300),
  );

  beforeEach(() => {
    const add = factory.schedule.getMockImplementation()!;
    factory.schedule.mockImplementation((...args) => {
      if (held.length === 5) {
        throw new Error('targetMaximumExceeded');
      }
      return add(...args);
    });
  });

  it('gives the nearest classes the places later ones held', async () => {
    // As when typing 130 slowly: too short for one before a class at first.
    await sync(classes, { ...on, classReminderOffset: 1 });
    expect(list()).toEqual(
      [0, 1, 2, 3, 4].map(i => `Course c${i} during pending`),
    );

    expect(await sync(classes, { ...on, classReminderOffset: 130 })).toEqual(
      new Set(['c0', 'c1']),
    );
    expect(list().sort()).toEqual([
      'Course c0 before pending',
      'Course c0 during pending',
      'Course c1 before pending',
      'Course c1 during pending',
    ]);
  });

  it('ends no later ones when the app has just left', async () => {
    await sync(classes, { ...on, classReminderOffset: 1 });
    factory.schedule.mockImplementation(() => {
      setAppState('background');
      throw new Error('Target is not foreground');
    });
    expect(await sync(classes, { ...on, classReminderOffset: 130 })).toEqual(
      new Set(),
    );
    expect(list()).toHaveLength(5);
  });
});

it('keeps the ones showing until their class is over', async () => {
  await sync([upcoming('a', 60)], on);
  held[0].state = 'stale';
  held[1].state = 'active';
  jest.setSystemTime(now + 70 * minute);
  await sync([upcoming('a', 60)], on);
  expect(list()).toEqual(['Course a before stale', 'Course a during active']);

  jest.setSystemTime(now + 156 * minute);
  await sync([upcoming('a', 60)], on);
  expect(list()).toEqual([]);
});

it.each([
  ['before', 45],
  ['during', 60],
])(
  'leaves the one %s a class alone while iOS is about to start it',
  async (phase, startsIn) => {
    await sync([upcoming('a', 60)], on);
    held = held.filter(({ props }) => props.phase === phase);
    factory.schedule.mockClear();
    jest.setSystemTime(now + startsIn * minute + 3000);

    await sync([upcoming('a', 60)], on);
    expect(list()).toContain(`Course a ${phase} pending`);
    expect(
      factory.schedule.mock.calls.filter(([props]) => props.phase === phase),
    ).toEqual([]);

    // Not if its class is gone.
    await sync([], on);
    expect(list()).toEqual([]);
  },
);

it('still gives reminders when one is gone before it can be ended', async () => {
  await sync([upcoming('a', 60), upcoming('b', 300)], on);
  const [gone] = factory.getInstances();
  gone.end = () => Promise.reject(new Error('Live Activity not found'));
  factory.getInstances.mockReturnValueOnce([
    gone,
    ...factory.getInstances().slice(1),
  ]);
  // The class of the one that's gone is no longer there.
  expect(await sync([upcoming('b', 300)], on)).toEqual(new Set(['b']));
});

it("doesn't count one iOS won't end as showing for a class it no longer has", async () => {
  await sync([upcoming('a', 60)], on);
  held[0].state = 'active';
  jest.setSystemTime(now + 46 * minute);
  const activities = factory.getInstances();
  activities[0].end = () =>
    Promise.reject(new Error('Live Activity not found'));
  factory.getInstances.mockReturnValue(activities);
  const moved = [upcoming('a', 60, { location: '六教6B101' })];
  expect((await syncClassActivities(moved, on)).showing).toEqual(new Set());
});

it('leaves one alone that it cannot read', async () => {
  const unreadable = {
    getProps: () => null,
    getState: () => 'active',
    end: jest.fn(),
  };
  factory.getInstances.mockReturnValue([unreadable] as never);
  const { showing } = await syncClassActivities([upcoming('a', 60)], on);
  expect(unreadable.end).not.toHaveBeenCalled();
  expect(showing).toEqual(new Set());
});

it('ends one showing whose class moved', async () => {
  await sync([upcoming('a', 60)], on);
  held[0].state = 'active';
  jest.setSystemTime(now + 46 * minute);
  await sync([upcoming('a', 60, { location: '六教6B101' })], on);
  expect(list()).toEqual(['Course a during pending']);
  expect(held[0].props.classes[0].room).toBe('6B101');
});

it.each([
  ['the switch is off', () => ({ ...on, classLiveActivity: false })],
  ['class reminders are off', () => ({ ...on, classReminders: false })],
  [
    'Live Activities are off in Settings',
    () => {
      factory.canSchedule.mockReturnValue(false);
      return on;
    },
  ],
])('ends them all when %s', async (_, turnOff) => {
  await sync([upcoming('a', 60)], on);
  held[0].state = 'active';
  expect(await sync([upcoming('a', 60)], turnOff())).toEqual(new Set());
  expect(list()).toEqual([]);
});

it('tells which classes have theirs showing', async () => {
  const classes = [upcoming('a', 60), upcoming('b', 300)];
  expect((await syncClassActivities(classes, on)).showing).toEqual(new Set());
  held[0].state = 'active';
  jest.setSystemTime(now + 46 * minute);
  expect(await syncClassActivities(classes, on)).toEqual({
    scheduled: new Set(['b']),
    showing: new Set(['a']),
  });
});

describe('after an update of the app', () => {
  const a = upcoming('a', 60);

  it('starts the one before a class again, with no alert', async () => {
    await sync([a], on);
    const [before] = held;
    const [, { alert: _alert, ...options }] = factory.schedule.mock.calls[0];
    before.state = 'active';
    jest.setSystemTime(now + 46 * minute);
    await sync([a], on);
    updateApp();

    const { showing } = await syncClassActivities([a], on);
    expect(list()).toEqual([
      'Course a before active',
      'Course a during pending',
    ]);
    expect(factory.schedule.mock.calls[0]).toEqual([before.props, options]);
    expect(showing).toEqual(new Set(['a']));

    // Once: swiped away, it stays away.
    held.shift();
    await sync([a], on);
    expect(list()).toEqual(['Course a during pending']);
  });

  it('starts one again that was still scheduled when the update came', async () => {
    await sync([a], on);
    updateApp();
    jest.setSystemTime(now + 70 * minute);
    await sync([a], on);
    expect(list()).toEqual(['Course a during active']);
  });

  it('waits until the app is open', async () => {
    await sync([a], on);
    updateApp();
    jest.setSystemTime(now + 50 * minute);
    setAppState('background');
    await sync([a], on);
    expect(list()).toEqual([]);

    setAppState('active');
    await sync([a], on);
    expect(list()).toContain('Course a before active');
  });

  it('starts the one before a class again once the class before is over', async () => {
    const b = upcoming('b', 160);
    await sync([a, b], on);
    updateApp();
    jest.setSystemTime(now + 156 * minute);
    // The class before is over, so it's no longer among them.
    await sync([b], on);
    expect(list()).toEqual([
      'Course b before active',
      'Course b during pending',
    ]);
  });

  it('starts no second one where iOS kept the first', async () => {
    await sync([a], on);
    held[0].state = 'active';
    jest.setSystemTime(now + 50 * minute);
    await sync([a], on);
    expect(list()).toEqual([
      'Course a before active',
      'Course a during pending',
    ]);
  });

  it.each([
    ['its class is gone', 50, [], on],
    ['it would show for a moment only', 59, [a], on],
    ['they are off', 50, [a], { ...on, classLiveActivity: false }],
  ])('starts none again when %s', async (_, minutes, classes, settings) => {
    await sync([a], on);
    updateApp();
    jest.setSystemTime(now + minutes * minute);
    await sync(classes, settings);
    expect(list().filter(item => !item.endsWith('pending'))).toEqual([]);
  });

  it('still schedules the ones ahead when iOS refuses it', async () => {
    await sync([a], on);
    updateApp();
    jest.setSystemTime(now + 50 * minute);
    factory.schedule.mockImplementationOnce(() => {
      throw new Error('refused');
    });
    await sync([a], on);
    expect(list()).toEqual(['Course a during pending']);
  });

  it('starts it once they are turned on, too', async () => {
    jest.setSystemTime(now + 50 * minute);
    await sync([a], { ...on, classReminders: false });
    expect(list()).toEqual([]);
    await sync([a], on);
    expect(list()).toContain('Course a before active');
  });

  it('starts it again after logging out and in too', async () => {
    await sync([a], on);
    await cancelClassActivities();
    jest.setSystemTime(now + 50 * minute);
    await sync([a], on);
    expect(list()).toContain('Course a before active');
  });
});

it('schedules only the next classes', async () => {
  const many = Array.from({ length: 20 }, (_, i) =>
    upcoming(`c${i}`, 60 + i * 200),
  );
  await sync(many, on);
  expect(held).toHaveLength(MAX_CLASSES_WITH_ACTIVITIES * 2);
});

it('ends them all when logging out', async () => {
  await sync([upcoming('a', 60)], on);
  await cancelClassActivities();
  expect(list()).toEqual([]);
});

it('tells whether the system allows them, or null where it has none', () => {
  expect(getLiveActivityPermission()).toBe(true);
  factory.canSchedule.mockReturnValue(false);
  expect(getLiveActivityPermission()).toBe(false);
  jest.spyOn(DeviceInfo, 'hasScheduledLiveActivities').mockReturnValue(false);
  expect(getLiveActivityPermission()).toBeNull();
});

it('does nothing before iOS 26 and on Mac', async () => {
  jest.spyOn(DeviceInfo, 'hasScheduledLiveActivities').mockReturnValue(false);
  factory.getInstances.mockClear();
  expect(await sync([upcoming('a', 60)], on)).toEqual(new Set());
  await cancelClassActivities();
  expect(factory.getInstances).not.toHaveBeenCalled();
  expect(factory.schedule).not.toHaveBeenCalled();
});
