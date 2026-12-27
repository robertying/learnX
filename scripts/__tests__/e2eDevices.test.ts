// scripts/e2e/e2e-devices.sh with E2E_PARALLEL=1 runs its profiles in lanes,
// one per device, side by side within E2E_MAX_BOOTED. It runs in a copy of its
// scripts where `xcrun simctl`, `adb` and the emulator are stand-ins keeping
// which devices are booted in a folder, and scripts/e2e/e2e.sh one that logs
// its device and takes a moment, as a run of the flows does. An emulator
// takes a while to show up and to close, as a real one does.
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const scripts = join(__dirname, '..');

const sims = {
  'learnX iPhone': '11111111-1111-1111-1111-111111111111',
  'learnX iPad': '22222222-2222-2222-2222-222222222222',
  'learnX iPad Windowed': '33333333-3333-3333-3333-333333333333',
  'learnX iPhone Duo': '44444444-4444-4444-4444-444444444444',
  'learnX iPhone Min': '55555555-5555-5555-5555-555555555555',
};

let dir: string;

const script = (path: string, body: string) => {
  writeFileSync(path, `#!/bin/bash\n${body}\n`);
  chmodSync(path, 0o755);
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'e2e-devices-'));
  for (const folder of ['scripts/e2e/lib', 'scripts/lib', 'bin', 'booted']) {
    mkdirSync(join(dir, folder), { recursive: true });
  }
  mkdirSync(join(dir, 'sdk/emulator'), { recursive: true });
  for (const file of [
    'e2e/e2e-devices.sh',
    'e2e/lib/device-lanes.mjs',
    'lib/derived-data.sh',
  ]) {
    copyFileSync(join(scripts, file), join(dir, 'scripts', file));
  }
  const booted = join(dir, 'booted');
  // Logs how many devices are booted, counting an emulator as 2, after each
  // boot.
  const count = `n=0; for f in "${booted}"/*; do [ -e "$f" ] || continue; case "$f" in *emulator-*) n=$((n + 2)) ;; *) n=$((n + 1)) ;; esac; done; echo "$n" >> "${dir}/counts.log"`;
  script(
    join(dir, 'bin/xcrun'),
    `[ "$1" = simctl ] || exit 1
case "$2" in
list)
${Object.entries(sims)
  .map(
    ([name, udid]) =>
      `  if [ -e "${booted}/${udid}" ]; then state=Booted; else state=Shutdown; fi
  echo "    ${name} (${udid}) ($state) "`,
  )
  .join('\n')}
  ;;
boot) touch "${booted}/$3"; ${count} ;;
shutdown) rm -f "${booted}/$3" ;;
install) echo "install $3" >> "${dir}/builds.log" ;;
get_app_container)
  # A simulator that has just booted: no answer the first E2E_TEST_SLOW_BOOT
  # times it's asked.
  echo asked >> "${dir}/asked.log"
  [ "$(grep -c . "${dir}/asked.log")" -gt "\${E2E_TEST_SLOW_BOOT:-0}" ]
  ;;
esac`,
  );
  script(
    join(dir, 'bin/adb'),
    `if [ "$1" = devices ]; then
  echo 'List of devices attached'
  [ -e "${booted}/emulator-5554" ] && printf 'emulator-5554\\tdevice\\n'
  exit 0
fi
case "$*" in
*'emu avd name'*) cat "${booted}/emulator-5554" ;;
*'emu kill'*) (sleep 10; rm -f "${booted}/emulator-5554") >/dev/null 2>&1 & ;;
*'pm path'*) echo package:/data/app/base.apk ;;
esac`,
  );
  script(
    join(dir, 'sdk/emulator/emulator'),
    `sleep 10; echo "$2" > "${booted}/emulator-5554"; ${count}`,
  );
  script(join(dir, 'scripts/e2e/android-locale.sh'), 'exit 0');
  // A build: installed on the device it's for, and left in DerivedData as
  // this checkout's.
  script(
    join(dir, 'scripts/e2e/e2e-build.sh'),
    `echo "build $2" >> "${dir}/builds.log"
[ "$1" = ios ] || exit 0
mkdir -p "$DERIVED_DATA"
printf '<key>WorkspacePath</key>\n<string>%s</string>\n' "$(pwd -P)/ios/learnX.xcworkspace" > "$DERIVED_DATA/info.plist"`,
  );
  // The script's waits between its checks, and a run's time, a tenth as long.
  script(
    join(dir, 'bin/sleep'),
    `exec /bin/sleep "$(awk -v seconds="$1" 'BEGIN { print seconds / 10 }')"`,
  );
  // Each run of the flows: its device, while it runs. With E2E_TEST_OVERLAP
  // set, a run doesn't end before another has started (giving up after 10 s),
  // so lanes that run side by side are seen to, however the machine times
  // them.
  script(
    join(dir, 'scripts/e2e/e2e.sh'),
    `echo "start $MAESTRO_DEVICE" >> "${dir}/runs.log"
if [ -n "\${E2E_TEST_OVERLAP:-}" ]; then
  for _ in $(seq 200); do
    [ "$(grep -c ^start "${dir}/runs.log")" -ge 2 ] && break
    /bin/sleep 0.05
  done
fi
sleep 1
echo "end $MAESTRO_DEVICE" >> "${dir}/runs.log"
[ "$MAESTRO_DEVICE" != "\${E2E_TEST_FAIL:-}" ]`,
  );
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const run = (profiles: string[], env: Record<string, string> = {}) => {
  let status = 0;
  let output = '';
  try {
    output = execFileSync(
      'bash',
      [join(dir, 'scripts/e2e/e2e-devices.sh'), ...profiles],
      {
        env: {
          ...process.env,
          PATH: `${join(dir, 'bin')}:${process.env.PATH}`,
          ANDROID_HOME: join(dir, 'sdk'),
          E2E_PARALLEL: '1',
          E2E_IPHONE: 'learnX iPhone',
          E2E_IPAD: 'learnX iPad',
          E2E_IPAD_WINDOWED: 'learnX iPad Windowed',
          E2E_DUO: 'learnX iPhone Duo',
          E2E_AVD: 'Fold',
          E2E_IPHONE_MIN: 'learnX iPhone Min',
          E2E_AVD_MIN: 'Phone Min',
          DERIVED_DATA: join(dir, 'derived'),
          ...env,
        },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
  } catch (error) {
    const {
      status: code,
      stdout,
      stderr,
    } = error as {
      status: number;
      stdout: string;
      stderr: string;
    };
    status = code;
    output = stdout + stderr;
  }
  return { status, output };
};

const lines = (name: string) =>
  readFileSync(join(dir, name), 'utf8').split('\n').filter(Boolean);

/** The most runs of the flows going at once. */
const mostAtOnce = () => {
  let now = 0;
  let most = 0;
  for (const line of lines('runs.log')) {
    now += line.startsWith('start') ? 1 : -1;
    most = Math.max(most, now);
  }
  return most;
};

test('runs every lane, never booting past the cap, and lists what passed', () => {
  const { status, output } = run(
    [
      'iphone',
      'ipad',
      'ipad-landscape',
      'duo-folded',
      'fold-folded',
      'fold-unfolded',
    ],
    { E2E_TEST_OVERLAP: '1' },
  );
  expect(status).toBe(0);
  // Every profile ran, each in its lane's own order.
  expect(lines('runs.log').filter(line => line.startsWith('start'))).toEqual(
    expect.arrayContaining([
      `start ${sims['learnX iPhone']}`,
      `start ${sims['learnX iPad']}`,
      `start ${sims['learnX iPad']}`,
      `start ${sims['learnX iPhone Duo']}`,
      'start emulator-5554',
      'start emulator-5554',
    ]),
  );
  expect(Math.max(...lines('counts.log').map(Number))).toBeLessThanOrEqual(4);
  // ipad and android start first (2 + 2), duo and iphone once one ends.
  expect(mostAtOnce()).toBeGreaterThan(1);
  expect(output).toMatch(/^\[android\] /m);
  expect(output).toMatch(/^\[ipad\] /m);
  for (const profile of [
    'iphone',
    'ipad',
    'ipad-landscape',
    'duo-folded',
    'fold-folded',
    'fold-unfolded',
  ]) {
    expect(output).toMatch(new RegExp(`Passed:.* ${profile}( |$)`, 'm'));
  }
  // Every device the run booted is shut down, and no lane file is left.
  expect(readdirSync(join(dir, 'booted'))).toEqual([]);
  const results = readdirSync(join(dir, 'build/e2e/devices'))[0];
  expect(
    readdirSync(join(dir, 'build/e2e/devices', results)).filter(name =>
      name.startsWith('.'),
    ),
  ).toEqual([]);
});

test('runs one lane at a time when only one device fits', () => {
  const { status } = run(['iphone', 'ipad', 'duo-open'], {
    E2E_MAX_BOOTED: '1',
  });
  expect(status).toBe(0);
  expect(mostAtOnce()).toBe(1);
  expect(Math.max(...lines('counts.log').map(Number))).toBe(1);
});

test('fails the lane whose run failed and still runs the others', () => {
  const { status, output } = run(['iphone', 'ipad', 'ipad-landscape'], {
    E2E_TEST_FAIL: sims['learnX iPad'],
  });
  expect(status).toBe(1);
  expect(output).toMatch(/Passed: iphone$/m);
  expect(output).toMatch(/Failed: ipad ipad-landscape /);
});

test('starts the second emulator once the first has closed, in the room it had', () => {
  const { status, output } = run(['fold-folded', 'android-min', 'iphone'], {
    E2E_MAX_BOOTED: '2',
  });
  expect(output).toMatch(/Passed: fold-folded android-min iphone$/m);
  expect(status).toBe(0);
  expect(lines('counts.log')).toEqual(['2', '2', '1']);
});

test('runs the oldest iOS and Android too when no profile is named', () => {
  const { status, output } = run([]);
  expect(status).toBe(0);
  expect(output).toMatch(/Passed:.* iphone-min( |$)/m);
  expect(output).toMatch(/Passed:.* android-min( |$)/m);
  expect(lines('runs.log')).toContain(`start ${sims['learnX iPhone Min']}`);
});

test('waits for a simulator that has just booted to answer for the app', () => {
  const { status, output } = run(['iphone-min'], { E2E_TEST_SLOW_BOOT: '3' });
  expect(output).toMatch(/Passed: iphone-min$/m);
  expect(status).toBe(0);
});

test('fails a profile whose simulator has no learnX', () => {
  const { status, output } = run(['iphone'], { E2E_TEST_SLOW_BOOT: '1000' });
  expect(output).toMatch(/learnX isn't installed on "learnX iPhone"/);
  expect(status).toBe(1);
  expect(readdirSync(join(dir, 'booted'))).toEqual([]);
});

test("reuses an iOS build, but never between the oldest iOS's simulator and the others", () => {
  const { status } = run(['iphone', 'ipad', 'iphone-min', 'duo-folded'], {
    E2E_PARALLEL: '0',
    E2E_BUILD: '1',
  });
  expect(status).toBe(0);
  expect(lines('builds.log')).toEqual([
    `build ${sims['learnX iPhone']}`,
    `install ${sims['learnX iPad']}`,
    `build ${sims['learnX iPhone Min']}`,
    `build ${sims['learnX iPhone Duo']}`,
  ]);
});
