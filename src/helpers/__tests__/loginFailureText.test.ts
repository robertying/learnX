import {
  getLoginFailedMessage,
  getLoginFailedStatus,
} from 'helpers/loginFailureText';
import { t } from 'helpers/i18n';

it.each([
  ['offline', 'loginFailedOffline', 'syncStatusOffline'],
  ['serverError', 'loginFailedServerError', 'syncStatusServerError'],
  ['unrecognized', 'loginFailedServerError', 'syncStatusServerError'],
  ['badCredential', 'loginFailedBadCredential', 'syncStatusBadCredential'],
  [
    'untrustedDevice',
    'loginFailedUntrustedDevice',
    'syncStatusUntrustedDevice',
  ],
  ['failed', 'loginFailed', 'syncStatusLoginFailed'],
] as const)('says why a %s login failed', (failure, message, status) => {
  expect(getLoginFailedMessage(failure)).toBe(t(message));
  expect(getLoginFailedStatus(failure)).toBe(t(status));
});

it('gives the general message without a failure', () => {
  expect(getLoginFailedMessage(null)).toBe(t('loginFailed'));
});

it('no longer blames the network for a refused login', () => {
  expect(getLoginFailedMessage('badCredential')).not.toMatch(/connection/i);
  expect(getLoginFailedMessage('untrustedDevice')).not.toMatch(/connection/i);
  expect(getLoginFailedMessage('failed')).not.toMatch(/connection/i);
});
