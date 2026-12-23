// Prints how much of the Kotlin and Java that the patches in patches/ add is
// run by android/patch-tests, from the JaCoCo XML report of the patched
// libraries. Run from the repo root by scripts/checks/test-android.sh.
//
//   node scripts/checks/android-patch-coverage.mjs [--min=<percent>] <report.xml>
//
// With --min, it fails when the coverage is below that percent.
import { readFileSync } from 'node:fs';
import {
  checkMinimum,
  formatCoverageTable,
  parseMinArg,
} from './coverage-table.mjs';
import { buildPatchRows, readPatchedSources } from './patch-coverage.mjs';

const { min, rest } = parseMinArg(process.argv.slice(2));

/** Each source's executable lines, by its package path (expo/modules/ui/X.kt). */
const files = new Map();
for (const pkg of readFileSync(rest[0], 'utf8').matchAll(
  /<package name="([^"]*)">([\s\S]*?)<\/package>/g,
)) {
  for (const file of pkg[2].matchAll(
    /<sourcefile name="([^"]*)">([\s\S]*?)<\/sourcefile>/g,
  )) {
    files.set(
      `${pkg[1]}/${file[1]}`,
      new Map(
        // ci: the line's instructions that ran
        [...file[2].matchAll(/<line nr="(\d+)"[^>]*? ci="(\d+)"/g)].map(
          line => [Number(line[1]), Number(line[2]) > 0],
        ),
      ),
    );
  }
}

const rows = buildPatchRows(readPatchedSources('.', 'android'), path =>
  files.get(path.replace(/^.*?\/src\/main\/(?:java|kotlin)\//, '')),
);
console.log(formatCoverageTable(rows).join('\n'));
checkMinimum(rows, min);
