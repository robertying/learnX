import dayjs from 'dayjs';
import { AlarmMethod } from 'expo-calendar';
import { defaultSettings } from 'data/settings';
import { Assignment, Course, SettingsState } from 'data/types/state';
import {
  AssignmentEventInput,
  buildDeadlineAlert,
  buildAssignmentEventDetails,
  buildAssignmentEventInputs,
  buildAssignmentReminderDetails,
  buildCourseEventDetails,
  sortCalendarSources,
  dedupeAndSortICSEvents,
  findSyncedCalendars,
  findWrittenEvent,
  sanitizeLocation,
  toTimestamp,
  toICSEvent,
} from 'helpers/calendar/details';
import { hash } from 'helpers/text';
import { ICSEvent } from 'helpers/calendar/ics';

const settingsWith = (
  overrides: Partial<SettingsState> = {},
  alarms: Partial<SettingsState['alarms']> = {},
): SettingsState => ({
  ...defaultSettings,
  ...overrides,
  alarms: { ...defaultSettings.alarms, ...alarms },
});

const input = (
  overrides: Partial<AssignmentEventInput> = {},
): AssignmentEventInput => ({
  assignmentId: 'a1',
  title: 'Homework 1 · Calculus',
  note: 'Read chapter 2',
  dueDate: dayjs('2026-03-20T23:59:00+08:00'),
  completed: false,
  ...overrides,
});

describe('sanitizeLocation', () => {
  it('prefixes the full building name when the building is known', () => {
    expect(sanitizeLocation('六教6A017')).toBe('清华大学第六教学楼 六教6A017');
  });

  it('trims and returns unknown locations as they are', () => {
    expect(sanitizeLocation('  某楼101 ')).toBe('某楼101');
    expect(sanitizeLocation('101')).toBe('101');
    expect(sanitizeLocation('')).toBe('');
  });
});

describe('buildCourseEventDetails', () => {
  const event = {
    courseName: 'Calculus',
    start: '2026-03-10T08:00:00+08:00',
    end: '2026-03-10T09:35:00+08:00',
    location: '六教6A017',
  };

  it('builds a course event in Beijing time with the mapped location', () => {
    expect(buildCourseEventDetails(event, settingsWith())).toEqual({
      title: 'Calculus',
      startDate: new Date('2026-03-10T08:00:00+08:00'),
      endDate: new Date('2026-03-10T09:35:00+08:00'),
      timeZone: 'Asia/Shanghai',
      location: '清华大学第六教学楼 六教6A017',
      notes: '六教6A017',
      url: 'learnx://today',
      alarms: [],
    });
  });

  it('links the course it matches', () => {
    const courses = [
      { id: 'c1', name: 'Calculus', chineseName: 'Calculus' },
    ] as Course[];
    expect(buildCourseEventDetails(event, settingsWith(), courses).url).toBe(
      'learnx://course/c1',
    );
  });

  it('omits the location when asked to', () => {
    const details = buildCourseEventDetails(
      event,
      settingsWith({ courseEventOmitLocation: true }),
    );
    expect(details.location).toBeUndefined();
    expect(details.notes).toBe('六教6A017');
  });

  it('adds an alarm, 15 minutes before by default', () => {
    expect(
      buildCourseEventDetails(event, settingsWith({}, { courseAlarm: true }))
        .alarms,
    ).toEqual([{ relativeOffset: -15 }]);
    expect(
      buildCourseEventDetails(
        event,
        settingsWith({}, { courseAlarm: true, courseAlarmOffset: 5 }),
      ).alarms,
    ).toEqual([{ relativeOffset: -5 }]);
  });
});

