// The app's own Oxlint rules (lint/plugin.mjs), run on hand-made nodes, or by
// Oxlint where a rule looks at the code around a node.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import plugin from '../../lint/plugin.mjs';

const root = join(__dirname, '../..');

const run = (node: Record<string, unknown>) => {
  const reports: unknown[] = [];
  const visitors = plugin.rules['no-han-outside-translations'].create({
    report: (report: unknown) => reports.push(report),
  });
  visitors[node.type as keyof typeof visitors](node as never);
  return reports;
};

describe('no-han-outside-translations', () => {
  it.each([
    { type: 'Literal', value: '公告' },
    { type: 'TemplateElement', value: { raw: '作业 ${', cooked: '作业 ' } },
    { type: 'JSXText', value: '文件' },
  ])('reports Chinese in a $type', node => {
    expect(run(node)).toEqual([{ node, messageId: 'han' }]);
  });

  it.each([
    { type: 'Literal', value: 'Notices' },
    { type: 'Literal', value: 42 },
    { type: 'TemplateElement', value: { raw: 'a\\u516c', cooked: null } },
    { type: 'JSXText', value: '，' },
  ])('leaves other text alone: $value', node => {
    expect(run(node)).toEqual([]);
  });
});

describe('no-fixed-waits-in-tests', () => {
  const reported = [
    'await new Promise(resolve => setTimeout(resolve, 50));',
    'await new Promise(resolve => setTimeout(resolve, WAIT_MS));',
    'const wait = () => new Promise(done => { setTimeout(done, 1000); });',
    'await window.waitForTimeout(1000);',
  ];
  const allowed = [
    // A turn of the event loop
    'await new Promise(resolve => setTimeout(resolve, 0));',
    'await new Promise(resolve => setTimeout(resolve));',
    // Looking again and again
    'while (!isReady()) { await new Promise(resolve => setTimeout(resolve, 20)); }',
    // How long a stand-in takes
    'login.mockImplementation(() => new Promise(resolve => setTimeout(resolve, 5000)));',
    // Something the test does later
    'setTimeout(() => stop.abort(), 200);',
  ];

  it('reports waiting a fixed time, not polls, turns or stand-ins', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lint-'));
    try {
      writeFileSync(
        join(dir, '.oxlintrc.json'),
        JSON.stringify({
          jsPlugins: [join(root, 'lint/plugin.mjs')],
          categories: { correctness: 'off' },
          rules: { 'learnx/no-fixed-waits-in-tests': 'error' },
        }),
      );
      writeFileSync(
        join(dir, 'waits.mjs'),
        [...reported, ...allowed].join('\n'),
      );
      const { stdout } = spawnSync(
        join(root, 'node_modules/.bin/oxlint'),
        ['--format', 'json', 'waits.mjs'],
        { cwd: dir, encoding: 'utf8' },
      );
      const { diagnostics } = JSON.parse(stdout) as {
        diagnostics: { labels: { span: { line: number } }[] }[];
      };
      expect(
        diagnostics
          .map(({ labels }) => labels[0].span.line)
          .toSorted((a, b) => a - b),
      ).toEqual(reported.map((_, index) => index + 1));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
