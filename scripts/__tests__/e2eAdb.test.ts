// scripts/e2e/e2e-adb.mjs answers the Android flows' asks that need adb.
// Most checks run its module in Node (ESM) on what `adb shell content query`
// prints and on names as scripts/e2e/e2e-env.mjs writes them; the server's
// own checks run it with a stand-in `adb` that prints what a device would.
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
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
  expect(run(`adb.decodeNames(${JSON.stringify(names)})`)).toEqual([
    'Project 1 (A|B)',
    '大作业.一',
  ]);
  expect(run(`adb.decodeNames('')`)).toEqual([]);
});

it('matches an event by a name in its title and the text in its location', () => {
  const matches = (names: string[], location: string) =>
    run(
      `adb.parseEvents(${JSON.stringify(rows)}).map(event =>
         adb.matchesEvent(event, ${JSON.stringify(names)}, ${JSON.stringify(location)}))`,
    );
  expect(matches(['Quantum', '量子与统计'], '6A118')).toEqual([true, false]);
  expect(matches(['Quantum', '量子与统计'], '6B')).toEqual([false, false]);
  expect(matches(['Project 1'], '')).toEqual([false, true]);
  // A name is text, not a pattern.
  expect(matches(['.*'], '')).toEqual([false, false]);
  expect(matches([], '')).toEqual([false, false]);
});

describe('the server', () => {
  const app = 'io.robertying.learnx';
  const job = `JOB #androidx.work.systemjobscheduler:u0a190/12: 1a2b3c4 sync@${app}/androidx.work.impl.background.systemjobscheduler.SystemJobService`;
  // Other apps' jobs, as many as a phone with many apps lists.
  const others = Array.from(
    { length: 16_000 },
    (_, i) =>
      `JOB #u0a${i}/1: 5d6e7f8 com.example.app${i}/com.example.JobService`,
  ).join('\n');

  let dir: string;
  let server: ChildProcess;
  let port: number;

  const freePort = () =>
    new Promise<number>(resolve => {
      const probe = createServer().listen(0, '127.0.0.1', () => {
        const { port: free } = probe.address() as { port: number };
        probe.close(() => resolve(free));
      });
    });

  const ask = (path: string) =>
    new Promise<string>((resolve, reject) => {
      get(`http://127.0.0.1:${port}${path}`, response => {
        let body = '';
        response.on('data', chunk => (body += chunk));
        response.on('end', () => resolve(body));
      }).on('error', reject);
    });

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'e2e-adb-'));
    writeFileSync(join(dir, 'all-jobs'), `${others}\n  ${job}\n`);
    writeFileSync(join(dir, 'app-jobs'), `  ${job}\n`);
    // `adb -s <serial> shell <args>`: logs the args and prints the device's
    // jobs, every app's (over a megabyte) or one app's.
    writeFileSync(
      join(dir, 'adb'),
      `#!/bin/bash
shift 3
echo "$*" >> "${dir}/calls.log"
case "$*" in
'dumpsys jobscheduler') cat "${dir}/all-jobs" ;;
'dumpsys jobscheduler ${app}') cat "${dir}/app-jobs" ;;
esac
`,
    );
    chmodSync(join(dir, 'adb'), 0o755);
    port = await freePort();
    server = spawn(
      process.execPath,
      [helper, 'emulator-5554', String(port), String(process.pid)],
      {
        env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
        stdio: 'ignore',
      },
    );
    for (let tries = 0; ; tries++) {
      try {
        await ask('/');
        break;
      } catch (error) {
        if (tries === 100) {
          throw error;
        }
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    }
  });

  afterEach(() => {
    server.kill();
    rmSync(dir, { recursive: true, force: true });
  });

  it('runs the WorkManager jobs of the app, however many jobs other apps have', async () => {
    // More than execFile takes by default.
    expect(readFileSync(join(dir, 'all-jobs')).length).toBeGreaterThan(
      1024 * 1024,
    );
    expect(await ask(`/run-jobs?package=${app}`)).toBe('true');
    expect(readFileSync(join(dir, 'calls.log'), 'utf8').split('\n')).toContain(
      `cmd jobscheduler run -f -n androidx.work.systemjobscheduler ${app} 12`,
    );
  });
});
