import { Platform } from 'react-native';
import { Assignment } from 'data/types/state';
import { CJK_GAP } from 'helpers/cjk';
import { mockClock, mockLocale } from 'test-utils/locale';
import DeviceInfo from 'constants/DeviceInfo';
import {
  buildClassActivityProps,
  getClassActivityFactory,
  updateDeadlineWidget,
  updateUpNextWidget,
} from 'widgets';
import classActivity from 'widgets/ClassActivity';
import iosWidget from 'widgets/Deadlines';
import androidWidget from 'widgets/Deadlines.android';
import iosUpNext from 'widgets/UpNext';
import androidUpNext from 'widgets/UpNext.android';

const assignment = (id: string, deadline: string) =>
  ({
    id,
    deadline,
    title: `Assignment ${id}`,
    courseId: 'course',
    courseName: 'Course',
    submitted: false,
  }) as Assignment;

const assignments = [
  assignment('b', '2026-03-17T00:00:00Z'),
  assignment('a', '2026-03-16T00:00:00Z'),
];
const options = { hiddenCourses: [], archived: [] };

describe('updateDeadlineWidget', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-03-15T12:00:00Z') });
  });

  afterEach(() => {
    // Clears what was last sent, so each test sends.
    updateDeadlineWidget([], options);
  });

  it('gives iOS an entry now and one as each deadline changes color or passes', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    updateDeadlineWidget(assignments, options);

    const [entries] = jest.mocked(iosWidget.updateTimeline).mock.calls[0];
    expect(entries.map(e => e.date.toISOString())).toEqual([
      '2026-03-15T12:00:00.000Z',
      // b turns orange (midnight in Shanghai), then red as a passes.
      '2026-03-15T16:00:00.000Z',
      '2026-03-16T00:00:00.000Z',
      '2026-03-17T00:00:00.000Z',
    ]);
    expect(entries.map(e => e.props.deadlines.map(d => d.id))).toEqual([
      ['a', 'b'],
      ['a', 'b'],
      ['b'],
      [],
    ]);
    expect(entries[0].props).toMatchObject({
      total: 2,
      title: 'Deadlines',
      empty: 'Nothing due',
    });
    expect(androidWidget.updateSnapshot).not.toHaveBeenCalled();
  });

  it('gives Android a snapshot with formatted due times', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    updateDeadlineWidget(assignments, options);

    const [props] = jest.mocked(androidWidget.updateSnapshot).mock.calls[0];
    expect(props.deadlines.map(d => d.id)).toEqual(['a', 'b']);
    expect(props.deadlines[0].due).toMatch(/^Mar 16, \d\d:\d\d$/);
    expect(iosWidget.updateTimeline).not.toHaveBeenCalled();
  });

  const many = Array.from({ length: 12 }, (_, i) =>
    assignment(`a${i}`, `2026-03-${String(16 + i).padStart(2, '0')}T00:00:00Z`),
  );

  it('gives Android more deadlines than it shows, to drop passed ones', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    updateDeadlineWidget(many, options);

    const [props] = jest.mocked(androidWidget.updateSnapshot).mock.calls[0];
    expect(props.deadlines).toHaveLength(10);
    expect(props.total).toBe(12);
  });

  it('gives iOS as many deadlines as a large widget shows', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    updateDeadlineWidget(many, options);

    const [entries] = jest.mocked(iosWidget.updateTimeline).mock.calls[0];
    expect(entries[0].props.deadlines).toHaveLength(10);
    expect(entries[0].props.total).toBe(12);
  });

  it('skips an iOS timeline that would show the same, even later on', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    updateDeadlineWidget(assignments, options);
    // A favorite changes the list, not what the widget shows.
    jest.setSystemTime(new Date('2026-03-15T13:00:00Z'));
    updateDeadlineWidget(
      assignments.map(a => ({ ...a, bookmarked: true })),
      options,
    );
    expect(iosWidget.updateTimeline).toHaveBeenCalledTimes(1);

    // Past the first change (b turning orange), the timeline moves on.
    jest.setSystemTime(new Date('2026-03-15T17:00:00Z'));
    updateDeadlineWidget(assignments, options);
    expect(iosWidget.updateTimeline).toHaveBeenCalledTimes(2);

    updateDeadlineWidget(assignments, { ...options, archived: ['a'] });
    expect(iosWidget.updateTimeline).toHaveBeenCalledTimes(3);
  });

  it('gives Android a snapshot once for the same props', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    updateDeadlineWidget(assignments, options);
    updateDeadlineWidget([...assignments], options);
    expect(androidWidget.updateSnapshot).toHaveBeenCalledTimes(1);

    updateDeadlineWidget(assignments.slice(1), options);
    expect(androidWidget.updateSnapshot).toHaveBeenCalledTimes(2);
  });

  it('empties the widget when there are no assignments', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    updateDeadlineWidget(assignments, options);
    updateDeadlineWidget([], options);

    expect(androidWidget.updateSnapshot).toHaveBeenCalledWith(
      expect.objectContaining({ deadlines: [], total: 0 }),
    );
  });
});

