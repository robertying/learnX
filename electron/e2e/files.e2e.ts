// What the Electron app does with a downloaded file instead of the phone's
// share sheet: previews PDFs and pictures on app://files/, opens a file in
// its default app, saves a copy with Save As and shows it in its folder,
// all through the main process's stand-ins (mainProcess.ts).
// Exporting every download is in downloads.e2e.ts.
import fs from 'node:fs';
import path from 'node:path';
import type { ElectronApplication } from '@playwright/test';
import { expect, mockFilesDir, test } from './fixtures.ts';
import { matchExact, matchText } from './maestroEnv.ts';
import {
  getById,
  getCard,
  goBack,
  openCard,
  openTab,
  getShown,
} from './steps.ts';

// The mock account's files come from this checkout, not GitHub.
test.beforeEach(async ({ main }) => {
  await main.serveSites({ mockFilesDir });
});

/** The URLs of the window's frames: the PDF preview is one of them. */
const frameUrls = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.mainFrame.framesInSubtree.map(
      frame => frame.url,
    ),
  );

const downloaded = async (window: import('@playwright/test').Page) => {
  await expect(getById(window, 'file-loading')).toBeHidden({ timeout: 60_000 });
  await expect(
    window
      .getByTestId('file-error')
      .or(window.getByTestId('file-preview-failed')),
  ).toHaveCount(0);
};

