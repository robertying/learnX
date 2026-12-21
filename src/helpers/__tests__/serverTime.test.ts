import {
  formatBeijingClock,
  formatBeijingDate,
  parseBeijingTime,
  toBeijingWallClock,
  isSameServerTime,
  showsBeijingTime,
} from 'helpers/serverTime';

// jest runs in Asia/Shanghai (jest.config.js), where Beijing time and local
// time agree, so these compare absolute instants (UTC) instead.

describe('isSameServerTime', () => {
  it('compares moments, not strings', () => {
    expect(
      isSameServerTime('2026-11-07T18:28:00+08:00', '2026-11-07T10:28:00.000Z'),
    ).toBe(true);
    expect(
      isSameServerTime(
        '2026-11-07T18:28:00+08:00',
        '2026-11-07T18:29:00+08:00',
      ),
    ).toBe(false);
  });

  it('treats a missing time and an empty one alike', () => {
    expect(isSameServerTime(undefined, '')).toBe(true);
    expect(isSameServerTime(undefined, '2026-11-07T18:28:00+08:00')).toBe(
      false,
    );
  });
});

describe('Beijing days and times', () => {
  it('gives the Beijing date and clock of an instant', () => {
    // Sunday 21:30 in Los Angeles is Monday 12:30 in Beijing
    const time = Date.parse('2026-09-14T04:30:00Z');
    expect(formatBeijingDate(time)).toBe('2026-09-14');
    expect(formatBeijingClock(time)).toBe('12:30');
  });

  it('gives the instant of a Beijing date and time', () => {
    expect(new Date(parseBeijingTime('2026-09-14', '8:00')).toISOString()).toBe(
      '2026-09-14T00:00:00.000Z',
    );
  });
});

describe('Beijing wall clock', () => {
  it('reads the Beijing day and time of an instant', () => {
    // Sunday 21:30 in Los Angeles is Monday 12:30 in Beijing
    const time = Date.parse('2026-09-14T04:30:00Z');
    expect(toBeijingWallClock(time).format('YYYY-MM-DD HH:mm')).toBe(
      '2026-09-14 12:30',
    );
  });

  it("tells whether the device's clock is on Beijing time", () => {
    const time = Date.parse('2026-09-14T04:30:00Z');
    expect(showsBeijingTime(time)).toBe(true);
    // Los Angeles in September (UTC-7)
    jest.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(420);
    expect(showsBeijingTime(time)).toBe(false);
  });
});
