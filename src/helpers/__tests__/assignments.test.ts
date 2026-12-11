import dayjs from 'dayjs';
import { HomeworkGradeLevel } from '@robertying/thu-learn-lib';
import { Assignment } from 'data/types/state';
import { t } from 'helpers/i18n';
import {
  deadlineDayTime,
  deadlineText,
  deadlineUrgency,
  deadlineTextBesideDate,
  gradeLabel,
  sortAssignments,
  upcomingAssignments,
} from 'helpers/assignments';

const assignment = (id: string, deadline: string) =>
  ({ id, deadline }) as unknown as Assignment;

const ids = (assignments: Assignment[]) => assignments.map(a => a.id);

describe('sortAssignments', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-03-15T12:00:00Z') });
  });

  it('puts upcoming assignments first, earliest deadline first', () => {
    const sorted = sortAssignments([
      assignment('c', '2026-03-20T00:00:00Z'),
      assignment('a', '2026-03-16T00:00:00Z'),
      assignment('b', '2026-03-18T00:00:00Z'),
    ]);
    expect(ids(sorted)).toEqual(['a', 'b', 'c']);
  });

  it('puts past assignments after upcoming ones, latest deadline first', () => {
    const sorted = sortAssignments([
      assignment('old', '2026-03-01T00:00:00Z'),
      assignment('soon', '2026-03-16T00:00:00Z'),
      assignment('recent', '2026-03-14T00:00:00Z'),
      assignment('later', '2026-04-01T00:00:00Z'),
    ]);
    expect(ids(sorted)).toEqual(['soon', 'later', 'recent', 'old']);
  });

  it('treats a deadline equal to now as past', () => {
    const sorted = sortAssignments([
      assignment('now', '2026-03-15T12:00:00Z'),
      assignment('earlier', '2026-03-15T11:00:00Z'),
      assignment('next', '2026-03-15T12:00:01Z'),
    ]);
    expect(ids(sorted)).toEqual(['next', 'now', 'earlier']);
  });

  it('breaks deadline ties by id, ascending when upcoming and descending when past', () => {
    const sorted = sortAssignments([
      assignment('u2', '2026-03-20T00:00:00Z'),
      assignment('p1', '2026-03-10T00:00:00Z'),
      assignment('u1', '2026-03-20T00:00:00Z'),
      assignment('p2', '2026-03-10T00:00:00Z'),
    ]);
    expect(ids(sorted)).toEqual(['u1', 'u2', 'p2', 'p1']);
  });

  it('does not mutate its input', () => {
    const input = [
      assignment('b', '2026-03-20T00:00:00Z'),
      assignment('a', '2026-03-16T00:00:00Z'),
    ];
    sortAssignments(input);
    expect(ids(input)).toEqual(['b', 'a']);
  });

  it('handles an empty list', () => {
    expect(sortAssignments([])).toEqual([]);
  });
});

describe('deadlineText', () => {
  const now = '2026-03-15T12:00:00Z';

  it('counts down to an upcoming deadline', () => {
    expect(deadlineText('2026-03-18T12:00:00Z', now)).toBe('Due in 3 days');
  });

  it('says how long ago a past deadline closed', () => {
    expect(deadlineText('2026-03-15T10:00:00Z', now)).toBe(
      'Was due 2 hours ago',
    );
  });

  it('follows the time it is given, so a later minute updates the text', () => {
    const deadline = '2026-03-15T12:30:00Z';
    expect(deadlineText(deadline, now)).toBe('Due in 30 minutes');
    expect(deadlineText(deadline, '2026-03-15T12:45:00Z')).toBe(
      'Was due 15 minutes ago',
    );
  });
});

describe('deadlineText for a deadline far away', () => {
  it('shows the date instead of "due in 73 years"', () => {
    const now = dayjs('2026-11-09T12:00:00+08:00');
    expect(deadlineText('2099-12-31T23:59:00+08:00', now)).not.toMatch(/year/);
    expect(deadlineText('2099-12-31T23:59:00+08:00', now)).toMatch(/2099/);
    expect(deadlineText('2027-03-01T23:59:00+08:00', now)).toMatch(/month/);
  });
});

