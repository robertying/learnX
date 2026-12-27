// The Maestro flows' subflows (.maestro/subflows) for the Electron app: the
// same steps by the same test IDs and texts. The window is wide enough for
// the split views, so a detail opens beside its list instead of over it.
import type { ElectronApplication, Locator, Page } from '@playwright/test';
import { expect } from './fixtures.ts';
import { matchExact, matchText } from './maestroEnv.ts';

/**
 * The first of these that shows: tabs and split panes stay mounted when
 * hidden, so only what's on screen counts.
 */
export const getShown = (locator: Locator) =>
  locator.filter({ visible: true }).first();

/**
 * Waits for the window to draw what the page shows now. Playwright acts once
 * the page's DOM has changed, and the page finds what a click lands on from
 * its DOM, except over a web view: the window sends input to a web view by
 * the last frame it drew. So a click on a page that just covered one (the
 * submission page pushed over an assignment's description) could reach the
 * web view, a frame late. A screenshot waits for a new frame.
 */
export const waitUntilDrawn = async (window: Page) => {
  await window.screenshot();
};

/**
 * Waits for a notice's web view to have its page: it shows in the window
 * before the main process has contents to send input or a download to.
 */
export const waitForWebView = (app: ElectronApplication) =>
  expect
    .poll(() =>
      app.evaluate(({ webContents }) =>
        webContents
          .getAllWebContents()
          .some(
            contents =>
              contents.getType() === 'webview' &&
              contents.getURL() !== '' &&
              !contents.isLoading(),
          ),
      ),
    )
    .toBe(true);

/** An element by its testID, where it shows. */
export const getById = (window: Page, id: string) =>
  getShown(window.getByTestId(id));

export type Tab =
  | 'today'
  | 'notices'
  | 'assignments'
  | 'files'
  | 'courses'
  | 'settings';

/** subflows/tab.yaml: a tab of the navigation pane. */
export const openTab = async (window: Page, tab: Tab) => {
  await window.getByTestId(`tab-${tab}`).click();
  await expect(window.getByTestId(`tab-${tab}`)).toHaveAttribute(
    'aria-selected',
    'true',
  );
};

/** A card by a mock item's text (`MOCK_NOTICE`), where it shows. */
export const getCard = (window: Page, mock: string) =>
  getShown(window.getByRole('button', { name: matchText(mock) }));

/** subflows/open.yaml: opens a card and waits for its detail. */
export const openCard = async (window: Page, mock: string, detail: string) => {
  await getCard(window, mock).click();
  await expect(getById(window, detail)).toBeVisible();
  // It may have replaced a page with a web view.
  await waitUntilDrawn(window);
};

/**
 * subflows/card-actions.yaml: chooses a card's action from its context menu,
 * the native menu a right-click shows (recorded by the main process's
 * stand-in, which clicks the item).
 */
export const chooseCardAction = async (
  window: Page,
  main: {
    record: () => Promise<{ menus: { labels: string[] }[] }>;
    chooseMenuItem: (label: RegExp) => Promise<void>;
  },
  mock: string,
  action: string,
) => {
  const shownMenus = (await main.record()).menus.length;
  await getCard(window, mock).click({ button: 'right' });
  await expect
    .poll(async () => (await main.record()).menus.length)
    .toBeGreaterThan(shownMenus);
  await main.chooseMenuItem(matchExact(action));
};

/**
 * Opens the menu `button` drops and waits until it takes keys: Fluent moves
 * focus into a menu a moment after it shows, while it fades in. A key
 * pressed before that goes to whatever had focus, or to a tooltip still
 * showing (which Esc closes instead of the menu).
 */
export const openMenu = async (window: Page, button: Locator) => {
  await button.click();
  await expect(window.getByRole('menu').locator(':focus')).toBeAttached();
};

/** subflows/filter.yaml: a choice of the list's Filter menu. */
export const filter = async (window: Page, choice: string) => {
  await openMenu(
    window,
    getShown(window.getByRole('button', { name: matchExact('T_filter') })),
  );
  await window
    .getByRole('menuitemradio', { name: new RegExp(matchText(choice).source) })
    .click();
};

/** subflows/settings.yaml: the Settings tab. */
export const openSettings = async (window: Page) => {
  await openTab(window, 'settings');
  await expect(getById(window, 'settings-list')).toBeVisible();
};

/** subflows/settings-page.yaml: a Settings row and the page it opens. */
export const openSettingsPage = async (
  window: Page,
  row: string,
  page: string,
) => {
  await getById(window, row).click();
  await expect(getById(window, page)).toBeVisible();
};

/**
 * subflows/back.yaml and close.yaml: the detail pane's back link (React
 * Navigation's, named after the screen it goes back to), which also closes
 * what opens as a sheet on the phone (the submission page, courseX).
 */
export const goBack = async (window: Page) => {
  await getShown(window.getByRole('link', { name: /, back$/ })).click();
};

/**
 * subflows/back-to-settings.yaml: back to the Settings list, where a page
 * covers it (a narrow window); a wide one shows pages beside it.
 */
export const backToSettings = async (window: Page) => {
  if (!(await getById(window, 'settings-list').isVisible())) {
    await goBack(window);
  }
  await expect(getById(window, 'settings-list')).toBeVisible();
};

/** The switch of a toggle row by its testID. */
export const getToggle = (window: Page, id: string) =>
  getById(window, id)
    .getByRole('switch')
    .or(window.locator(`[data-testid="${id}"][role="switch"]`))
    .first();

/**
 * subflows/toggle.yaml: flips a toggle row by its testID and checks its new
 * state, after `confirm` (a dialog's button) if one asks.
 */
export const toggle = async (
  window: Page,
  id: string,
  on: boolean,
  confirm?: string,
) => {
  const control = getToggle(window, id);
  await control.scrollIntoViewIfNeeded();
  await control.click();
  if (confirm) {
    await window.getByRole('button', { name: matchExact(confirm) }).click();
  }
  if (on) {
    await expect(control).toBeChecked();
  } else {
    await expect(control).not.toBeChecked();
  }
};

/** subflows/search.yaml: searches from the list's header. */
export const search = async (window: Page, term: string) => {
  await getShown(
    window.getByRole('button', { name: matchExact('T_search') }),
  ).click();
  const box = getShown(window.getByTestId('search-box'));
  await box.fill(term);
  return box;
};