test('previews a PDF and a picture, and shows details for the rest', async ({
  app,
  window,
  login,
}) => {
  await login();
  await openTab(window, 'files');

  await openCard(window, 'MOCK_FILE', 'file-detail');
  await downloaded(window);
  await expect
    .poll(async () =>
      (await frameUrls(app)).some(url =>
        /^app:\/\/files\/cache\/.+\.pdf$/.test(url),
      ),
    )
    .toBe(true);

  await openCard(window, 'MOCK_IMAGE_FILE', 'file-detail');
  await downloaded(window);
  const image = getById(window, 'file-detail').locator(
    'img[src^="app://files/"]',
  );
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate(img => (img as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);

  // Not previewable: its details, with Open in Default App first.
  await openCard(window, 'MOCK_OTHER_FILE', 'file-detail');
  await downloaded(window);
  await expect(getById(window, 'file-info')).toBeVisible();
  await expect(
    getShown(window.getByText(matchText('T_fileOpensInDefaultApp'))),
  ).toBeVisible();
});

test('opens, saves and shows a file in its folder', async ({
  window,
  main,
  dataDir,
  login,
}) => {
  await login();
  await openTab(window, 'files');
  await openCard(window, 'MOCK_FILE', 'file-detail');
  await downloaded(window);
  /** A button of the detail pane's header. */
  const header = (name: string) =>
    getShown(window.getByRole('button', { name: matchExact(name) }));

  await header('T_openInDefaultApp').click();
  await expect
    .poll(async () => (await main.record()).openedPaths)
    .toHaveLength(1);
  const [opened] = (await main.record()).openedPaths;
  // In the test's data folder (as the system names it: Windows' temporary
  // folder can be a short 8.3 path, macOS's a link into /private).
  expect(
    fs.realpathSync.native(opened).startsWith(fs.realpathSync.native(dataDir)),
  ).toBe(true);
  expect(opened).toMatch(/\.pdf$/);

  const saved = path.join(dataDir, 'Saved.pdf');
  await main.stub({ save: saved });
  await header('T_saveAs').click();
  // Once the app says so: the copy shows in the folder before it's written.
  await expect(
    getShown(
      window.getByTestId('toast').getByText(matchText('T_saveFileSucceeded')),
    ),
  ).toBeVisible();
  expect(fs.readFileSync(saved).equals(fs.readFileSync(opened))).toBe(true);
  const save = (await main.record()).dialogs.find(d => d.type === 'save');
  expect(save?.options).toMatchObject({
    defaultPath: expect.stringMatching(/\.pdf$/),
  });

  // The details' buttons.
  await header('T_info').click();
  await expect(getById(window, 'file-info')).toBeVisible();
  await getById(window, 'file-info')
    .getByRole('button', { name: matchExact('T_showInFolder') })
    .click();
  await expect
    .poll(async () => (await main.record()).shownInFolder)
    .toEqual([opened]);
});

test("keeps Full Screen to the file's own tab", async ({ window, login }) => {
  await login();
  await openTab(window, 'files');
  await openCard(window, 'MOCK_FILE', 'file-detail');
  const header = (name: string) =>
    getShown(window.getByRole('button', { name: matchExact(name) }));

  // The list moves off the window's edge, and out of the keyboard's reach.
  const list = getCard(window, 'MOCK_OTHER_FILE');
  const master = window.getByTestId('split-master');
  await header('T_fullscreen').click();
  await expect(list).not.toBeInViewport();
  await expect(master).toHaveJSProperty('inert', true);
  await expect(header('T_exitFullscreen')).toBeVisible();

  // Another tab still shows its list, to pick something from.
  await openTab(window, 'notices');
  await expect(getCard(window, 'MOCK_NOTICE')).toBeInViewport();

  // Back in Files, the file is still full screen.
  await openTab(window, 'files');
  await expect(list).not.toBeInViewport();
  await header('T_exitFullscreen').click();
  await expect(list).toBeInViewport();
  await expect(master).toHaveJSProperty('inert', false);
});

test('brings the list back when going back from a full screen file', async ({
  window,
  login,
}) => {
  await login();
  await openTab(window, 'courses');
  await openCard(window, 'MOCK_COURSE', 'course-detail');
  const course = getById(window, 'course-detail');
  await course.getByRole('tab', { name: matchExact('T_files') }).click();
  // The course's own file (MOCK_FILE is another course's).
  await getShown(course.getByTestId('file-card')).click();
  await expect(getById(window, 'file-detail')).toBeVisible();

  const list = getCard(window, 'MOCK_COURSE');
  await getShown(
    window.getByRole('button', { name: matchExact('T_fullscreen') }),
  ).click();
  await expect(list).not.toBeInViewport();

  // The header's back leaves full screen with the file.
  await goBack(window);
  await expect(getById(window, 'course-detail')).toBeVisible();
  await expect(list).toBeInViewport();
});

// The PDF viewer in the preview has a download button of its own, which
// saves as Save As does, not through Chromium's dialog.
test("saves a PDF from the viewer's download button where the user picks", async ({
  app,
  window,
  main,
  dataDir,
  login,
}) => {
  await login();
  await openTab(window, 'files');
  await openCard(window, 'MOCK_FILE', 'file-detail');
  await downloaded(window);

  const saved = path.join(dataDir, 'Viewer.pdf');
  await main.stub({ save: saved });
  // The button is in the viewer's own frame, inside its shadow trees. It's there
  // before the document has loaded, but does nothing until then.
  await expect
    .poll(() =>
      app.evaluate(async ({ BrowserWindow }) => {
        const viewer =
          BrowserWindow.getAllWindows()[0].webContents.mainFrame.framesInSubtree.find(
            frame => frame.url.startsWith('chrome-extension://'),
          );
        return viewer
          ? viewer.executeJavaScript(
              `(() => {
                const find = (root, name, id) => {
                  for (const element of root.querySelectorAll('*')) {
                    if (element.localName === name && element.id === id) {
                      return element;
                    }
                    const inside =
                      element.shadowRoot && find(element.shadowRoot, name, id);
                    if (inside) {
                      return inside;
                    }
                  }
                  return null;
                };
                const toolbar = find(document, 'viewer-toolbar', 'toolbar');
                if (toolbar?.loadProgress !== 100) {
                  return false;
                }
                const button = find(toolbar.shadowRoot, 'cr-icon-button', 'save');
                button?.click();
                return Boolean(button);
              })()`,
              true,
            )
          : false;
      }),
    )
    .toBe(true);

  await expect.poll(() => fs.existsSync(saved)).toBe(true);
  expect(fs.readFileSync(saved).subarray(0, 4).toString()).toBe('%PDF');
  expect((await main.record()).dialogs).toEqual([
    {
      type: 'save',
      options: { defaultPath: expect.stringMatching(/\.pdf$/) },
    },
  ]);
});
