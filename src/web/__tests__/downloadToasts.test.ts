import { toast } from 'components/Toast';
import { t } from 'helpers/i18n';
import { toastDownloads } from 'web/downloadToasts';
import {
  installBridge,
  uninstallBridge,
} from 'test-utils/mocks/electronBridge';

jest.mock('components/Toast', () => ({ toast: jest.fn() }));

afterEach(uninstallBridge);

it('says how a download ended, hearing the main process once', () => {
  const bridge = installBridge();
  toastDownloads();
  toastDownloads();
  expect(bridge.shell.onDownload).toHaveBeenCalledTimes(1);
  const [[ended]] = jest.mocked(bridge.shell.onDownload).mock.calls;

  ended('Lecture 1.pdf');
  expect(toast).toHaveBeenLastCalledWith(
    t('saveFileSucceeded', { name: 'Lecture 1.pdf' }),
    'success',
  );
  ended(null);
  expect(toast).toHaveBeenLastCalledWith(t('saveFileFailed'), 'error');
});

it('does nothing without the app around the page', () => {
  expect(() => toastDownloads()).not.toThrow();
});
