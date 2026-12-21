// .maestro/05-favorite-archive.yaml: favorites and archives a notice from its
// context menu (a native menu here) and puts it back, filtering the list each
// time. Cards don't swipe on the desktop: the buttons that show while the
// pointer is on a card stand in for iOS's swipe actions.
import { expect, test } from './fixtures.ts';
import { matchExact } from './maestroEnv.ts';
import { getCard, chooseCardAction, filter, openTab } from './steps.ts';

test('favorites and archives a notice from its context menu', async ({
  window,
  main,
  login,
}) => {
  await login();
  await openTab(window, 'notices');

  await chooseCardAction(window, main, 'MOCK_NOTICE', 'T_favorite');
  await filter(window, 'T_fav');
  await expect(getCard(window, 'MOCK_NOTICE')).toBeVisible();

  await chooseCardAction(window, main, 'MOCK_NOTICE', 'T_unfavorite');
  await expect(getCard(window, 'MOCK_NOTICE')).toBeHidden();

  await filter(window, 'T_all');
  await chooseCardAction(window, main, 'MOCK_NOTICE', 'T_archive');
  await expect(getCard(window, 'MOCK_NOTICE')).toBeHidden();
  await filter(window, 'T_archived');
  await expect(getCard(window, 'MOCK_NOTICE')).toBeVisible();

  await chooseCardAction(window, main, 'MOCK_NOTICE', 'T_unarchive');
  await filter(window, 'T_all');
  await expect(getCard(window, 'MOCK_NOTICE')).toBeVisible();
});

test('favorites and archives a notice from its hover buttons', async ({
  window,
  login,
}) => {
  await login();
  await openTab(window, 'notices');
  /**
   * A button the card shows while the pointer is on it. Looked for in the
   * card's own menu view (the innermost element holding both): the card the
   * pointer just left can still show its buttons until React renders again,
   * and the first visible one in the window may be that card's.
   */
  const hoverButton = async (action: string) => {
    const notice = getCard(window, 'MOCK_NOTICE');
    await notice.hover();
    const button = window.getByRole('button', { name: matchExact(action) });
    await window
      .locator('div')
      .filter({ has: notice })
      .filter({ has: button })
      .last()
      .getByRole('button', { name: matchExact(action) })
      .click();
  };

  await hoverButton('T_favorite');
  await filter(window, 'T_fav');
  await expect(getCard(window, 'MOCK_NOTICE')).toBeVisible();
  await hoverButton('T_unfavorite');
  await expect(getCard(window, 'MOCK_NOTICE')).toBeHidden();

  await filter(window, 'T_all');
  await hoverButton('T_archive');
  await expect(getCard(window, 'MOCK_NOTICE')).toBeHidden();
  await filter(window, 'T_archived');
  await hoverButton('T_unarchive');
  await expect(getCard(window, 'MOCK_NOTICE')).toBeHidden();
  await filter(window, 'T_all');
  await expect(getCard(window, 'MOCK_NOTICE')).toBeVisible();
});
