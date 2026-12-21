// Does for the Android flows what needs adb: Maestro's scripts run on this
// machine and can make HTTP requests, but can't run adb. scripts/e2e/e2e.sh
// starts this for Android and passes its address to the flows as ADB_URL:
//
//   node scripts/e2e/e2e-adb.mjs <adb serial> <port> <parent pid>
//
// GET /events?title=<names>&location=<text>&found=true|false: whether learnX
// wrote an event to the device's calendar (the emulator's only calendar app,
// Google Calendar, needs a Google account). Waits up to 15 s (the app writes
// in the background) for an event whose title has one of the names, and whose
// location has the text when one is given, to be in the calendar (found=true)
// or gone from it, and answers "true" when it is so, "false" otherwise
// (subflows/calendar-provider.yaml). The names are a mock item's in each
// language as scripts/e2e/e2e-env.mjs writes them for the flows' regexes:
// `|` between them, special characters escaped. They are compared as text.
//
// GET /kill?package=<id>: ends the app in the background as the system does
// when it needs the memory, which keeps its task, saved state and
// notifications (force-stopping it would drop them). Android ignores the ask
// while the app is still winding down from the foreground or runs a job, and
// Maestro's killApp asks once, so this asks every second, for up to 8 s,
// until the process is gone, and answers "true" once it is; the flow asks
// again while it's "false" (subflows/system-kill.yaml).
//
// GET /swipe-away?package=<id>: closes the app as swiping it away in the
// recent apps does: removes its task, which drops its saved state, and ends
// its process. The recent apps' layout differs between phones, foldables
// and Android versions, so this removes the task with `am stack remove`
// rather than swiping a card, then force-stops it, as a swipe ends the
// process even while it runs a job. Answers "true" once the app has no task
// and no process left.
//
// GET /run-jobs?package=<id>: runs the app's scheduled WorkManager jobs now,
// as the system would once their time comes (`cmd jobscheduler run -f`),
// which starts the background sync while the app is in the background.
// Answers "true" when it ran at least one.
//
// GET /reset-job-quota?package=<id>: forgets the jobs the app ran in the
// background, which count against its JobScheduler quota (a number of jobs
// an hour for its standby bucket; `cmd jobscheduler reset-execution-quota`).
// A forced run still waits for the quota, so after a long run of flows, whose
// widget and sync jobs add up, /run-jobs would start nothing.
// Android looks at the quota again when the app changes state, so this is for
// while the app is in front, before it leaves (subflows/run-jobs.yaml).
// Answers "true".
//
// It exits with its parent.
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';

const [serial, port, parent] = process.argv.slice(2);

/** Runs `adb shell` with `args`, resolving to its output ('' on failure). */
const shell = (...args) =>
  new Promise(resolve => {
    execFile('adb', ['-s', serial, 'shell', ...args], (error, stdout) =>
      resolve(error ? '' : stdout),
    );
  });

/** The device's events that aren't deleted, from `content query`'s rows. */
export const parseEvents = text =>
  text
    .split('\n')
    .map(line =>
      /^Row: \d+ title=(.*), eventLocation=(.*), deleted=(\d+)\s*$/.exec(line),
    )
    .filter(row => row && row[3] === '0')
    .map(row => ({ title: row[1], location: row[2] }));

/**
 * The names in `text`, which e2e-env.mjs wrote for a regex: split at each `|`
 * that isn't escaped, with the escapes taken off.
 */
export const decodeNames = text => {
  const names = [''];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\' && i + 1 < text.length) {
      names[names.length - 1] += text[++i];
    } else if (text[i] === '|') {
      names.push('');
    } else {
      names[names.length - 1] += text[i];
    }
  }
  return names.filter(Boolean);
};

/** Whether `event` has one of `names` in its title and `location` in its own. */
export const matchesEvent = (event, names, location) =>
  names.some(name => event.title.includes(name)) &&
  event.location.includes(location);

const listEvents = async () =>
  parseEvents(
    await shell(
      'content',
      'query',
      '--uri',
      'content://com.android.calendar/events',
      '--projection',
      'title:eventLocation:deleted',
    ),
  );

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Calls `check` every second until it's true, `tries` times at most. */
const poll = async (tries, check) => {
  for (let i = 0; i < tries; i++) {
    if (i > 0) {
      await sleep(1000);
    }
    if (await check()) {
      return true;
    }
  }
  return false;
};

const hasCalendarEvent = url => {
  const names = decodeNames(url.searchParams.get('title') ?? '');
  const location = url.searchParams.get('location') ?? '';
  const found = url.searchParams.get('found') !== 'false';
  return poll(
    15,
    async () =>
      (await listEvents()).some(event =>
        matchesEvent(event, names, location),
      ) === found,
  );
};