describe('buildAssignmentReminderDetails', () => {
  const weekBefore = dayjs('2026-03-13T12:00:00+08:00');

  it('is due at the deadline, links the assignment, and has no alert', () => {
    const completionDate = dayjs('2026-03-12T10:00:00+08:00');
    expect(
      buildAssignmentReminderDetails(
        settingsWith(),
        input({ completed: true, completionDate }),
      ),
    ).toEqual({
      title: 'Homework 1 · Calculus',
      dueDate: new Date('2026-03-20T23:59:00+08:00'),
      alarms: [],
      timeZone: 'Asia/Shanghai',
      completed: true,
      completionDate: completionDate.toDate(),
      // Reminders shows the earliest alert's time, so the deadline opens the
      // notes, and the link only shows in them.
      notes:
        'Deadline: Fri, Mar 20, 2026 at 23:59\n\nRead chapter 2\n\nlearnx://assignment/a1',
      url: 'learnx://assignment/a1',
    });
  });

  it('has only the deadline and the link for notes when the assignment has none', () => {
    expect(
      buildAssignmentReminderDetails(settingsWith(), input({ note: '' })).notes,
    ).toBe('Deadline: Fri, Mar 20, 2026 at 23:59\n\nlearnx://assignment/a1');
  });

  it('alerts at the deadline, and early by the offset, a day by default', () => {
    const daily = buildAssignmentReminderDetails(
      settingsWith({}, { assignmentReminderAlarm: true }),
      input(),
      weekBefore,
    );
    expect(daily.dueDate).toEqual(new Date('2026-03-20T23:59:00+08:00'));
    expect(daily.alarms).toEqual([
      { relativeOffset: 0 },
      { relativeOffset: -24 * 60 },
    ]);
    const hourly = buildAssignmentReminderDetails(
      settingsWith(
        {},
        { assignmentReminderAlarm: true, assignmentReminderAlarmOffset: 60 },
      ),
      input(),
      weekBefore,
    );
    expect(hourly.alarms).toEqual([
      { relativeOffset: 0 },
      { relativeOffset: -60 },
    ]);
  });

  it('leaves out an early alert whose time has passed', () => {
    expect(
      buildAssignmentReminderDetails(
        settingsWith({}, { assignmentReminderAlarm: true }),
        input(),
        dayjs('2026-03-20T12:00:00+08:00'),
      ).alarms,
    ).toEqual([{ relativeOffset: 0 }]);
  });

  it('alerts only at the deadline with no minutes before', () => {
    const details = buildAssignmentReminderDetails(
      settingsWith(
        {},
        { assignmentReminderAlarm: true, assignmentReminderAlarmOffset: 0 },
      ),
      input(),
    );
    expect(details.alarms).toEqual([{ relativeOffset: 0 }]);
  });
});

describe('buildAssignmentEventDetails', () => {
  it('ends at the deadline and lasts 30 minutes by default', () => {
    expect(buildAssignmentEventDetails(settingsWith(), input())).toEqual({
      title: 'Homework 1 · Calculus',
      startDate: new Date('2026-03-20T23:29:00+08:00'),
      endDate: new Date('2026-03-20T23:59:00+08:00'),
      timeZone: 'Asia/Shanghai',
      notes: 'Read chapter 2',
      url: 'learnx://assignment/a1',
      alarms: [],
    });
  });

  it('uses the configured event length', () => {
    expect(
      buildAssignmentEventDetails(
        settingsWith({ calendarEventLength: 60 }),
        input(),
      ).startDate,
    ).toEqual(new Date('2026-03-20T22:59:00+08:00'));
  });

  it('marks completed assignments', () => {
    expect(
      buildAssignmentEventDetails(settingsWith(), input({ completed: true }))
        .title,
    ).toBe('✅ Homework 1 · Calculus');
  });

  it('adds the first and second alarms with their defaults', () => {
    const alarms = { assignmentCalendarAlarm: true };
    // Alerts count from the start, half an hour before the deadline.
    expect(
      buildAssignmentEventDetails(settingsWith({}, alarms), input()).alarms,
    ).toEqual([{ relativeOffset: -24 * 60 + 30, method: AlarmMethod.DEFAULT }]);
    expect(
      buildAssignmentEventDetails(
        settingsWith(
          {},
          {
            ...alarms,
            assignmentCalendarAlarmOffset: 120,
            assignmentCalendarSecondAlarm: true,
          },
        ),
        input(),
      ).alarms,
    ).toEqual([
      { relativeOffset: -90, method: AlarmMethod.DEFAULT },
      { relativeOffset: 0, method: AlarmMethod.DEFAULT },
    ]);
  });

  it('times alerts from the deadline whatever the event length', () => {
    const settings = settingsWith(
      { calendarEventLength: 60 },
      {
        assignmentCalendarAlarm: true,
        assignmentCalendarAlarmOffset: 120,
        assignmentCalendarSecondAlarm: true,
        assignmentCalendarSecondAlarmOffset: 15,
      },
    );
    // 15 minutes before the deadline is 45 minutes after the start.
    expect(
      buildAssignmentEventDetails(settings, input()).alarms?.map(
        a => a.relativeOffset,
      ),
    ).toEqual([-60, 45]);
  });

  it('keeps Android alerts at or before the start', () => {
    const { Platform } = require('react-native');
    jest.replaceProperty(Platform, 'OS', 'android');
    expect(buildDeadlineAlert(15, 60).relativeOffset).toBe(0);
    expect(buildDeadlineAlert(120, 60).relativeOffset).toBe(-60);
  });

  it('skips the second alarm without the first', () => {
    expect(
      buildAssignmentEventDetails(
        settingsWith({}, { assignmentCalendarSecondAlarm: true }),
        input(),
      ).alarms,
    ).toEqual([]);
  });

  it('drops alarms for completed assignments when asked to', () => {
    const alarms = {
      assignmentCalendarAlarm: true,
      assignmentCalendarSecondAlarm: true,
      assignmentCalendarNoAlarmIfComplete: true,
    };
    expect(
      buildAssignmentEventDetails(
        settingsWith({}, alarms),
        input({ completed: true }),
      ).alarms,
    ).toEqual([]);
    expect(
      buildAssignmentEventDetails(settingsWith({}, alarms), input()).alarms,
    ).toHaveLength(2);
  });
});

