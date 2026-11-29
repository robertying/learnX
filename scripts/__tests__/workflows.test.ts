// The GitHub Actions workflows and the repo's own actions: every action is
// pinned to a full commit SHA, and no checkout keeps the job's token.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '../..');
const workflowsDir = join(root, '.github/workflows');
const actionsDir = join(root, '.github/actions');

const files = [
  ...readdirSync(workflowsDir).map(name => join(workflowsDir, name)),
  ...readdirSync(actionsDir).map(name => join(actionsDir, name, 'action.yml')),
].map(path => ({
  name: path.slice(root.length + 1),
  lines: readFileSync(path, 'utf8').split('\n'),
}));

/** The `uses:` lines of every file, with the step's lines below them. */
const steps = files.flatMap(({ name, lines }) =>
  lines.flatMap((line, index) => {
    const match = /^(\s*)(?:- )?uses: (.+)$/.exec(line);
    if (!match) {
      return [];
    }
    // The step's other keys sit deeper than its `- ` and end at the next step
    // or a line as shallow as it.
    const indent = match[1].length;
    const rest = lines.slice(index + 1);
    const end = rest.findIndex(
      next => next.trim() !== '' && /^\s*/.exec(next)![0].length < indent,
    );
    return [
      {
        where: `${name}:${index + 1}`,
        uses: match[2],
        body: (end === -1 ? rest : rest.slice(0, end)).join('\n'),
      },
    ];
  }),
);

it('finds the steps', () => {
  expect(steps.length).toBeGreaterThan(10);
});

it('pins every action to a full commit SHA, with its release in a comment', () => {
  const unpinned = steps
    .filter(({ uses }) => !uses.startsWith('./'))
    .filter(
      ({ uses }) =>
        !/^[\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+(\.\d+)*$/.test(uses),
    )
    .map(({ where, uses }) => `${where} ${uses}`);
  expect(unpinned).toEqual([]);
});

// Nothing in CI pushes, so no checkout needs to keep the token.
it("doesn't keep the token in any checkout", () => {
  const persisted = steps
    .filter(({ uses }) => uses.startsWith('actions/checkout@'))
    .filter(({ body }) => !/^\s+persist-credentials: false$/m.test(body))
    .map(({ where }) => where);
  expect(persisted).toEqual([]);
});
