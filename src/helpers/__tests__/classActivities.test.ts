import { planClassActivities } from 'helpers/classActivities';
import type { UpcomingClass } from 'helpers/upNext';

const now = Date.parse('2026-11-09T00:00:00Z');
const minute = 60 * 1000;

const upcoming = (
  key: string,
  startsIn: number,
  minutes = 95,
): UpcomingClass => ({
  key,
  courseName: `Course ${key}`,
  location: '六教6A414',
  start: now + startsIn * minute,
  end: now + (startsIn + minutes) * minute,
});

/** The plan with its times as minutes from now. */
const plan = (classes: UpcomingClass[], offset = 15, max = 10) =>
  planClassActivities(classes, { offset, max, now }).map(p => [
    p.upcoming.key,
    p.phase,
    (p.from - now) / minute,
    (p.staleAt - now) / minute,
    p.replacesReminder,
  ]);

it('has one before each class from its reminder on, and one during it', () => {
  expect(plan([upcoming('b', 300), upcoming('a', 60)])).toEqual([
    ['a', 'before', 45, 60, true],
    ['a', 'during', 60, 155, false],
    ['b', 'before', 285, 300, true],
    ['b', 'during', 300, 395, false],
  ]);
});

it('waits for the class before to end, whose reminder still comes', () => {
  expect(plan([upcoming('a', 60), upcoming('b', 165)])).toEqual([
    ['a', 'before', 45, 60, true],
    ['a', 'during', 60, 155, false],
    ['b', 'before', 155, 165, false],
    ['b', 'during', 165, 260, false],
  ]);
});

it('waits for the class on now too', () => {
  expect(plan([upcoming('a', -90), upcoming('b', 15)])).toEqual([
    ['b', 'before', 5, 15, false],
    ['b', 'during', 15, 110, false],
  ]);
});

it('goes straight to the next class when there is no time between', () => {
  expect(plan([upcoming('a', 60), upcoming('b', 156)])).toEqual([
    ['a', 'before', 45, 60, true],
    ['a', 'during', 60, 155, false],
    ['b', 'during', 156, 251, false],
  ]);
});

it('has one before a class only from two minutes ahead on', () => {
  const phases = (startsIn: number) =>
    plan([upcoming('a', 60), upcoming('b', startsIn)])
      .filter(([key]) => key === 'b')
      .map(([, phase]) => phase);
  expect(phases(157)).toEqual(['before', 'during']);
  expect(phases(156)).toEqual(['during']);
});

it('starts with the reminder hours ahead, up to the eight iOS shows one for', () => {
  expect(plan([upcoming('a', 600)], 180)).toEqual([
    ['a', 'before', 420, 600, true],
    ['a', 'during', 600, 695, false],
  ]);
  expect(plan([upcoming('a', 600)], 24 * 60)).toEqual([
    ['a', 'before', 120, 600, false],
    ['a', 'during', 600, 695, false],
  ]);
});

it('leaves out the ones iOS has started', () => {
  expect(plan([upcoming('a', 10)])).toEqual([['a', 'during', 10, 105, false]]);
  expect(plan([upcoming('a', 0)])).toEqual([]);
});

it('stops at the number of classes asked for', () => {
  expect(
    plan(
      [upcoming('a', 60), upcoming('b', 300), upcoming('c', 600)],
      15,
      2,
    ).map(([key]) => key),
  ).toEqual(['a', 'a', 'b', 'b']);
});
