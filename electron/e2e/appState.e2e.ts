// The app's state follows the window's focus on Windows and Linux: with
// another app in front learnX counts as left, though its window still shows,
// and coming back after a while checks the login again, as on the phone.
// A test's own window never has the focus, so the test says when it changes
// (mainProcess.ts), and moves the page's clock for the time away.
import { expect, test } from './fixtures.ts';
import { matchText } from './maestroEnv.ts';
import { getShown } from './steps.ts';

test('logs in again on coming back to a window left behind another app', async ({
  window,
  main,
  login,
}) => {
  await login();
  const loggingIn = getShown(
    window.getByTestId('toast').getByText(matchText('T_loggingIn')),
  );
  await expect(loggingIn).toBeHidden();

  // Away for a moment: nothing to check again.
  await main.setWindowFocused(false);
  expect(await main.windowVisible()).toBe(true);
  await main.setWindowFocused(true);
  await expect(loggingIn).toBeHidden();

  // Away past the time the app trusts its session for.
  await main.setWindowFocused(false);
  await window.clock.setFixedTime(Date.now() + 11 * 60 * 1000);
  await main.setWindowFocused(true);
  await expect(loggingIn).toBeVisible();
});
