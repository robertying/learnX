// Submitting an assignment in the Electron app: the attachment comes from
// the system's open dialog (answered by the main process's stand-in) or is
// dragged onto the submission page from the file manager, then goes up to
// the mock server. 07-screens opens the page and undoes removing an uploaded
// attachment, as the last test here; the others send it.
import fs from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { matchExact, matchText } from './maestroEnv.ts';
import {
  filter,
  getById,
  waitUntilDrawn,
  openCard,
  openTab,
  getShown,
} from './steps.ts';

const openSubmission = async (window: Page, submitted = false) => {
  await openTab(window, 'assignments');
  if (submitted) {
    await filter(window, 'T_finished');
  }
  await openCard(
    window,
    submitted ? 'MOCK_SUBMITTED_ASSIGNMENT' : 'MOCK_ASSIGNMENT',
    'assignment-detail',
  );
  await getShown(
    window.getByRole('button', { name: matchExact('T_submit') }),
  ).click();
  await expect(getById(window, 'assignmentSubmission')).toBeVisible();
  // Over the assignment's description, a web view.
  await waitUntilDrawn(window);
};

/** Submits, confirmed in the dialog, and waits for it to go through. */
const submit = async (window: Page) => {
  await getShown(
    window.getByRole('button', { name: matchExact('T_submit') }),
  ).click();
  await window
    .getByRole('dialog')
    .getByRole('button', { name: matchExact('T_submit') })
    .click();
  await expect(
    getShown(
      window
        .getByTestId('toast')
        .getByText(matchExact('T_assignmentSubmissionSucceeded')),
    ),
  ).toBeVisible();
  await expect(getById(window, 'assignmentSubmission')).toBeHidden();
};

test('submits a file chosen in the open dialog', async ({
  window,
  main,
  dataDir,
  login,
}) => {
  const report = path.join(dataDir, 'report.pdf');
  fs.writeFileSync(report, '%PDF-1.4\n% learnX E2E\n');
  await login();
  await openSubmission(window);

  // No choice of where from: Windows and Linux keep photos in files, so
  // Choose Attachment goes straight to the open dialog.
  await main.stub({ open: [report] });
  await getById(window, 'pickAttachment').click();
  await expect(getShown(window.getByText('report.pdf'))).toBeVisible();
  await expect(getById(window, 'submissionFilename')).toBeVisible();
  await expect(window.getByRole('dialog')).toHaveCount(0);
  const pickAgain = getShown(
    window.getByRole('button', {
      name: matchExact('T_chooseAnotherAttachment'),
    }),
  );
  await expect(pickAgain).toBeVisible();

  // Another one, a picture: the same open dialog.
  const photo = path.join(dataDir, 'photo.png');
  fs.copyFileSync(
    path.join(import.meta.dirname, '..', 'icons', 'icon.png'),
    photo,
  );
  await main.stub({ open: [photo] });
  await pickAgain.click();
  await expect(getShown(window.getByText('photo.png'))).toBeVisible();
  await expect(window.getByText('report.pdf')).toHaveCount(0);

  await submit(window);
});

test('submits a file dropped onto the page', async ({ window, login }) => {
  await login();
  await openSubmission(window);

  // What a drag from the file manager carries: a file.
  const files = await window.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File(['learnX E2E'], 'dropped.txt', { type: 'text/plain' }),
    );
    return transfer;
  });
  const target = getById(window, 'pickAttachment');
  await target.dispatchEvent('dragenter', { dataTransfer: files });
  await target.dispatchEvent('dragover', { dataTransfer: files });
  await expect(getById(window, 'file-drop-overlay')).toBeVisible();
  await expect(
    getShown(window.getByText(matchExact('T_dropToAttach'))),
  ).toBeVisible();
  await target.dispatchEvent('drop', { dataTransfer: files });
  await expect(getById(window, 'file-drop-overlay')).toBeHidden();
  await expect(getById(window, 'submissionFilename')).toBeVisible();

  await submit(window);
});

test('ignores a drag that carries no file', async ({ window, login }) => {
  await login();
  await openSubmission(window);
  const link = await window.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.setData('text/uri-list', 'https://learn.tsinghua.edu.cn/');
    return transfer;
  });
  const target = getById(window, 'pickAttachment');
  await target.dispatchEvent('dragenter', { dataTransfer: link });
  await target.dispatchEvent('drop', { dataTransfer: link });
  await expect(getById(window, 'file-drop-overlay')).toHaveCount(0);
  await expect(window.getByTestId('submissionFilename')).toHaveCount(0);
});

test('keeps the submission, in its sheet, when the window narrows', async ({
  app,
  window,
  login,
}) => {
  await login();
  await openSubmission(window);
  await getById(window, 'submissionContent').fill('My answer');

  // Too narrow for the detail pane: the assignment goes onto the list and
  // the submission into its sheet, with what was typed.
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setSize(600, 800),
  );
  const close = getShown(
    window.getByRole('button', { name: matchExact('T_close') }),
  );
  await expect(close).toBeVisible();
  await expect(getById(window, 'submissionContent')).toHaveValue('My answer');
  await close.click();
  await expect(getById(window, 'assignmentSubmission')).toBeHidden();
  await expect(getById(window, 'assignment-detail')).toBeVisible();
});

test('locks the submitted answer while removing its attachment, and brings back the typed one', async ({
  window,
  login,
}) => {
  await login();
  await openSubmission(window, true);
  const content = getById(window, 'submissionContent');
  const getButton = (name: string) =>
    getShown(window.getByRole('button', { name: matchExact(name) }));
  await content.fill('20261');

  await getButton('T_removeUploadedAttachment').click();
  await expect(content).toHaveValue(matchText('MOCK_SUBMITTED_ANSWER'));
  await expect(content).toBeDisabled();
  await expect(
    getShown(window.getByText(matchExact('T_contentWaitsForRemoval'))),
  ).toBeVisible();

  await getButton('T_cancelRemoval').click();
  await expect(content).toHaveValue('20261');
  await expect(content).toBeEnabled();
});