describe('buildAssignmentEventInputs', () => {
  const now = dayjs('2026-03-15T12:00:00+08:00');
  const course = { id: 'c1', name: 'Calculus' } as Course;
  const assignment = (overrides: Partial<Assignment>) =>
    ({
      id: 'a1',
      courseId: 'c1',
      title: 'Homework 1',
      description: '<p>Read <b>chapter 2</b></p>',
      deadline: '2026-03-20T23:59:00+08:00',
      submitted: false,
      ...overrides,
    }) as Assignment;

  it('maps open assignments to event inputs', () => {
    expect(buildAssignmentEventInputs([assignment({})], [course], now)).toEqual(
      [
        {
          assignmentId: 'a1',
          title: 'Homework 1 · Calculus',
          formerTitle: 'Homework 1 - Calculus',
          note: 'Read chapter 2',
          dueDate: dayjs('2026-03-20T23:59:00+08:00'),
          completed: false,
          completionDate: undefined,
        },
      ],
    );
  });

  it('carries the submit time as the completion date', () => {
    const [result] = buildAssignmentEventInputs(
      [
        assignment({
          submitted: true,
          submitTime: '2026-03-14T09:00:00+08:00',
        }),
      ],
      [course],
      now,
    );
    expect(result.completed).toBe(true);
    expect(result.completionDate?.toISOString()).toBe(
      '2026-03-14T01:00:00.000Z',
    );
  });

  it('skips past deadlines and unknown courses', () => {
    expect(
      buildAssignmentEventInputs(
        [
          assignment({ id: 'past', deadline: '2026-03-15T11:00:00+08:00' }),
          assignment({ id: 'orphan', courseId: 'c2' }),
          assignment({ id: 'kept' }),
        ],
        [course],
        now,
      ).map(i => i.assignmentId),
    ).toEqual(['kept']);
  });
});

describe('sortCalendarSources', () => {
  const google = { id: 'google', name: 'Google', type: 'caldav' };
  const iCloud = { id: 'icloud', name: 'iCloud', type: 'caldav' };
  const local = { id: 'local', name: 'Default', type: 'local' };
  const birthdays = { id: 'birthdays', name: 'Other', type: 'birthdays' };

  it("tries the default calendar's account, then iCloud, then the device", () => {
    expect(
      sortCalendarSources([birthdays, local, google, iCloud], {
        defaultSource: google,
      }),
    ).toEqual([google, iCloud, local]);
  });

  it('lists each account once', () => {
    expect(
      sortCalendarSources([local, iCloud], { defaultSource: iCloud }),
    ).toEqual([iCloud, local]);
  });

  it('tries the accounts that hold lists of the kind first', () => {
    const otherICloud = { id: 'icloud-2', name: 'iCloud', type: 'caldav' };
    expect(
      sortCalendarSources([otherICloud, local, iCloud], {
        inUse: [iCloud, iCloud],
      }),
    ).toEqual([iCloud, otherICloud, local]);
  });

  it('tries a used account not named iCloud before the device', () => {
    const renamed = { id: 'renamed', name: 'iCloud 云', type: 'caldav' };
    expect(
      sortCalendarSources([local, renamed], { inUse: [local, renamed] }),
    ).toEqual([local, renamed]);
    expect(sortCalendarSources([local, renamed], { inUse: [renamed] })).toEqual(
      [renamed, local],
    );
  });

  it('ignores a used account the event store no longer lists', () => {
    expect(sortCalendarSources([local], { inUse: [iCloud] })).toEqual([local]);
  });

  it('leaves out what is missing', () => {
    expect(sortCalendarSources([local])).toEqual([local]);
    expect(
      sortCalendarSources([birthdays], {
        defaultSource: { name: 'iCloud', type: 'caldav' },
      }),
    ).toEqual([]);
  });
});

