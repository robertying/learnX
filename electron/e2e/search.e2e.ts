// .maestro/06-search.yaml: searches, switches the result tabs, leaves out
// archived items with the filter menu and opens a result.
import { expect, test } from './fixtures.ts';
import { matchExact, readMaestroEnv, matchText } from './maestroEnv.ts';
import {
  getById,
  getCard,
  openMenu,
  openTab,
  search,
  getShown,
} from './steps.ts';

test('searches and opens a result', async ({ window, login }) => {
  await login();
  await openTab(window, 'notices');
  await search(window, readMaestroEnv().MOCK_SEARCH_TERM);
  await expect(getCard(window, 'MOCK_SEARCH_NOTICE')).toBeVisible();
  await expect(getCard(window, 'MOCK_SEARCH_ASSIGNMENT')).toBeVisible();

  const tabs = getById(window, 'search-tabs');
  await tabs.getByRole('tab', { name: matchExact('T_assignments') }).click();
  await expect(getCard(window, 'MOCK_SEARCH_NOTICE')).toBeHidden();
  await expect(getCard(window, 'MOCK_SEARCH_ASSIGNMENT')).toBeVisible();
  await tabs.getByRole('tab', { name: matchExact('T_files') }).click();
  await expect(getCard(window, 'MOCK_SEARCH_ASSIGNMENT')).toBeHidden();
  await expect(getById(window, 'file-card')).toBeVisible();

  // The file is archived (data/mock.ts), and archived items are in by
  // default: the filter menu leaves it out and takes it back.
  const filterMenu = getShown(
    window.getByRole('button', { name: matchExact('T_filter') }),
  );
  const archived = window.getByRole('menuitemcheckbox', {
    name: matchText('T_archived'),
  });
  await openMenu(window, filterMenu);
  await archived.click();
  await window.keyboard.press('Escape');
  await expect(getById(window, 'file-card')).toBeHidden();
  await openMenu(window, filterMenu);
  await expect(archived).toHaveAttribute('aria-checked', 'false');
  await archived.click();
  await window.keyboard.press('Escape');
  await expect(getById(window, 'file-card')).toBeVisible();

  await tabs.getByRole('tab', { name: matchExact('T_all') }).click();
  await expect(getCard(window, 'MOCK_SEARCH_NOTICE')).toBeVisible();

  await getCard(window, 'MOCK_SEARCH_NOTICE').click();
  await expect(getById(window, 'notice-detail')).toBeVisible();
});

test('shows no results', async ({ window, login }) => {
  await login();
  await search(window, 'zzzqqq');
  await expect(
    getShown(window.getByText(matchExact('T_noResults'))),
  ).toBeVisible();
  await expect(
    getShown(window.getByText(matchExact('T_noResultsDescription'))),
  ).toBeVisible();
});
