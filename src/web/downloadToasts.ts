import { t } from 'helpers/i18n';
import type { Bridge } from 'web/bridge';

/** The bridges whose downloads are already heard. */
const heard = new WeakSet<Bridge>();

/**
 * Says how a download a web view started ended (a file linked from courseX,
 * or the PDF viewer's download button): the main process saves it where the
 * user picks (electron/fileShell.ts) and nothing on the page shows it
 * happening. Listens once per bridge; tests of the page without the app have
 * none.
 */
export const toastDownloads = () => {
  const found = (globalThis as { learnx?: Bridge }).learnx;
  if (!found || heard.has(found)) {
    return;
  }
  heard.add(found);
  found.shell.onDownload(name => {
    const { toast } =
      require('components/Toast') as typeof import('components/Toast');
    if (name === null) {
      toast(t('saveFileFailed'), 'error');
    } else {
      toast(t('saveFileSucceeded', { name }), 'success');
    }
  });
};