describe('updateUpNextWidget', () => {
  const at = (time: string) =>
    new Date(`2026-03-16T${time}:00+08:00`).getTime();
  const classes = [
    {
      key: 'calculus',
      courseName: 'Calculus',
      courseId: 'c1',
      location: '六教6A414',
      start: at('08:00'),
      end: at('09:35'),
    },
    {
      key: 'physics',
      courseName: 'Physics',
      location: '',
      start: at('13:30'),
      end: at('15:05'),
    },
  ];

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-03-15T20:00:00+08:00') });
  });

  afterEach(() => {
    // Clears what was last sent, so each test sends.
    updateUpNextWidget();
  });

  it('gives iOS the same props at Beijing midnight and each class start and end', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    updateUpNextWidget(classes);

    const [entries] = jest.mocked(iosUpNext.updateTimeline).mock.calls[0];
    expect(entries.map(e => e.date.getTime())).toEqual([
      new Date('2026-03-15T20:00:00+08:00').getTime(),
      at('00:00'),
      at('08:00'),
      at('09:35'),
      at('13:30'),
      at('15:05'),
    ]);
    expect(new Set(entries.map(e => e.props)).size).toBe(1);
    expect(entries[0].props).toMatchObject({
      title: 'Next Class',
      next: 'Next Class',
      url: 'learnx://today',
      locale: 'en',
      classes: [
        {
          courseName: 'Calculus',
          time: '08:00–09:35',
          startTime: '08:00',
          tomorrow: 'Tomorrow 08:00–09:35',
          tomorrowStart: 'Tomorrow 08:00',
          weekday: 'Mon 08:00–09:35',
          weekdayStart: 'Mon 08:00',
          day: 'Mon 3/16 08:00–09:35',
          dayStart: 'Mon 3/16 08:00',
          url: 'learnx://course/c1',
        },
        { courseName: 'Physics', time: '13:30–15:05' },
      ],
    });
    expect(entries[0].props).not.toHaveProperty('deadlines');
    expect(entries[0].props.classes[1]).not.toHaveProperty('url');
  });

  it('gives Android props without undefined values, which it rejects', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    updateUpNextWidget(classes);
    const [props] = jest.mocked(androidUpNext.updateSnapshot).mock.calls[0];
    const undefinedPaths = (value: unknown, path: string): string[] =>
      value === undefined
        ? [path]
        : typeof value === 'object' && value !== null
          ? Object.entries(value).flatMap(([key, v]) =>
              undefinedPaths(v, `${path}.${key}`),
            )
          : [];
    expect(undefinedPaths(props, 'props')).toEqual([]);
  });

  it("tells iOS to draw the countdowns in Chinese when that's the app's language", () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    jest
      .spyOn(
        require('helpers/i18n') as typeof import('helpers/i18n'),
        'isLocaleChinese',
      )
      .mockReturnValue(true);
    updateUpNextWidget(classes);
    const [entries] = jest.mocked(iosUpNext.updateTimeline).mock.calls[0];
    expect(entries[0].props).toMatchObject({ locale: 'zh_Hans' });
  });

  it('writes the days in Chinese with no space after 明天', () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    mockLocale.current = 'zh-CN';
    mockClock.uses24hourClock = false;
    updateUpNextWidget(classes);
    const [entries] = jest.mocked(iosUpNext.updateTimeline).mock.calls[0];
    expect(entries[0].props.classes[0]).toMatchObject({
      tomorrow: '明天上午8:00–9:35',
      tomorrowStart: '明天上午8:00',
      weekday: '周一 上午8:00–9:35',
      day: '3月16日 周一 上午8:00–9:35',
    });
  });

  it('adds the gap Android leaves out between Chinese and digits', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    mockLocale.current = 'zh-CN';
    updateUpNextWidget(classes);
    const [props] = jest.mocked(androidUpNext.updateSnapshot).mock.calls[0];
    expect(props.classes[0]).toMatchObject({
      tomorrow: `明天${CJK_GAP}08:00–09:35`,
    });
  });

  it('gives Android a snapshot, once for the same props', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    updateUpNextWidget(classes);
    updateUpNextWidget(classes);

    expect(androidUpNext.updateSnapshot).toHaveBeenCalledTimes(1);
    expect(iosUpNext.updateTimeline).not.toHaveBeenCalled();
  });

  it('empties the widget when given nothing', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    updateUpNextWidget(classes);
    updateUpNextWidget();

    expect(androidUpNext.updateSnapshot).toHaveBeenLastCalledWith(
      expect.objectContaining({ classes: [] }),
    );
  });
});

