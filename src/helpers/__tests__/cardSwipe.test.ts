import { getDragOffset, getRestOffset } from 'helpers/cardSwipe';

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

  it('stops at the limit, if there is one', () => {
    expect(getDragOffset(0, 500, both, 400)).toBe(400);
    expect(getDragOffset(0, -500, both, 400)).toBe(-400);
    expect(getDragOffset(0, 500, both, Infinity)).toBe(500);
  });

  it("doesn't move to a side without an action", () => {
    expect(getDragOffset(0, -30, leadingOnly, 400)).toBe(0);
    expect(getDragOffset(0, 30, trailingOnly, Infinity)).toBe(0);
    expect(getDragOffset(80, -100, leadingOnly, Infinity)).toBe(0);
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
