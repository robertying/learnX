import {
  ApiError,
  FailReason,
  isRefusedLogin,
  Learn2018Helper,
  type Credential,
} from '@robertying/thu-learn-lib';
import { AppState } from 'react-native';
import mime from 'mime';
import CookieManager from '@preeternal/react-native-cookie-manager';
import { noteRequestError, noteSession } from 'data/auth';
import {
  getCredentials,
  loadCredentials,
  type LoginRefusal,
  noteSavedLoginAccepted,
  noteSavedLoginRefused,
  noteSavedLoginUnrecognized,
  isRefusedLoginRetryDue,
  getSavedLoginRefusal,
  isUnrecognizedLoginRetryDue,
} from 'data/credentials';
import { mockSource, getMockTimeScale } from 'data/mockSource';
import { noteLoginFailure, REMEMBERED } from 'data/loginFailures';
import { fetchMeasured } from 'data/responseSize';
import Urls from 'constants/Urls';
import { getLoginFailure } from 'helpers/errors';
import { isLearnUrl } from 'helpers/learnUrl';
import { isMockUser } from 'helpers/mock';
import {
  assertServerWritesAllowed,
  getServerWritesAllowed,
} from 'helpers/serverWrites';
import { isAndroid, isApple, isElectron } from 'helpers/platform';

/** The part of thu-learn-lib the app calls. */
export type DataSource = Pick<
  Learn2018Helper,
  | 'login'
  | 'ensureSession'
  | 'logout'
  | 'getCSRFToken'
  | 'setLanguage'
  | 'getUserInfo'
  | 'getSemesterIdList'
  | 'getCurrentSemester'
  | 'getCourseList'
  | 'getNotificationList'
  | 'getHomeworkList'
  | 'getHomeworkDetail'
  | 'getExcellentHomeworkDetail'
  | 'getFileList'
  | 'getFavorites'
  | 'getCalendar'
  | 'addToFavorites'
  | 'removeFromFavorites'
  | 'download'
>;

/** What an assignment submission sends. */
export interface Submission {
  /** The whole answer as HTML, which replaces the submitted one. */
  content?: string;
  attachment?: { uri: string; name: string };
  /** Deletes the submitted attachment. */
  remove?: boolean;
  onProgress?: (progress: number) => void;
}

/**
 * Everything the app asks of the school's server: thu-learn-lib's calls, and
 * the few requests the app wraps. Every request to Web Learning goes through
 * thu-learn-lib, file downloads included (`download`, which a download client
 * only sends), so the session, the CSRF token and errors are handled in one
 * place.
 */
export interface AppSource extends DataSource {
  /**
   * Loads a notice's page, which marks the notice read on the server, as the
   * website does when it's opened.
   */
  markNoticeRead: (url: string) => Promise<void>;
  /**
   * Submits an assignment: `content` is the whole answer as HTML, which
   * replaces the submitted one; `remove` deletes the attachment.
   */
  submitAssignment: (
    studentHomeworkId: string,
    submission: Submission,
  ) => Promise<void>;
}

/**
 * Which server the session talks to, set when a login starts (a login may
 * name another account than the saved one) and forgotten on logout. Before
 * the first login in this JS runtime (a background launch), it's the saved
 * login's.
 */
let sessionServer: 'mock' | 'real' | null = null;

const isMockSession = () =>
  sessionServer
    ? sessionServer === 'mock'
    : isMockUser(getCredentials()?.username);

/**
 * What the app's quiet login retries are scaled by: the mock server's
 * `getMockTimeScale` in a mock session, else 1.
 */
export const getRetryDelayScale = () =>
  isMockSession() ? getMockTimeScale() : 1;

/** Forgets which server the session used, e.g. on logout. */
export const endSession = () => {
  sessionServer = null;
};

/** A file's bytes, for an upload in the Electron app. */
const readFileBlob = async (uri: string, type: string) => {
  const { File } =
    require('expo-file-system') as typeof import('expo-file-system');
  const bytes = await new File(uri).bytes();
  return new Blob([bytes as BlobPart], { type });
};

