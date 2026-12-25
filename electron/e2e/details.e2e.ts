// .maestro/03-details.yaml: opens a notice, an assignment and a file, each
// beside its list, and names the window after the one open.
import type { ElectronApplication } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { matchText } from './maestroEnv.ts';
import { getById, openCard, openTab } from './steps.ts';

/** The window's title, as Alt+Tab, the taskbar and screen readers say it. */
const windowTitle = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].title);

test('opens a notice, an assignment and a file', async ({
  app,
  window,
  login,
}) => {
  await login();

  await openTab(window, 'notices');
  await openCard(window, 'MOCK_NOTICE', 'notice-detail');
  await expect(
    getById(window, 'notice-detail').getByRole('heading', {
      name: matchText('MOCK_NOTICE'),
    }),
  ).toBeVisible();
  await expect
    .poll(() => windowTitle(app))
    .toMatch(new RegExp(`^(${matchText('MOCK_NOTICE').source}) - learnX$`));

  await openTab(window, 'assignments');
  await openCard(window, 'MOCK_ASSIGNMENT', 'assignment-detail');
  await expect(
    getById(window, 'assignment-detail').getByText(
      matchText('MOCK_ASSIGNMENT_ATTACHMENT'),
    ),
  ).toBeVisible();

  await openTab(window, 'files');
  await openCard(window, 'MOCK_FILE', 'file-detail');
});

test('sizes a notice to its content, with nothing to scroll inside it', async ({
  window,
  login,
}) => {
  await login();
  await openTab(window, 'notices');
  await openCard(window, 'MOCK_NOTICE', 'notice-detail');
  const view = getById(window, 'notice-detail').locator('webview').first();
  const run = (code: string) =>
    view.evaluate(
      (element, script) =>
        (
          element as HTMLElement & {
            executeJavaScript(code: string): Promise<unknown>;
          }
        )
          .executeJavaScript(script)
          .catch(() => null),
      code,
    );
  await expect
    .poll(() => run('document.querySelector("#root p") !== null'))
    .toBe(true);

  // Taller than the box the content gives it, as an image can be.
  await run(
    `document.querySelector('#root').insertAdjacentHTML('beforeend', '<div style="height: 20px"><div style="height: 600px"></div></div>'); true`,
  );
  await expect
    .poll(() =>
      run(`(() => {
        const root = document.querySelector('#root');
        return root.scrollHeight >= 600 &&
          root.scrollHeight === root.clientHeight &&
          document.documentElement.scrollHeight === innerHeight;
      })()`),
    )
    .toBe(true);
});
