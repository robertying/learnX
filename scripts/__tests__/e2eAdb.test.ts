// scripts/e2e/e2e-adb.mjs finds the calendar events the Android flows ask
// about. These checks run its module in Node (ESM) on what `adb shell content
// query` prints and on names as scripts/e2e/e2e-env.mjs writes them.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const helper = join(__dirname, '../e2e/e2e-adb.mjs');

/** Runs `expression`, which may use the module as `adb`, and returns its value. */
const run = (expression: string) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import * as adb from ${JSON.stringify(helper)};
         console.log(JSON.stringify(${expression}));`,
      ],
      { encoding: 'utf8' },
    ),
  ) as unknown;

const rows = [
  'Row: 0 title=量子与统计 (第1-16周), eventLocation=六教6A118, deleted=0',
  'Row: 1 title=Gone, eventLocation=, deleted=1',
  'Row: 2 title=Project 1, eventLocation=, deleted=0',
  'No result found.',
].join('\n');

it('reads the events that are not deleted', () => {
  expect(run(`adb.parseEvents(${JSON.stringify(rows)})`)).toEqual([
    { title: '量子与统计 (第1-16周)', location: '六教6A118' },
    { title: 'Project 1', location: '' },
  ]);
});

it('reads the names of each language, with their escapes taken off', () => {
  const names = String.raw`Project 1 \(A\|B\)|大作业\.一`;
  expect(run(`adb.namesOf(${JSON.stringify(names)})`)).toEqual([
    'Project 1 (A|B)',
    '大作业.一',
  ]);
  expect(run(`adb.namesOf('')`)).toEqual([]);
});

it('matches an event by a name in its title and the text in its location', () => {
  const matches = (names: string[], location: string) =>
    run(
      `adb.parseEvents(${JSON.stringify(rows)}).map(event =>
         adb.eventMatches(event, ${JSON.stringify(names)}, ${JSON.stringify(location)}))`,
    );
  expect(matches(['Quantum', '量子与统计'], '6A118')).toEqual([true, false]);
  expect(matches(['Quantum', '量子与统计'], '6B')).toEqual([false, false]);
  expect(matches(['Project 1'], '')).toEqual([false, true]);
  // A name is text, not a pattern.
  expect(matches(['.*'], '')).toEqual([false, false]);
  expect(matches([], '')).toEqual([false, false]);
});
