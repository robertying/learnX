// .maestro/07-screens.yaml: opens every other screen: the Schedule, the
// submission page, a course's information and courseX page, a category of a course's
// files, every course's courseX and every Settings page.
// Swipe Actions isn't in the Electron app's Settings (cards don't swipe).
import { expect, test } from './fixtures.ts';
import { matchExact } from './maestroEnv.ts';
import {
  backToSettings,
  getById,
  goBack,
  openCard,
  openSettings,
  openSettingsPage,
  openTab,
  getShown,
} from './steps.ts';

test('opens every other screen', async ({ window, login }) => {
  await login();

  await getById(window, 'today-schedule').click();
  await expect(getById(window, 'schedule')).toBeVisible();

  await openTab(window, 'assignments');
  await openCard(window, 'MOCK_ASSIGNMENT', 'assignment-detail');
  await getShown(
    window.getByRole('button', { name: matchExact('T_submit') }),
  ).click();
  await expect(getById(window, 'assignmentSubmission')).toBeVisible();
  await expect(getById(window, 'pickAttachment')).toBeVisible();
  await goBack(window);
  await expect(getById(window, 'assignmentSubmission')).toBeHidden();

  await openTab(window, 'courses');
  await openCard(window, 'MOCK_COURSE', 'course-detail');
  await getShown(
    window.getByRole('button', { name: matchExact('T_courseInformation') }),
  ).click();
  const information = getById(window, 'course-information');
  await expect(information.getByTestId('class-place').first()).toBeVisible();
  await information.getByTestId('course-information-courseX').click();
  await expect(getById(window, 'courseXReload')).toBeVisible();
  await goBack(window);
  await expect(getById(window, 'courseXReload')).toBeHidden();
  await goBack(window);
  await expect(information).toBeHidden();

  // A category of the course's files, whose cards leave out its name.
  const course = getById(window, 'course-detail');
  await course.getByRole('tab', { name: matchExact('T_files') }).click();
  await getShown(course.getByTestId('file-category')).click();
  const category = getById(window, 'course-file-category');
  await expect(category.getByTestId('file-card')).toBeVisible();
  await goBack(window);
  await expect(category).toBeHidden();

  // Every course's courseX, from the Courses list's More menu: about the
  // whole app, so over the whole window (with Close) even beside a course.
  await getById(window, 'more').click();
  await getById(window, 'more-courseX').click();
  await expect(getById(window, 'courseXReload')).toBeVisible();
  await getShown(
    window.getByRole('button', { name: matchExact('T_close') }),
  ).click();
  await expect(getById(window, 'courseXReload')).toBeHidden();

  await openSettings(window);
  for (const [row, page] of [
    ['settings-semester', 'semester-selection'],
    ['settings-notifications', 'notification-settings'],
    ['settings-calendar', 'calendar-settings'],
    ['settings-downloads', 'downloads'],
    ['settings-course-sharing', 'course-information-sharing'],
    ['settings-maintainer', 'maintainer'],
    ['settings-help', 'help'],
  ] as const) {
    await openSettingsPage(window, row, page);
    await backToSettings(window);
  }
  await getById(window, 'settings-whats-new').click();
  await expect(getById(window, 'whats-new')).toBeVisible();
  await getById(window, 'whats-new-continue').click();
  await expect(getById(window, 'whats-new')).toBeHidden();
  await expect(getById(window, 'settings-list')).toBeVisible();
});