/** The requests the app wraps: thu-learn-lib's calls, with what the app adds. */
const realRequests: Omit<AppSource, keyof DataSource> = {
  markNoticeRead: async url => {
    // Only Web Learning's own pages: the session cookies go with the request.
    if (isLearnUrl(url)) {
      // thu-learn-lib logs in again and loads it once more when the session
      // has expired.
      await helper.markNotificationRead({ url });
    }
  },
  submitAssignment: async (
    studentHomeworkId,
    { content, attachment, onProgress, remove = false },
  ) => {
    assertServerWritesAllowed('Assignment submission');

    const type = attachment
      ? mime.getType(attachment.uri) || 'application/octet-stream'
      : '';
    // The Electron app's requests go through the main process (web/fetch),
    // which takes the file's bytes, not a URI, and reports no upload
    // progress: XMLHttpRequest would go from the page, where Tsinghua's
    // cookies and cross-origin rules don't allow it.
    const electron = isElectron();
    // thu-learn-lib sends it as every request (an expired session logs in
    // again and it goes once more), with XMLHttpRequest for the progress.
    await helper.submitHomework(studentHomeworkId, {
      content,
      attachment: attachment && {
        filename: attachment.name,
        content: electron
          ? await readFileBlob(attachment.uri, type)
          : { uri: attachment.uri, type },
      },
      removeAttachment: remove,
      // Two decimals are plenty for a progress bar.
      onProgress:
        onProgress && !electron
          ? p => onProgress(Math.round(p * 100) / 100)
          : undefined,
    });
  },
};

const refusalReasons: Record<LoginRefusal['failure'], FailReason> = {
  badCredential: FailReason.BAD_CREDENTIAL,
  untrustedDevice: FailReason.DEVICE_NOT_TRUSTED,
};

/**
 * The saved login's refusal, which every login with it rejects with instead
 * of asking the server again: a wrong password tried again by itself may lock
 * the account, and an untrusted device stays untrusted. A day later, the app
 * in the foreground may try it once more, in case the refusal was a passing
 * answer; never a background task.
 */
const getRememberedRefusal = (): ApiError | undefined => {
  const refused = getSavedLoginRefusal();
  if (
    !refused ||
    (AppState.currentState === 'active' && isRefusedLoginRetryDue())
  ) {
    return undefined;
  }
  return { reason: refusalReasons[refused.failure], extra: REMEMBERED };
};

/**
 * Whether the app asked for the login under way (`loginWithFingerPrint`), as
 * opposed to one thu-learn-lib starts by itself for a request.
 */
let loginAskedFor = false;

/**
 * The unrecognized answer the saved login last got, which a login nobody
 * asked for rejects with until its wait is over, instead of sending the
 * password again: a background sync runs every 15 minutes, and the answer may
 * be the server turning the login down in a way the app can't read.
 */
const getRememberedUnrecognized = (): ApiError | undefined =>
  loginAskedFor || isUnrecognizedLoginRetryDue()
    ? undefined
    : { reason: FailReason.UNEXPECTED_ID_RESPONSE, extra: REMEMBERED };

/**
 * The server's refusals already remembered. thu-learn-lib keeps the last one
 * too, and rejects every login it would start by itself with that same error
 * until the next login the app asks for: remembering it again each time would
 * start the day's wait over with every background sync.
 */
const notedRefusals = new WeakSet<ApiError>();

/**
 * After a call that may have logged in with the saved login on the real
 * server: forgets its refusal when a login went through (the session's token
 * changed), or remembers a refusal or an unrecognized answer the server just
 * gave. Mock sessions emulate failures per launch, so they remember nothing.
 */
