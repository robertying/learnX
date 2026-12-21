// What the Electron app does with a downloaded file instead of sharing it:
// opening it in its default app, showing it in the file manager and saving a
// copy where the user picks. It also saves an export's text where the user
// picks. The main process asks the system (electron/fileShell.ts); only
// called in the Electron app.
import { DownloadableFile } from 'data/types/state';
import { getFileName, sanitizeFileName } from 'helpers/filename';
import { t } from 'helpers/i18n';
import { getBridge } from 'web/bridge';
import { toSystemTexts } from 'web/systemText';

/**
 * Opens a downloaded file in its default app; throws if it couldn't. One
 * that would run a program asks first, in a dialog of the system's.
 */
export const openInDefaultApp = async (uri: string) => {
  const error = await getBridge().shell.open(
    uri,
    toSystemTexts({
      // The main process fills in the file's name.
      message: t('openRunnableTitle', { name: '{name}' }),
      detail: t('openRunnableMessage'),
      open: t('open'),
      cancel: t('cancel'),
    }),
  );
  if (error) {
    throw new Error(error);
  }
};

export const showInFolder = (uri: string) =>
  getBridge().shell.showInFolder(uri);

/**
 * Asks where to save a copy of a downloaded file, under its title. Resolves
 * to false when cancelled.
 */
export const saveFileAs = async (
  file: Pick<DownloadableFile, 'title' | 'fileType'>,
  uri: string,
) => (await getBridge().shell.saveAs(uri, getFileName(file))) !== null;

/**
 * Asks where to save text as a file named `filename`. Resolves to false when
 * cancelled.
 */
export const saveTextAs = async (filename: string, content: string) =>
  (await getBridge().shell.saveText(sanitizeFileName(filename), content)) !==
  null;
