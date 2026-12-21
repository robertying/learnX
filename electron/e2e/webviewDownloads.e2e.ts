// A file a web view downloads (a link in courseX, a notice's attachment
// link) is saved as the app's own Save As saves one: the window's save dialog
// (the main process's stand-in here), starting in Downloads, instead of
// Chromium's own, and a toast says it was saved. The download is started from
// the main process, as a link that answers with a file starts one.
import fs from 'node:fs';
import path from 'node:path';
import { MOCK_FILES } from '../files.ts';
import { expect, mockFilesDir, test } from './fixtures.ts';
import { matchText } from './maestroEnv.ts';
import { openCard, openTab, getShown } from './steps.ts';

test.beforeEach(async ({ main }) => {
  await main.serveSites({ mockFilesDir });
});

test("saves a web view's download where the user picks", async ({
  window,
  app,
  main,
  dataDir,
  login,
}) => {
  await login();
  await openTab(window, 'notices');
  await openCard(window, 'MOCK_NOTICE', 'notice-detail');
  await expect(window.locator('webview').first()).toBeVisible();

  const target = path.join(dataDir, 'picked-folder', 'Solution.pdf');
  fs.mkdirSync(path.dirname(target));
  await main.stub({ save: target });
  await app.evaluate(({ webContents }, url) => {
    webContents
      .getAllWebContents()
      .find(contents => contents.getType() === 'webview')!
      .downloadURL(url);
  }, `${MOCK_FILES}homework-solution.pdf`);

  await expect.poll(() => fs.existsSync(target)).toBe(true);
  // The page says so, under the name it was saved as.
  await expect(
    getShown(
      window.getByTestId('toast').getByText(matchText('T_saveFileSucceeded')),
    ),
  ).toContainText('Solution.pdf');
  expect(fs.readFileSync(target)).toEqual(
    fs.readFileSync(path.join(mockFilesDir, 'homework-solution.pdf')),
  );
  const { dialogs } = await main.record();
  expect(dialogs).toEqual([
    {
      type: 'save',
      options: {
        defaultPath: expect.stringMatching(/homework-solution\.pdf$/),
      },
    },
  ]);
});
