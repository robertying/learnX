import { ClassSession } from 'helpers/schedule';
import { getUpcomingClasses, getUpNextTimes } from 'helpers/upNext';

const at = (time: string) => new Date(`2026-11-09T${time}:00+08:00`).getTime();

const session = (
  courseName: string,
  start: string,
  end: string,
  key = `${courseName}:${start}`,
): ClassSession => ({
  key,
  courseName,
  courseId: courseName.toLowerCase(),
  location: '六教6A414',
  start: at(start),
  end: at(end),
});

describe('getUpcomingClasses', () => {
  const sessions = [
    session('Physics', '13:30', '15:05'),
    session('Calculus', '08:00', '09:35'),
    session('Algebra', '09:50', '12:15'),
  ];

  it('keeps the class going on and the ones after it, earliest first', () => {
    expect(
      getUpcomingClasses(sessions, { now: at('10:00') }).map(c => c.courseName),
    ).toEqual(['Algebra', 'Physics']);
  });

  it('drops a class once it has ended', () => {
    expect(
      getUpcomingClasses(sessions, { now: at('12:15') }).map(c => c.courseName),
    ).toEqual(['Physics']);
  });

  it('lists a class from overlapping weeks once', () => {
    const again = session('Physics', '13:30', '15:05', 'other-key');
    expect(
      getUpcomingClasses([...sessions, again], { now: at('07:00') }),
    ).toHaveLength(3);
  });

  it('keeps only plain values', () => {
    expect(getUpcomingClasses(sessions, { now: at('15:00') })).toEqual([
      {
        key: 'Physics:13:30',
        courseName: 'Physics',
        courseId: 'physics',
        location: '六教6A414',
        start: at('13:30'),
        end: at('15:05'),
      },
    ]);
  });
});

describe('getUpNextTimes', () => {
  it('changes from date to weekday, tomorrow and today at Beijing midnight', () => {
    const now = Date.parse('2026-11-01T23:50:00+08:00');
    const classes = [{ start: at('08:00'), end: at('09:35') }];
    expect(getUpNextTimes(classes, { now })).toEqual([
      now,
      Date.parse('2026-11-03T00:00:00+08:00'),
      Date.parse('2026-11-08T00:00:00+08:00'),
      at('00:00'),
      at('08:00'),
      at('09:35'),
    ]);
  });

  it('changes now, and at each start and end', () => {
    const classes = [
      { start: at('09:50'), end: at('12:15') },
      { start: at('13:30'), end: at('15:05') },
    ];
    expect(getUpNextTimes(classes, { now: at('10:00') })).toEqual([
      at('10:00'),
      at('12:15'),
      at('13:30'),
      at('15:05'),
    ]);
  });

  it('puts the times of classes that overlap in order', () => {
    const classes = [
      { start: at('09:50'), end: at('12:15') },
      { start: at('10:00'), end: at('11:00') },
    ];
    expect(getUpNextTimes(classes, { now: at('08:00') })).toEqual([
      at('08:00'),
      at('09:50'),
      at('10:00'),
      at('11:00'),
      at('12:15'),
    ]);
  });

  it('skips past times and caps the count', () => {
    const classes = [{ start: at('08:00'), end: at('09:35') }];
    expect(getUpNextTimes(classes, { now: at('09:00') })).toEqual([
      at('09:00'),
      at('09:35'),
    ]);
    expect(getUpNextTimes(classes, { now: at('07:00'), max: 2 })).toEqual([
      at('07:00'),
      at('08:00'),
    ]);
  });
});
