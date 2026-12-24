import {
  planClassActivities,
  planStartedClassActivities,
} from 'helpers/classActivities';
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
    p.classes.map(c => c.key).join('+'),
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

it('shares the one before classes that start together, which end apart', () => {
  expect(
    plan([
      upcoming('a', 60, 95),
      upcoming('b', 60, 145),
      upcoming('c', 210, 95),
    ]),
  ).toEqual([
    ['a+b', 'before', 45, 60, true],
    ['a', 'during', 60, 155, false],
    ['b', 'during', 60, 205, false],
    // Both have ended by then.
    ['c', 'before', 205, 210, false],
    ['c', 'during', 210, 305, false],
  ]);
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

it('stops at the number of starts asked for', () => {
  expect(
    plan(
      [
        upcoming('a', 60),
        upcoming('b', 60),
        upcoming('c', 300),
        upcoming('d', 600),
      ],
      15,
      2,
    ).map(([key]) => key),
  ).toEqual(['a+b', 'a', 'b', 'c', 'c']);
});

it.each([
  ['before its reminder', [upcoming('a', 20)], []],
  ['from its reminder on', [upcoming('a', 10)], [['a', 'before']]],
  ['with a minute to go', [upcoming('a', 1)], []],
  [
    'while classes that overlap are on',
    [upcoming('a', 0), upcoming('b', -5), upcoming('c', -5)],
    [
      ['b', 'during'],
      ['c', 'during'],
      ['a', 'during'],
    ],
  ],
  [
    'while the class before is still on',
    [upcoming('a', -90), upcoming('b', 10)],
    [['a', 'during']],
  ],
])('knows which ones should be showing %s', (_, classes, showing) => {
  expect(
    planStartedClassActivities(classes, { offset: 15, now }).map(p => [
      p.classes.map(c => c.key).join('+'),
      p.phase,
    ]),
  ).toEqual(showing);
});
