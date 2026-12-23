// How much of the native code the patches add is tested: the logic in
// scripts/checks/patch-coverage.mjs, and android-patch-coverage.mjs against
// this checkout's patches.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildPatchRows,
  parseAddedLines,
  readPatchedSources,
} from '../checks/patch-coverage.mjs';

const root = join(__dirname, '../..');

const patch = `diff --git a/ios/A.swift b/ios/A.swift
index 1111111..2222222 100644
--- a/ios/A.swift
+++ b/ios/A.swift
@@ -1,3 +1,4 @@
 import UIKit
-let old = 1
+let new = 1
+let other = 2
 // end
@@ -20 +21,2 @@ func a() {
--- counter
+++ counter
+  a()
\\ No newline at end of file
diff --git a/ios/B.swift b/ios/B.swift
new file mode 100644
--- /dev/null
+++ b/ios/B.swift
@@ -0,0 +1,2 @@
+// B
+let b = 1
diff --git a/ios/C.swift b/ios/C.swift
--- a/ios/C.swift
+++ b/ios/C.swift
@@ -4,2 +4 @@
 let c = 1
-let gone = 1
`;

describe('parseAddedLines', () => {
  it('numbers the added lines as in the patched file', () => {
    const files = parseAddedLines(patch);
    expect([...files.keys()]).toEqual(['ios/A.swift', 'ios/B.swift']);
    expect([...(files.get('ios/A.swift') ?? [])]).toEqual([
      [2, 'let new = 1'],
      [3, 'let other = 2'],
      // Added and removed text that looks like a file header
      [21, '++ counter'],
      [22, '  a()'],
    ]);
    expect([...(files.get('ios/B.swift') ?? [])]).toEqual([
      [1, '// B'],
      [2, 'let b = 1'],
    ]);
  });
});

describe('buildPatchRows', () => {
  const sources = [
    {
      path: 'lib/ios/A.swift',
      added: new Map([2, 3, 4, 6, 9].map(line => [line, 'a()'])),
    },
  ];

  it('counts the added executable lines and names those not run', () => {
    const coverage = new Map([
      [1, false], // the library's own
      [2, true],
      [3, false],
      [4, false],
      [9, false],
    ]);
    expect(buildPatchRows(sources, () => coverage)).toEqual([
      {
        path: 'lib/ios/A.swift  not run: 3-4, 9',
        covered: 1,
        executable: 4,
      },
    ]);
  });

  it('names nothing when all of it runs', () => {
    expect(buildPatchRows(sources, () => new Map([[2, true]]))).toEqual([
      { path: 'lib/ios/A.swift', covered: 1, executable: 1 },
    ]);
  });

  it('counts the code of a file in no report as not covered', () => {
    const added = new Map(
      [
        '// why',
        '/** One line */',
        '/**',
        'text of a comment',
        ' */',
        '#if DEBUG',
        'import UIKit',
        '',
        '  a()',
        '}',
        '#endif',
      ].map((text, index) => [index + 1, text]),
    );
    expect(
      buildPatchRows([{ path: 'lib/ios/A.swift', added }], () => undefined),
    ).toEqual([
      { path: 'lib/ios/A.swift  in no report', covered: 0, executable: 1 },
    ]);
  });

  it('leaves out a file with no added code', () => {
    const added = new Map([[1, '// only a comment']]);
    const source = { path: 'lib/ios/A.swift', added };
    expect(buildPatchRows([source], () => undefined)).toEqual([]);
    expect(buildPatchRows([source], () => new Map([[2, true]]))).toEqual([]);
  });
});

it("splits the patches' native sources by platform", () => {
  const ios = readPatchedSources(root, 'ios').map(source => source.path);
  const android = readPatchedSources(root, 'android').map(
    source => source.path,
  );
  expect(ios).toContain('expo-widgets/ios/LiveActivitySuccession.swift');
  // A scoped package, and one that keeps its Apple code in apple/
  expect(ios).toContain('@expo/ui/ios/TextView.swift');
  expect(ios).toContain('react-native-webview/apple/RNCWebViewImpl.m');
  expect(android).toContain(
    'expo-task-manager/android/src/main/java/expo/modules/taskmanager/TaskService.java',
  );
  expect(ios.join('\n')).not.toMatch(/\/android\/|\.(?:h|tsx?|js)$/m);
  expect(android.join('\n')).not.toMatch(/\/ios\/|\.gradle$/m);
});

describe('android-patch-coverage.mjs', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'patch-coverage-'));
  });
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("reads JaCoCo's lines, and fails below the minimum it is given", () => {
    const service = readPatchedSources(root, 'android').find(source =>
      source.path.endsWith('/TaskService.java'),
    );
    const [ran, missed] = [...(service?.added.keys() ?? [])];
    const report = join(dir, 'report.xml');
    writeFileSync(
      report,
      `<report name="patches"><package name="expo/modules/taskmanager">
        <sourcefile name="TaskService.java">
          <line nr="${ran}" mi="1" ci="3" mb="0" cb="0"/>
          <line nr="${missed}" mi="2" ci="0" mb="0" cb="0"/>
          <line nr="100000" mi="2" ci="0" mb="0" cb="0"/>
          <counter type="LINE" missed="2" covered="1"/>
        </sourcefile>
      </package></report>`,
    );
    const run = (...args: string[]) =>
      execFileSync(
        'node',
        ['scripts/checks/android-patch-coverage.mjs', ...args, report],
        { cwd: root, encoding: 'utf8', stdio: 'pipe' },
      );
    expect(run()).toContain(
      `  50.0%     1/2     expo-task-manager/android/src/main/java/expo/modules/taskmanager/TaskService.java  not run: ${missed}\n`,
    );
    expect(() => run('--min=99')).toThrow(/is below the minimum, 99%\./);
  });
});
