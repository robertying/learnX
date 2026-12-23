// Prints how much of the Swift and Objective-C that the patches in patches/
// add is run by the native iOS tests, from Xcode's result bundles. Run from
// the repo root by scripts/checks/test-ios.sh. macOS only (xccov).
//
//   node scripts/checks/ios-patch-coverage.mjs [--min=<percent>] <bundle.xcresult>...
//
// With --min, it fails when the coverage is below that percent.
import { execFileSync } from 'node:child_process';
import {
  checkMinimum,
  formatCoverageTable,
  parseMinArg,
} from './coverage-table.mjs';
import { buildPatchRows, readPatchedSources } from './patch-coverage.mjs';

const { min, rest: bundles } = parseMinArg(process.argv.slice(2));

/** Each source's executable lines by its path in node_modules, run if any bundle's tests ran it. */
const files = new Map();
for (const bundle of bundles) {
  const archive = JSON.parse(
    execFileSync('xcrun', ['xccov', 'view', '--archive', '--json', bundle], {
      encoding: 'utf8',
      maxBuffer: 1024 ** 3,
    }),
  );
  for (const [path, lines] of Object.entries(archive)) {
    const name = path.split('/node_modules/')[1];
    if (!name) continue;
    const coverage = files.get(name) ?? new Map();
    files.set(name, coverage);
    for (const { line, isExecutable, executionCount } of lines) {
      if (!isExecutable) continue;
      coverage.set(line, coverage.get(line) === true || executionCount > 0);
    }
  }
}

const rows = buildPatchRows(readPatchedSources('.', 'ios'), path =>
  files.get(path),
);
console.log(formatCoverageTable(rows).join('\n'));
checkMinimum(rows, min);
