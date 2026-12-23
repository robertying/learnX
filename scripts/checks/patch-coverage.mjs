// The coverage of the native lines the patches in patches/ add to libraries:
// scripts/checks/ios-patch-coverage.mjs reads it from Xcode's result bundles,
// scripts/checks/android-patch-coverage.mjs from JaCoCo's reports. A
// library's own lines don't count, only the ones a patch adds or changes.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Headers are left out: they hold declarations, not code that runs.
const NATIVE_SOURCE = /\.(?:swift|m|mm|kt|java)$/;

/**
 * The lines a patch adds to each file, by the line's number in the patched
 * file.
 *
 * @param {string} patch
 * @returns {Map<string, Map<number, string>>}
 */
export const parseAddedLines = patch => {
  const files = new Map();
  let lines;
  let path = '';
  let next = 0;
  // Lines of the hunk still to come: a removed "-- x" or an added "++ x"
  // reads like a file header, which only comes between hunks.
  let oldLeft = 0;
  let newLeft = 0;
  for (const line of patch.split('\n')) {
    if (oldLeft > 0 || newLeft > 0) {
      if (line.startsWith('+')) {
        if (!lines) files.set(path, (lines = new Map()));
        lines.set(next++, line.slice(1));
        newLeft--;
      } else if (line.startsWith('-')) {
        oldLeft--;
      } else if (!line.startsWith('\\')) {
        next++;
        oldLeft--;
        newLeft--;
      }
      continue;
    }
    const file = /^\+\+\+ b\/(.+)$/.exec(line);
    if (file) {
      path = file[1];
      lines = undefined;
      continue;
    }
    const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk) {
      oldLeft = Number(hunk[1] ?? 1);
      next = Number(hunk[2]);
      newLeft = Number(hunk[3] ?? 1);
    }
  }
  return files;
};

/**
 * The native sources the patches add lines to, on one platform.
 *
 * @param {string} root the repo's
 * @param {'ios' | 'android'} platform
 * @returns {{ path: string, added: Map<number, string> }[]} `path` as
 *   <package>/<path in the package>
 */
export const readPatchedSources = (root, platform) => {
  const dir = join(root, 'patches');
  return readdirSync(dir)
    .filter(name => name.endsWith('.patch'))
    .flatMap(name => {
      // As pnpm names them: <name>@<version>.patch, a scoped package's "/" as "__"
      const packageName = name.replace(/@[^@]+\.patch$/, '').replace('__', '/');
      return [...parseAddedLines(readFileSync(join(dir, name), 'utf8'))]
        .filter(
          ([path]) =>
            NATIVE_SOURCE.test(path) &&
            // Libraries keep Apple code in ios/ or apple/.
            path.startsWith('android/') === (platform === 'android'),
        )
        .map(([path, added]) => ({ path: `${packageName}/${path}`, added }));
    });
};

/**
 * The added lines that look like code that runs, going by their text alone:
 * not blank, a comment, an import, a directive or only brackets.
 */
const findCode = added => {
  let inComment = false;
  return [...added.keys()].filter(number => {
    const text = (added.get(number) ?? '').trim();
    const isComment = inComment || text.startsWith('/*');
    if (isComment) inComment = !text.includes('*/');
    return !isComment && !/^(?:$|\/\/|#|@?import\b|[{}()\][;,\s]+$)/.test(text);
  });
};

/** Consecutive numbers as ranges: 4-6, 9 */
const formatRanges = numbers => {
  const ranges = [];
  for (const number of numbers) {
    const last = ranges.at(-1);
    if (last?.[1] === number - 1) last[1] = number;
    else ranges.push([number, number]);
  }
  return ranges
    .map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`))
    .join(', ');
};

/**
 * A coverage table row for each patched source with added code, naming the
 * lines no test runs. `getCoverage` gives a file's executable lines and
 * whether a test ran each, or undefined for a file no report has: all its
 * added code then counts as not covered, so a patch no test builds can't go
 * unseen.
 *
 * @param {{ path: string, added: Map<number, string> }[]} sources
 * @param {(path: string) => Map<number, boolean> | undefined} getCoverage
 */
export const buildPatchRows = (sources, getCoverage) =>
  sources
    .map(({ path, added }) => {
      const coverage = getCoverage(path);
      const lines = coverage
        ? [...added.keys()].filter(number => coverage.has(number))
        : findCode(added);
      const missed = lines.filter(number => !coverage?.get(number));
      const note = coverage
        ? missed.length > 0 && `  not run: ${formatRanges(missed)}`
        : '  in no report';
      return {
        path: `${path}${note || ''}`,
        covered: lines.length - missed.length,
        executable: lines.length,
      };
    })
    .filter(row => row.executable > 0);