const noteSavedLogin = (tokenBefore: string, error?: unknown) => {
  const token = helper.getCSRFToken();
  if (token && token !== tokenBefore) {
    void noteSavedLoginAccepted().catch(() => {});
  } else if ((error as ApiError | undefined)?.extra === REMEMBERED) {
    // Nothing the server said just now.
  } else if (getLoginFailure(error) === 'unrecognized') {
    void noteSavedLoginUnrecognized().catch(() => {});
  } else if (isRefusedLogin(error) && !notedRefusals.has(error as ApiError)) {
    notedRefusals.add(error as ApiError);
    void noteSavedLoginRefused(
      getLoginFailure(error) as LoginRefusal['failure'],
    ).catch(() => {});
  }
};

/** learn.tsinghua.edu.cn, through thu-learn-lib and the requests above. */
const realSource = new Proxy({} as AppSource, {
  get: (_, key: keyof AppSource) => {
    if (key in realRequests) {
      return realRequests[key as keyof typeof realRequests];
    }
    const value = helper[key as keyof DataSource];
    return typeof value === 'function' ? value.bind(helper) : value;
  },
});

/**
 * Talks to learn.tsinghua.edu.cn, or to the emulated server in
 * `data/mockSource` while the session is the mock account's. Picked per call,
 * so logging in or out switches it; nothing else in the app checks for the
 * mock account to pick a server. Every failed call is noted (`noteRequestError`
 * in `data/auth`), so a login refused in thu-learn-lib's own re-login ends the
 * session wherever the request came from: a list, a server action, a download
 * or a submission. After every call, the session's token is noted too
 * (`noteSession`), so a login thu-learn-lib ran by itself reloads the web
 * content that needs the session.
 */
export const dataSource = new Proxy({} as AppSource, {
  get: (_, key: keyof AppSource) => {
    const source: AppSource = isMockSession() ? mockSource : realSource;
    const value = source[key];
    if (typeof value !== 'function') {
      return value;
    }
    const real = source === realSource;
    return (...args: unknown[]) => {
      const tokenBefore = source.getCSRFToken();
      const result: unknown = (value as (...a: unknown[]) => unknown).apply(
        source,
        args,
      );
      return result instanceof Promise
        ? result.then(
            (resolved: unknown) => {
              noteSession(source.getCSRFToken());
              if (real) {
                noteSavedLogin(tokenBefore);
              }
              return resolved;
            },
            (error: unknown) => {
              noteSession(source.getCSRFToken());
              if (real) {
                noteSavedLogin(tokenBefore, error);
              }
              noteRequestError(error);
              throw error;
            },
          )
        : result;
    };
  },
});

/**
 * Whether changes to the account stay on the phone for now: a debug build
 * with a real account, until the Debug page's "Allow Server Writes" is on.
 */
export const areServerWritesBlocked = () =>
  !isMockSession() && !getServerWritesAllowed();

/**
 * Forgets the id.tsinghua.edu.cn cookies, so a login starts from the login
 * form without an SSO session: the SSO page has just signed in there, and a
 * login sent with that session isn't answered with a ticket. On iOS the web
 * views keep their cookies in WebKit's store and fetch in Foundation's, so
 * both are cleared. A login fetches with Foundation's, so it goes on when
 * WebKit doesn't answer, as may happen in the background. Android has one
 * store, where each cookie is emptied, and the Electron app one session,
 * where each is removed.
 */
export const clearLoginCookies = async () => {
  if (isApple()) {
    const clearStore = async (iosCookieStore: 'foundation' | 'webKit') => {
      const cookies = await CookieManager.get(Urls.id, { iosCookieStore });
      await Promise.all(
        Object.keys(cookies).map(name =>
          CookieManager.clearByName(Urls.id, name, { iosCookieStore }),
        ),
      );
    };
    await Promise.all([
      clearStore('foundation'),
      clearStore('webKit').catch(() => {}),
    ]);
  } else if (isElectron()) {
    const cookies = await CookieManager.get(Urls.id);
    await Promise.all(
      Object.keys(cookies).map(name =>
        CookieManager.clearByName(Urls.id, name),
      ),
    );
  } else {
    const cookies = await CookieManager.get(Urls.id);
    const names = new Set(['JSESSIONID', ...Object.keys(cookies)]);
    for (const name of names) {
      await CookieManager.setFromResponse(
        Urls.id,
        `${name}=; path=/; HttpOnly`,
      );
    }
    await CookieManager.flush();
  }
};