describe('the class Live Activity', () => {
  it('is only where iOS can schedule it', () => {
    const scheduled = jest
      .spyOn(DeviceInfo, 'hasScheduledLiveActivities')
      .mockReturnValue(true);
    expect(getClassActivityFactory()).toBe(classActivity);
    scheduled.mockReturnValue(false);
    expect(getClassActivityFactory()).toBeUndefined();
  });

  it("is written in the widget's words, in the app's language", () => {
    mockLocale.current = 'zh';
    const start = Date.parse('2026-03-16T01:50:00Z');
    const end = Date.parse('2026-03-16T03:25:00Z');
    const from = start - 15 * 60 * 1000;
    const upcoming = {
      key: 'a',
      courseName: '大学物理',
      location: '六教6A414',
      start,
      end,
    };
    expect(
      buildClassActivityProps({ phase: 'before', classes: [upcoming], from }),
    ).toEqual({
      phase: 'before',
      classes: [
        {
          courseName: '大学物理',
          location: '六教6A414',
          building: '六教',
          room: '6A414',
          end,
        },
      ],
      time: expect.stringMatching(/9:50–11:25$/),
      from,
      start,
      end,
      next: '下一节课',
      now: '正在上课',
      ended: '已下课',
      startsIn: '距上课',
      endsIn: '距下课',
    });

    // Classes that end apart share only their start.
    const later = { ...upcoming, key: 'b', end: end + 50 * 60 * 1000 };
    const { time, end: lastEnd } = buildClassActivityProps({
      phase: 'before',
      classes: [later, upcoming],
      from,
    });
    expect(time).toMatch(/9:50$/);
    expect(lastEnd).toBe(later.end);
  });
});

describe('a widget that is missing or fails', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-03-15T12:00:00Z') });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    updateUpNextWidget();
    updateDeadlineWidget([], options);
  });

  it('does nothing where there are no widgets', () => {
    jest.replaceProperty(Platform, 'OS', 'web' as never);
    updateDeadlineWidget(assignments, options);
    updateUpNextWidget([]);
    for (const widget of [iosWidget, androidWidget, iosUpNext, androidUpNext]) {
      expect(widget.updateSnapshot).not.toHaveBeenCalled();
      expect(widget.updateTimeline).not.toHaveBeenCalled();
    }
  });

  it('throws for the caller to report, and sends again next time', () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    jest.mocked(androidWidget.updateSnapshot).mockImplementationOnce(() => {
      throw new Error('no widget host');
    });
    expect(() => updateDeadlineWidget(assignments, options)).toThrow(
      'no widget host',
    );
    updateDeadlineWidget(assignments, options);
    expect(androidWidget.updateSnapshot).toHaveBeenCalledTimes(2);

    jest.mocked(androidUpNext.updateSnapshot).mockImplementationOnce(() => {
      throw new Error('no widget host');
    });
    const classes = [
      { key: 'a', courseName: 'A', location: '', start: 1, end: 2 },
    ];
    expect(() => updateUpNextWidget(classes)).toThrow('no widget host');
    updateUpNextWidget(classes);
    expect(androidUpNext.updateSnapshot).toHaveBeenCalledTimes(2);
  });
});
