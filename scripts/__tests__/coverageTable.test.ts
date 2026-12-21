// The line coverage table of scripts/checks/android-coverage.mjs and
// scripts/checks/native-coverage.mjs.
import { formatCoverageTable } from '../checks/coverage-table.mjs';

it('lists each file, then the total', () => {
  expect(
    formatCoverageTable([
      { path: 'ios/A.swift', covered: 6, executable: 8 },
      { path: 'modules/B.swift', covered: 0, executable: 0 },
    ]),
  ).toEqual([
    '  75.0%     6/8     ios/A.swift',
    ' 100.0%     0/0     modules/B.swift',
    '  75.0%     6/8     total',
  ]);
});

it('counts nothing as fully covered', () => {
  expect(formatCoverageTable([])).toEqual([' 100.0%     0/0     total']);
});

it('names the untested files, which the total leaves out', () => {
  expect(
    formatCoverageTable(
      [{ path: 'ios/A.swift', covered: 6, executable: 8 }],
      ['ios/B.swift'],
    ),
  ).toEqual([
    '  75.0%     6/8     ios/A.swift',
    '          untested  ios/B.swift',
    '  75.0%     6/8     total, without 1 untested',
  ]);
});