/**
 * Forgets every cookie the app holds, in Foundation's and WebKit's stores on
 * iOS and the shared store on Android: the Web Learning, registrar and SSO
 * sessions included, so nobody who uses the phone after a logout is still
 * signed in, whether or not the server heard the logout.
 */
export const clearSessionCookies = async () => {
  await CookieManager.clearAllStores();
};

/**
 * Signs in with `credential`, or with the saved login (through the helper's
 * provider) when there is none.
 */
export const loginWithFingerPrint = async (credential?: Credential) => {
  // A new login names its account; it may differ from the stored one.
  const isMock = isMockUser(credential?.username ?? getCredentials()?.username);
  sessionServer = isMock ? 'mock' : 'real';
  const source = isMock ? mockSource : helper;
  const tokenBefore = source.getCSRFToken();
  loginAskedFor = true;
  try {
    // thu-learn-lib clears the SSO cookies first (clearLoginCookies).
    await source.login(credential);
  } catch (error) {
    // Only the saved login's refusal is remembered, not a typed one's.
    if (!isMock && !credential) {
      noteSavedLogin(tokenBefore, error);
    }
    throw error;
  } finally {
    loginAskedFor = false;
    noteSession(source.getCSRFToken());
  }
  // A typed login says nothing about the saved one, which the caller saves it
  // over, refusal included: writing the saved one again here could reach the
  // keychain after that save and bring the refused password back.
  if (!isMock && !credential) {
    noteSavedLogin(tokenBefore);
  }
};

/**
 * Makes sure there's a session, with one request when the current one is
 * still good and a login with the saved credentials only when it has expired
 * (or none was opened in this JS runtime yet). Use it before work that isn't
 * a login, such as the background sync, a calendar sync or a download:
 * thu-learn-lib also logs in again by itself when a request finds the session
 * expired, so a full login there only costs another SSO round trip.
 */
export const ensureSession = async () => {
  const credentials = await loadCredentials();
  try {
    await dataSource.ensureSession();
  } catch (error) {
    noteLoginFailure(error, credentials?.username, 'saved');
    throw error;
  }
};

/**
 * The one thu-learn-lib helper in this JS runtime, so its logins never overlap
 * (it runs one at a time, and requests that find the session expired wait for
 * it) and it remembers a login the server refused. It sends requests with
 * React Native's fetch, whose cookies live in the system's store, which the
 * web views, file downloads and the submission upload use too, and clears the
 * SSO cookies there before every login, the ones it starts by itself for an
 * expired session included.
 */
const helper = new Learn2018Helper({
  // Android holds a whole response in its limited Java heap, more than once
  // while reading it, so crash reports there say how large they get.
  fetch: isAndroid() ? fetchMeasured : undefined,
  clearLoginCookies: () => clearLoginCookies(),
  // Android's download client has no cookie jar, so downloads carry the
  // Web Learning cookies in a header; iOS sends them from the shared store.
  cookieHeader: () => (isAndroid() ? getLearnCookieHeader() : undefined),
  provider: () => {
    const remembered = getRememberedRefusal() ?? getRememberedUnrecognized();
    if (remembered) {
      throw remembered;
    }
    const credentials = getCredentials();
    return {
      username: credentials?.username || undefined,
      password: credentials?.password || undefined,
      fingerPrint: credentials?.fingerPrint ?? '',
      fingerGenPrint: credentials?.fingerGenPrint ?? '',
      fingerGenPrint3: credentials?.fingerGenPrint3 ?? '',
    };
  },
});

/** The Web Learning cookies as a `Cookie` header. */
const getLearnCookieHeader = async () => {
  const cookies = await CookieManager.get(Urls.learn);
  return Object.values(cookies)
    .map(({ name, value }) => `${name}=${value}`)
    .join('; ');
};