describe('findSyncedCalendars', () => {
  it('matches by stored id or by title', () => {
    const calendars = [
      { id: '1', title: 'learnX 课表' },
      { id: '2', title: 'Renamed course calendar' },
      { id: '3', title: 'learnX 作业' },
      { id: '4', title: 'Renamed assignment calendar' },
      { id: '5', title: 'Personal' },
    ];
    const result = findSyncedCalendars(calendars, {
      courseCalendarId: '2',
      assignmentCalendarId: '4',
    });
    expect(result.courseCalendars.map(c => c.id)).toEqual(['1', '2']);
    expect(result.assignmentCalendars.map(c => c.id)).toEqual(['3', '4']);
  });
});

describe('findWrittenEvent', () => {
  const details = {
    title: 'Homework',
    startDate: new Date('2026-12-01T15:00:00Z'),
    endDate: new Date('2026-12-01T15:30:00Z'),
  };
  const event = (id: string, overrides: object = {}) => ({
    id,
    title: 'Homework',
    startDate: '2026-12-01T15:00:00.000Z',
    endDate: '2026-12-01T15:30:00.000Z',
    ...overrides,
  });
  const none = new Set<string>();

  it('prefers the event it was written to', () => {
    expect(
      findWrittenEvent([event('other'), event('e1')], details, 'e1', none),
    ).toBe('e1');
  });

  it('finds the event under a new id', () => {
    expect(findWrittenEvent([event('e2')], details, 'e1', none)).toBe('e2');
  });

  it("skips another assignment's event", () => {
    expect(
      findWrittenEvent(
        [event('e2'), event('e3')],
        details,
        'e1',
        new Set(['e2']),
      ),
    ).toBe('e3');
  });

  it('needs the title, start, and end to match', () => {
    expect(
      findWrittenEvent(
        [
          event('title', { title: 'Old' }),
          event('start', { startDate: '2026-12-01T14:00:00.000Z' }),
          event('end', { endDate: '2026-12-01T16:00:00.000Z' }),
        ],
        details,
        'title',
        none,
      ),
    ).toBeUndefined();
  });
});

describe('toTimestamp', () => {
  it('reads dates and strings, NaN for none', () => {
    expect(toTimestamp(new Date(5))).toBe(5);
    expect(toTimestamp('1970-01-01T00:00:00.007Z')).toBe(7);
    expect(toTimestamp(undefined)).toBeNaN();
  });
});

describe('toICSEvent', () => {
  const event = {
    id: 'evt-1',
    title: 'Calculus',
    startDate: '2026-03-10T00:00:00.000Z',
    endDate: new Date('2026-03-10T01:35:00.000Z'),
    allDay: false,
    location: 'Room 101',
    notes: 'Bring notes',
    url: undefined,
    alarms: [{ relativeOffset: -15 }, {}],
  };

  it('keeps assignment event ids as uids', () => {
    expect(toICSEvent(event, false)).toEqual({
      uid: 'evt-1@learnx',
      title: 'Calculus',
      startDate: new Date('2026-03-10T00:00:00.000Z'),
      endDate: new Date('2026-03-10T01:35:00.000Z'),
      allDay: false,
      location: 'Room 101',
      notes: 'Bring notes',
      url: undefined,
      alarmOffsets: [-15],
    });
  });

  it('derives course uids from start time and title', () => {
    const uid = toICSEvent(event, true).uid;
    expect(uid).toBe(
      `course-${Date.parse('2026-03-10T00:00:00.000Z')}-${hash('Calculus')}@learnx`,
    );
    expect(toICSEvent({ ...event, id: 'evt-2' }, true).uid).toBe(uid);
  });
});

describe('dedupeAndSortICSEvents', () => {
  const ics = (uid: string, start: string, title = uid): ICSEvent => ({
    uid,
    title,
    startDate: new Date(start),
    endDate: new Date(start),
  });

  it('keeps the first event per uid and sorts by start', () => {
    expect(
      dedupeAndSortICSEvents([
        ics('b', '2026-03-12T00:00:00Z'),
        ics('a', '2026-03-11T00:00:00Z', 'first'),
        ics('a', '2026-03-11T00:00:00Z', 'second'),
        ics('c', '2026-03-10T00:00:00Z'),
      ]).map(e => e.title),
    ).toEqual(['c', 'first', 'b']);
  });
});
