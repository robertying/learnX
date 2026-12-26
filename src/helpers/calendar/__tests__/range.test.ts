import dayjs from 'dayjs';
import { getDefaultCalendarRange } from 'helpers/calendar/range';

it('offers today and the next four weeks', () => {
  const now = dayjs('2026-11-18T10:30:00+08:00');
  expect(getDefaultCalendarRange(now)).toEqual({
    start: now.startOf('day'),
    end: now.startOf('day').add(28, 'day'),
  });
  jest.useFakeTimers({ now: now.valueOf() });
  expect(getDefaultCalendarRange()).toEqual(getDefaultCalendarRange(now));
});