describe('deadlineText and deadlineUrgency', () => {
  // Jest runs in Asia/Shanghai.
  const at = (time: string) => `2026-03-15T${time}+08:00`;

  it('counts hours under a day left, and colors it red', () => {
    expect(deadlineText(at('23:59'), at('00:30'))).toBe('Due in 23 hours');
    expect(deadlineUrgency(at('23:59'), at('00:30'))).toBe('urgent');
    expect(deadlineText(at('13:00'), at('12:00'))).toBe('Due in 1 hour');
    expect(deadlineText(at('12:01'), at('12:00'))).toBe('Due in 1 minute');
    // Past midnight is still under a day, so hours and red.
    expect(deadlineText('2026-03-16T00:30:00+08:00', at('23:00'))).toBe(
      'Due in 1 hour',
    );
    expect(deadlineUrgency('2026-03-16T00:30:00+08:00', at('23:00'))).toBe(
      'urgent',
    );
  });

  it('says 1 day only for tomorrow, and colors tomorrow orange', () => {
    // 47.5 hours away is tomorrow: 1 day, not dayjs's rounded "2 days".
    expect(deadlineText('2026-03-16T23:59:00+08:00', at('00:30'))).toBe(
      'Due in 1 day',
    );
    expect(deadlineUrgency('2026-03-16T23:59:00+08:00', at('00:30'))).toBe(
      'soon',
    );
    // 26 hours away is the day after tomorrow: 2 days, not "1 day".
    expect(deadlineText('2026-03-17T01:00:00+08:00', at('23:00'))).toBe(
      'Due in 2 days',
    );
    expect(
      deadlineUrgency('2026-03-17T01:00:00+08:00', at('23:00')),
    ).toBeUndefined();
  });

  it('never colors a passed deadline or a submitted assignment', () => {
    expect(deadlineUrgency(at('11:00'), at('12:00'))).toBeUndefined();
    expect(deadlineUrgency(at('13:00'), at('12:00'), true)).toBeUndefined();
  });
});

describe('deadlineDayTime', () => {
  const now = '2026-03-15T09:00:00+08:00';

  it('names today and tomorrow, and the date after that', () => {
    expect(deadlineDayTime('2026-03-15T23:59:00+08:00', now)).toBe(
      'Due today at 23:59',
    );
    expect(deadlineDayTime('2026-03-16T08:00:00+08:00', now)).toBe(
      'Due tomorrow at 08:00',
    );
    expect(deadlineDayTime('2026-03-18T08:00:00+08:00', now)).toBe(
      'Due Mar 18, 08:00',
    );
  });
});

describe('deadlineTextBesideDate', () => {
  const now = '2026-03-15T12:00:00Z';

  it('says how far off a deadline is', () => {
    expect(deadlineTextBesideDate('2026-03-18T12:00:00Z', now)).toBe(
      deadlineText('2026-03-18T12:00:00Z', now),
    );
  });

  it('says nothing for one over a year away, whose date is beside it', () => {
    expect(deadlineTextBesideDate('2027-03-15T12:01:00Z', now)).toBeUndefined();
  });
});

describe('gradeLabel', () => {
  it('names a known level and shows an unknown one as it is', () => {
    expect(gradeLabel({ gradeLevel: HomeworkGradeLevel.PASS })).toBe(t('pass'));
    expect(gradeLabel({ gradeLevel: 'A+' as HomeworkGradeLevel })).toBe('A+');
  });

  it('falls back to the score, and to nothing without either', () => {
    expect(gradeLabel({ grade: 0 })).toBe('0');
    expect(gradeLabel({ grade: 92.5, gradeLevel: undefined })).toBe('92.5');
    expect(gradeLabel({})).toBeUndefined();
  });
});

describe('upcomingAssignments', () => {
  it('keeps assignments due after now', () => {
    const now = dayjs('2026-03-15T12:00:00Z');
    const assignments = [
      assignment('past', '2026-03-15T11:59:00Z'),
      assignment('due', '2026-03-15T12:01:00Z'),
    ];
    expect(ids(upcomingAssignments(assignments, now))).toEqual(['due']);
  });

  it('compares with the current time by default', () => {
    jest.useFakeTimers({ now: new Date('2026-03-15T12:00:00Z') });
    const assignments = [
      assignment('past', '2026-03-15T11:59:00Z'),
      assignment('due', '2026-03-15T12:01:00Z'),
    ];
    expect(ids(upcomingAssignments(assignments))).toEqual(['due']);
    jest.useRealTimers();
  });
});
