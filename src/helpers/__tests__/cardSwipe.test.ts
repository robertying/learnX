import { getDragOffset, getRestOffset, isTap } from 'helpers/cardSwipe';

const both = { leading: true, trailing: true };
const leadingOnly = { leading: true, trailing: false };
const trailingOnly = { leading: false, trailing: true };

describe('getDragOffset', () => {
  it('follows the finger from where the card rests', () => {
    expect(getDragOffset(0, 30, both, 400)).toBe(30);
    expect(getDragOffset(0, -30, both, 400)).toBe(-30);
    expect(getDragOffset(80, 30, both, 400)).toBe(110);
    expect(getDragOffset(80, -100, both, 400)).toBe(-20);
  });

  it('opens no further than its open width', () => {
    expect(getDragOffset(0, 500, both, 400)).toBe(400);
    expect(getDragOffset(0, -500, both, 400)).toBe(-400);
  });

  it("doesn't move to a side without an action", () => {
    expect(getDragOffset(0, -30, leadingOnly, 400)).toBe(0);
    expect(getDragOffset(0, 30, trailingOnly, 400)).toBe(0);
    expect(getDragOffset(80, -100, leadingOnly, 400)).toBe(0);
  });
});

describe('getRestOffset', () => {
  it('opens past half the open width, and closes short of it', () => {
    expect(getRestOffset(0, 41, 0, both, 80)).toBe(80);
    expect(getRestOffset(0, -41, 0, both, 80)).toBe(-80);
    expect(getRestOffset(0, 40, 0, both, 80)).toBe(0);
    expect(getRestOffset(0, -40, 0, both, 80)).toBe(0);
  });

  it('counts how fast it was let go', () => {
    expect(getRestOffset(0, 20, 1000, both, 80)).toBe(80);
    expect(getRestOffset(0, 60, -1000, both, 80)).toBe(0);
  });

  it('stays closed toward a side without an action', () => {
    expect(getRestOffset(0, -200, 0, leadingOnly, 80)).toBe(0);
    expect(getRestOffset(0, 200, 0, trailingOnly, 80)).toBe(0);
  });

  it('closes an open card once swiped back half as far', () => {
    expect(getRestOffset(80, -39, 0, both, 80)).toBe(80);
    expect(getRestOffset(80, -40, 0, both, 80)).toBe(0);
    expect(getRestOffset(-80, 39, 0, both, 80)).toBe(-80);
    expect(getRestOffset(-80, 40, 0, both, 80)).toBe(0);
  });

  it('keeps an open card open when swiped further', () => {
    expect(getRestOffset(80, 200, 0, both, 80)).toBe(80);
    expect(getRestOffset(-80, -200, 0, both, 80)).toBe(-80);
  });

  it('never goes straight to the other side', () => {
    expect(getRestOffset(80, -300, -2000, both, 80)).toBe(0);
    expect(getRestOffset(-80, 300, 2000, both, 80)).toBe(0);
  });
});

describe('isTap', () => {
  const start = { pageX: 100, pageY: 100, timestamp: 1000 };

  it('is a short touch that stays in place', () => {
    expect(isTap(start, { pageX: 109, pageY: 91, timestamp: 1500 })).toBe(true);
  });

  it("isn't a swipe, a scroll or a long press", () => {
    expect(isTap(start, { ...start, pageX: 90 })).toBe(false);
    expect(isTap(start, { ...start, pageY: 110 })).toBe(false);
    expect(isTap(start, { ...start, timestamp: 1501 })).toBe(false);
  });
});
