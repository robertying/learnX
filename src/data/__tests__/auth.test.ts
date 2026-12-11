import { FailReason } from '@robertying/thu-learn-lib';
import {
  getAuth,
  initialAuth,
  noteRequestError,
  noteSession,
  useAuthStore,
} from 'data/auth';

beforeEach(() => {
  useAuthStore.setState({ ...initialAuth, loggedIn: true });
});

describe('noteRequestError', () => {
  it('ends the session when a login inside a request is turned down', () => {
    noteRequestError({ reason: FailReason.BAD_CREDENTIAL });
    expect(getAuth()).toMatchObject({
      loggedIn: false,
      error: FailReason.BAD_CREDENTIAL,
      failure: 'badCredential',
    });
  });

  it('ends the session when the SSO server no longer trusts the device', () => {
    noteRequestError({ reason: FailReason.DEVICE_NOT_TRUSTED });
    expect(getAuth()).toMatchObject({
      loggedIn: false,
      error: FailReason.DEVICE_NOT_TRUSTED,
      failure: 'untrustedDevice',
    });
  });

  it('ends the session when the SSO server answers with a page nobody knows', () => {
    noteRequestError({ reason: FailReason.UNEXPECTED_ID_RESPONSE });
    expect(getAuth()).toMatchObject({
      loggedIn: false,
      error: FailReason.UNEXPECTED_ID_RESPONSE,
      failure: 'unrecognized',
    });
  });

  it('leaves the session alone for other errors', () => {
    noteRequestError({ reason: FailReason.UNEXPECTED_STATUS });
    noteRequestError(new TypeError('Network request failed'));
    expect(getAuth()).toMatchObject({ loggedIn: true, failure: null });
  });

  it('does nothing without a session', () => {
    useAuthStore.setState(initialAuth);
    noteRequestError({ reason: FailReason.BAD_CREDENTIAL });
    expect(getAuth()).toEqual(initialAuth);
  });
});

describe('noteSession', () => {
  it('keeps the latest token, without an update when it is the same', () => {
    const listener = jest.fn();
    const unsubscribe = useAuthStore.subscribe(listener);
    noteSession('a');
    noteSession('a');
    expect(getAuth().sessionToken).toBe('a');
    expect(listener).toHaveBeenCalledTimes(1);
    noteSession('b');
    expect(getAuth().sessionToken).toBe('b');
    unsubscribe();
  });
});
