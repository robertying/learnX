// The Electron app's keyboard commands and zoom while focus is in a web view
// (a notice's body): the web view's page has its own renderer, so the main
// process hands the commands to the window's page (electron/shortcuts.ts),
// and zooms the window for Ctrl+wheel there too. Playwright's keyboard and
// mouse reach the page past the main process (no `before-input-event`), so
// the input is sent to the web view as the system sends it.
import type { ElectronApplication, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { getById, openCard, openTab, waitForWebView } from './steps.ts';

type Input =
  | { type: 'key'; keyCode: string; modifiers?: string[] }
  | { type: 'wheel'; deltaY: number; modifiers: string[] };

/** Sends `input` to the notice body's web view, through the main process. */
const sendToWebView = (app: ElectronApplication, input: Input) =>
  app.evaluate(({ webContents }, sent) => {
    const guest = webContents
      .getAllWebContents()
      .find(contents => contents.getType() === 'webview')!;
    if (sent.type === 'key') {
      for (const type of ['keyDown', 'keyUp'] as const) {
        guest.sendInputEvent({
          type,
          keyCode: sent.keyCode,
          modifiers: sent.modifiers as never,
        });
      }
    } else {
      guest.sendInputEvent({
        type: 'mouseWheel',
        x: 20,
        y: 20,
        deltaY: sent.deltaY,
        wheelTicksY: Math.sign(sent.deltaY),
        canScroll: true,
        modifiers: sent.modifiers as never,
      } as Electron.MouseWheelInputEvent);
    }
  }, input);

const openNotice = async (app: ElectronApplication, window: Page) => {
  await openTab(window, 'notices');
  await openCard(window, 'MOCK_NOTICE', 'notice-detail');
  await waitForWebView(app);
};

test("takes the app's commands pressed in a notice's body", async ({
  window,
  app,
  login,
}) => {
  await login();
  await openNotice(app, window);

  await sendToWebView(app, {
    type: 'key',
    keyCode: 'F',
    modifiers: ['control'],
  });
  await expect(getById(window, 'search-box')).toBeVisible();
  await window.keyboard.press('Escape');
  await expect(getById(window, 'search-box')).toBeHidden();

  await sendToWebView(app, {
    type: 'key',
    keyCode: ',',
    modifiers: ['control'],
  });
  await expect(getById(window, 'settings-list')).toBeVisible();
});

test("zooms with Ctrl+wheel, also over a notice's body", async ({
  window,
  app,
  login,
}) => {
  test.skip(
    process.platform === 'darwin',
    'Chromium zooms for a pinch on macOS, never for Ctrl+wheel',
  );
  await login();
  await openNotice(app, window);
  const zoom = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.getZoomLevel(),
    );
  expect(await zoom()).toBe(0);

  // Electron sends a wheel event as two (the scroll's start and end), each
  // a zoom step: only the direction is checked.
  await sendToWebView(app, {
    type: 'wheel',
    deltaY: 120,
    modifiers: ['control'],
  });
  await expect.poll(zoom).toBeGreaterThan(0);
  await sendToWebView(app, {
    type: 'wheel',
    deltaY: -120,
    modifiers: ['control'],
  });
  await expect.poll(zoom).toBe(0);
});