const kill = async url => {
  const id = url.searchParams.get('package') ?? '';
  if (!/^[\w.]+$/.test(id)) {
    return false;
  }
  return poll(8, async () => {
    await shell('am', 'kill', id);
    return (await shell('pidof', id)).trim() === '';
  });
};

/**
 * The stack holding `id`'s task in the recent apps, or null with none. The
 * task's `Recent #` line names its affinity as `A=<id>` (Android 10) or `A=<uid>:<id>`
 * (later versions); Android 10 names the stack as `StackId=`, and later
 * versions make each task a stack (a root task) of its own.
 */
const findTaskStack = async id => {
  const line = (await shell('dumpsys', 'activity', 'recents'))
    .split('\n')
    .find(
      l =>
        l.includes('Recent #') &&
        l
          .split(/[\s{}]+/)
          .some(
            word =>
              word === `A=${id}` ||
              (/^A=\d+:/.test(word) && word.endsWith(`:${id}`)),
          ),
    );
  if (!line) {
    return null;
  }
  return (
    /\bStackId=(\d+)/.exec(line)?.[1] ??
    /\bTask\{\w+ #(\d+)/.exec(line)?.[1] ??
    null
  );
};

const swipeAway = async url => {
  const id = url.searchParams.get('package') ?? '';
  if (!/^[\w.]+$/.test(id)) {
    return false;
  }
  return poll(8, async () => {
    const stack = await findTaskStack(id);
    if (stack) {
      await shell('am', 'stack', 'remove', stack);
      return false;
    }
    // A swipe ends the process even while it runs a job, which `am kill`
    // waits out.
    await shell('am', 'force-stop', id);
    return (await shell('pidof', id)).trim() === '';
  });
};

/**
 * The ids of the jobs `id` has scheduled through WorkManager, with their
 * namespace, from `dumpsys jobscheduler <package>`'s lines
 * `JOB [#][<namespace>:]<uid>/<job id>: <hash> [<tag>@]<package>/<service>`
 * (Android 14 and later put WorkManager's jobs in a namespace and name the
 * job's tag before the service). The dump of every app's jobs can be over
 * a megabyte, more than execFile takes, so it asks for the app's only.
 */
const listWorkJobs = async id =>
  (await shell('dumpsys', 'jobscheduler', id))
    .split('\n')
    .map(line => line.trim().split(/\s+/))
    .filter(([job, , , service]) => {
      const component = service?.split('@').pop();
      return (
        job === 'JOB' &&
        component?.startsWith(`${id}/`) &&
        component.endsWith('.SystemJobService')
      );
    })
    .map(([, name]) => /^#?(?:(.+):)?\w+\/(-?\d+):$/.exec(name))
    .filter(Boolean)
    .map(([, namespace, job]) => ({ namespace, job }));

const runJobs = async url => {
  const id = url.searchParams.get('package') ?? '';
  if (!/^[\w.]+$/.test(id)) {
    return false;
  }
  const jobs = await listWorkJobs(id);
  for (const { namespace, job } of jobs) {
    await shell(
      'cmd',
      'jobscheduler',
      'run',
      '-f',
      ...(namespace ? ['-n', namespace] : []),
      id,
      job,
    );
  }
  return jobs.length > 0;
};

const resetJobQuota = async url => {
  const id = url.searchParams.get('package') ?? '';
  if (!/^[\w.]+$/.test(id)) {
    return false;
  }
  await shell('cmd', 'jobscheduler', 'reset-execution-quota', id);
  return true;
};

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!serial || !port || !parent) {
    console.error('usage: e2e-adb.mjs <adb serial> <port> <parent pid>');
    process.exit(1);
  }

  createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    let answer = false;
    if (url.pathname === '/events') {
      answer = await hasCalendarEvent(url);
    } else if (url.pathname === '/kill') {
      answer = await kill(url);
    } else if (url.pathname === '/swipe-away') {
      answer = await swipeAway(url);
    } else if (url.pathname === '/run-jobs') {
      answer = await runJobs(url);
    } else if (url.pathname === '/reset-job-quota') {
      answer = await resetJobQuota(url);
    } else {
      response.statusCode = 404;
    }
    response.end(String(answer));
  }).listen(Number(port), '127.0.0.1');

  // Exit with scripts/e2e/e2e.sh.
  setInterval(() => {
    try {
      process.kill(Number(parent), 0);
    } catch {
      process.exit(0);
    }
  }, 2000).unref();
}
