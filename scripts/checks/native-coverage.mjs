// Prints a line coverage table of learnX's own native sources from the
// `xcrun xccov view --report --json` reports on stdin (one or more, back to
// back), keeping each file's best run, and names the own sources that no
// report has (no test target builds them). Used by scripts/checks/test-ios.sh.
//
//   node scripts/checks/native-coverage.mjs [--min=<percent>] [<repo root>] < reports
//
// With --min, it fails when the total line coverage is below that percent.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import {
  checkMinimum,
  formatCoverageTable,
  parseMinArg,
} from './coverage-table.mjs';

const { min, rest } = parseMinArg(process.argv.slice(2));
const root = rest[0] ?? process.cwd();
const input = readFileSync(0, 'utf8');

// The reports are concatenated JSON objects; split them at the top level.
const reports = [];
let depth = 0;
let start = -1;
let inString = false;
for (let i = 0; i < input.length; i++) {
  const char = input[i];
  if (inString) {
    if (char === '\\') i++;
    else if (char === '"') inString = false;
  } else if (char === '"') inString = true;
  else if (char === '{') {
    if (depth++ === 0) start = i;
  } else if (char === '}' && --depth === 0) {
    reports.push(JSON.parse(input.slice(start, i + 1)));
  }
}

const isOwn = path =>
  (path.startsWith('modules/') || path.startsWith('ios/')) &&
  !path.includes('/Tests/') &&
  !path.startsWith('ios/learnXTests/') &&
  !path.startsWith('ios/learnXUITests/') &&
  !path.startsWith('ios/Pods/') &&
  // The widgets' layouts come from JS (src/widgets), which Jest tests.
  !path.startsWith('ios/ExpoWidgetsTarget/') &&
  path.endsWith('.swift');

const files = new Map();
for (const report of reports) {
  for (const target of report.targets ?? []) {
    for (const file of target.files ?? []) {
      const path = relative(root, file.path);
      if (!isOwn(path)) continue;
      const best = files.get(path);
      if (!best || file.coveredLines > best.coveredLines) files.set(path, file);
    }
  }
}

const untested = execFileSync('git', ['ls-files', '*.swift'], {
  cwd: root,
  encoding: 'utf8',
})
  .split('\n')
  .filter(path => isOwn(path) && !files.has(path));

const rows = [...files.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([path, file]) => ({
    path,
    covered: file.coveredLines,
    executable: file.executableLines,
  }));
console.log(formatCoverageTable(rows, untested).join('\n'));
checkMinimum(rows, min);
