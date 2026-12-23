import { Alert, AlertButton } from 'react-native';
import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { FailReason } from '@robertying/thu-learn-lib';
import { toast } from 'components/Toast';
import { t } from 'helpers/i18n';
import { initialAuth, useAuthStore } from 'data/auth';
import { Credentials, useCredentialsStore } from 'data/credentials';
import { login, loginWithOfflineMode } from 'data/login';
import { getSettings, resetSettings } from 'data/settings';
import { clearLoginCookies } from 'data/source';
import { MOCK_FINGER_PRINT } from 'helpers/mock';
import { onTabKey } from 'modules/menus';
import Login from 'screens/Login';
import { BrandLightTheme } from 'theme';
import env from 'test-utils/mocks/env';
import { buildScreenProps } from 'test-utils/screenProps';
import { Windows } from 'modules/windows';
import { setWindowLink } from 'services/windows';

jest.mock('components/Toast', () => ({ toast: jest.fn() }));
const mockLiveLogin = jest.fn<
  { username: string; fingerPrint: string } | undefined,
  []
>(() => undefined);
jest.mock('services/launchOptions', () => ({
  getLiveLogin: () => mockLiveLogin(),
}));
jest.mock('data/login', () => ({
  login: jest.fn(),
  loginWithOfflineMode: jest.fn(),
}));
jest.mock('data/deviceFingerprint', () => ({
  loadDeviceFingerprint: jest.fn(() => Promise.resolve('device-fp')),
}));
jest.mock('data/source', () => ({
  clearLoginCookies: jest.fn(() => Promise.resolve()),
}));

const saved: Credentials = {
  username: 'student',
  password: 'secret',
  fingerPrint: 'fp',
  fingerGenPrint: '',
  fingerGenPrint3: '',
};

const user = userEvent.setup();

const setup = async () => {
  const navigation = { navigate: jest.fn() };
  await render(
    <Login
      {...buildScreenProps({
        navigation,
        route: { key: 'Login', name: 'Log In' },
      })}
    />,
  );
  return { navigation };
};

const fill = async (username: string, password: string) => {
  await fireEvent.changeText(screen.getByTestId('login-username'), username);
  await fireEvent.changeText(screen.getByTestId('login-password'), password);
};

const pressLogin = () =>
  user.press(screen.getByRole('button', { name: 'Log In' }));

beforeEach(() => {
  mockLiveLogin.mockReturnValue(undefined);
  useAuthStore.setState(initialAuth);
  useCredentialsStore.setState({ credentials: null });
  resetSettings();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('Login', () => {
  it('leaves the window nothing to reopen', async () => {
    setWindowLink(undefined, 'learnx://assignment/a1');
    await setup();
    expect(Windows!.setWindowLink).toHaveBeenLastCalledWith('', null);
  });

  it('asks for a missing username, then a missing password', async () => {
    await setup();
    await pressLogin();
    expect(toast).toHaveBeenLastCalledWith(
      'Enter your username or student ID',
      'error',
    );

    await fireEvent.changeText(screen.getByTestId('login-username'), 'student');
    await pressLogin();
    expect(toast).toHaveBeenLastCalledWith('Enter your password', 'error');
    expect(login).not.toHaveBeenCalled();
  });

  it('moves to the password on Next and logs in on Done', async () => {
    await setup();
    const password = screen.getByTestId('login-password');
    await fireEvent(screen.getByTestId('login-username'), 'submitEditing');
    expect(password.props.focus).toHaveBeenCalledTimes(1);
    await fireEvent(password, 'submitEditing');
    expect(toast).toHaveBeenLastCalledWith(
      'Enter your username or student ID',
      'error',
    );
  });

  it('moves between the fields with Tab and Shift-Tab', async () => {
    await setup();
    const username = screen.getByTestId('login-username');
    const password = screen.getByTestId('login-password');
    await act(() => username.props.tabKey());
    expect(password.props.focus).toHaveBeenCalledTimes(1);
    await act(() => password.props.tabKey());
    expect(username.props.focus).toHaveBeenCalledTimes(1);
    expect(onTabKey).toHaveBeenLastCalledWith(expect.any(Function), {
      backward: true,
    });
  });

  it('names its fields for screen readers', async () => {
    await setup();
    expect(screen.getByLabelText('Username or Student ID')).toBe(
      screen.getByTestId('login-username'),
    );
    expect(screen.getByLabelText('Password')).toBe(
      screen.getByTestId('login-password'),
    );
  });

  it('confirms before handing a real account to the SSO page', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const { navigation } = await setup();
    await fill(' student ', 'secret ');
    await pressLogin();

    expect(alert).toHaveBeenCalledTimes(1);
    const buttons = alert.mock.calls[0][2] as AlertButton[];
    expect(buttons.map(b => b.text)).toEqual(['Cancel', 'Continue']);
    expect(navigation.navigate).not.toHaveBeenCalled();

    await act(async () => {
      await buttons[1].onPress!();
    });
    expect(useAuthStore.getState().ssoInProgress).toBe(true);
    expect(clearLoginCookies).toHaveBeenCalled();
    // Typed spaces are trimmed
    expect(navigation.navigate).toHaveBeenCalledWith('SSO', {
      username: 'student',
      password: 'secret',
      fingerPrint: 'device-fp',
    });
  });

  it('opens the SSO page even when the cookies could not be cleared', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.mocked(clearLoginCookies).mockRejectedValueOnce(new Error('store'));
    const { navigation } = await setup();
    await fill('student', 'secret');
    await pressLogin();

    const buttons = alert.mock.calls[0][2] as AlertButton[];
    await act(async () => {
      await buttons[1].onPress!();
    });
    expect(navigation.navigate).toHaveBeenCalledWith('SSO', {
      username: 'student',
      password: 'secret',
      fingerPrint: 'device-fp',
    });
  });

  it('logs the mock account in through the emulated server', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    await setup();
    await fill(env.DUMMY_USERNAME, env.DUMMY_PASSWORD);
    await pressLogin();

    expect(login).toHaveBeenCalledWith({
      username: env.DUMMY_USERNAME,
      password: env.DUMMY_PASSWORD,
      fingerPrint: MOCK_FINGER_PRINT,
    });
    expect(alert).not.toHaveBeenCalled();
  });

  it('logs the live test account in with its launch fingerprint', async () => {
    mockLiveLogin.mockReturnValue({ username: 'live', fingerPrint: 'fp' });
    const alert = jest.spyOn(Alert, 'alert');
    const { navigation } = await setup();
    await fill('live', 'secret');
    await pressLogin();

    expect(login).toHaveBeenCalledWith({
      username: 'live',
      password: 'secret',
      fingerPrint: 'fp',
    });
    expect(alert).not.toHaveBeenCalled();
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('sends another account to SSO in a live run', async () => {
    mockLiveLogin.mockReturnValue({ username: 'live', fingerPrint: 'fp' });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await setup();
    await fill('student', 'secret');
    await pressLogin();

    expect(login).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it('turns the graduate setting on and off', async () => {
    await setup();
    const toggle = screen.getByRole('switch', { name: t('graduate') });
    expect(toggle).not.toBeChecked();
    await fireEvent(toggle, 'valueChange', true);
    expect(getSettings().graduate).toBe(true);
    expect(toggle).toBeChecked();
  });

  it('locks the page and says it is logging in while logging in', async () => {
    useCredentialsStore.setState({ credentials: saved });
    useAuthStore.setState({ loggingIn: true });
    await setup();
    expect(screen.queryByRole('button', { name: 'Log In' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Logging in…' })).toBeDisabled();
    expect(screen.getByTestId('progress')).toBeTruthy();
    expect(screen.getByTestId('login-username').props.editable).toBe(false);
    expect(screen.getByTestId('login-password').props.editable).toBe(false);
    expect(screen.getByRole('switch', { name: t('graduate') })).toBeDisabled();
    expect(screen.getByText(t('graduate'))).toHaveStyle({
      color: BrandLightTheme.colors.onSurfaceDisabled,
    });
    expect(
      screen.getByRole('button', { name: 'Log In with Saved Account' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Continue Offline' }),
    ).toBeDisabled();

    await act(() => useAuthStore.setState({ loggingIn: false }));
    expect(screen.getByRole('button', { name: 'Log In' })).toBeEnabled();
    expect(screen.queryByTestId('progress')).toBeNull();
    expect(screen.getByTestId('login-username').props.editable).toBe(true);
    expect(screen.getByText(t('graduate'))).not.toHaveStyle({
      color: BrandLightTheme.colors.onSurfaceDisabled,
    });
  });

  describe('with a saved login', () => {
    beforeEach(() => {
      useCredentialsStore.setState({ credentials: saved });
    });

    it('fills in the saved account', async () => {
      await setup();
      expect(screen.getByTestId('login-username').props.value).toBe('student');
      expect(screen.getByTestId('login-password').props.value).toBe('secret');
    });

    it('retries the saved login or goes offline', async () => {
      await setup();
      await user.press(screen.getByText('Log In with Saved Account'));
      expect(login).toHaveBeenCalledWith({});
      await user.press(screen.getByText('Continue Offline'));
      expect(loginWithOfflineMode).toHaveBeenCalledTimes(1);
    });

    it.each(['badCredential', 'untrustedDevice'] as const)(
      'offers only to go offline after a %s login, which retrying would repeat',
      async failure => {
        useAuthStore.setState({ failure });
        await setup();
        expect(screen.queryByText('Log In with Saved Account')).toBeNull();
        expect(screen.getByText('Continue Offline')).toBeTruthy();
      },
    );

    it('leaves out a saved password the server turned down', async () => {
      useAuthStore.setState({ failure: 'badCredential' });
      await setup();
      expect(screen.getByTestId('login-username').props.value).toBe('student');
      expect(screen.getByTestId('login-password').props.value).toBe('');
    });

    it('offers network emulation only to a mock account', async () => {
      await setup();
      expect(screen.queryByTestId('login-mock-network')).toBeNull();
    });
  });

  it('offers network emulation to a saved mock account', async () => {
    useCredentialsStore.setState({
      credentials: {
        ...saved,
        username: env.DUMMY_USERNAME,
        fingerPrint: MOCK_FINGER_PRINT,
      },
    });
    const { navigation } = await setup();
    await user.press(screen.getByTestId('login-mock-network'));
    expect(navigation.navigate).toHaveBeenCalledWith('MockNetwork');
  });

  it('has no retry or offline buttons without a saved login', async () => {
    await setup();
    expect(screen.queryByText('Log In with Saved Account')).toBeNull();
    expect(screen.queryByText('Continue Offline')).toBeNull();
  });

  it('says a login from here failed, once per attempt', async () => {
    await setup();
    await act(() => useAuthStore.setState({ loggingIn: true }));
    await act(() =>
      useAuthStore.setState({
        loggingIn: false,
        error: FailReason.BAD_CREDENTIAL,
        failure: 'badCredential',
      }),
    );
    // Debug builds (tests run as one) start with the reason and the server's
    // answer.
    expect(toast).toHaveBeenLastCalledWith(
      `${FailReason.BAD_CREDENTIAL}\n${t('loginFailedBadCredential')}`,
      'error',
      { duration: 8000 },
    );

    await act(() => useAuthStore.setState({ loggingIn: true, error: null }));
    await act(() =>
      useAuthStore.setState({
        loggingIn: false,
        error: FailReason.ERROR_FETCH_FROM_ID,
        errorDetail: 'Maintenance page',
        failure: 'serverError',
      }),
    );
    expect(toast).toHaveBeenLastCalledWith(
      `${FailReason.ERROR_FETCH_FROM_ID}: Maintenance page\n${t('loginFailedServerError')}`,
      'error',
      { duration: 8000 },
    );
    expect(toast).toHaveBeenCalledTimes(2);

    // A state change that isn't the end of a login says nothing.
    await act(() => useAuthStore.setState({ ssoInProgress: true }));
    expect(toast).toHaveBeenCalledTimes(2);
  });

  it('gives the reason only in debug and E2E builds', async () => {
    const dev = __DEV__;
    (globalThis as unknown as { __DEV__: boolean }).__DEV__ = false;
    try {
      await setup();
      const fail = async () => {
        await act(() => useAuthStore.setState({ loggingIn: true }));
        await act(() =>
          useAuthStore.setState({
            loggingIn: false,
            error: FailReason.BAD_CREDENTIAL,
            failure: 'badCredential',
          }),
        );
      };
      await fail();
      expect(toast).toHaveBeenLastCalledWith(
        t('loginFailedBadCredential'),
        'error',
        { duration: 8000 },
      );

      // The login check flow (.maestro/01-login-check.yaml) reads it.
      (env as { TEST_LOGIN?: boolean }).TEST_LOGIN = true;
      await fail();
      expect(toast).toHaveBeenLastCalledWith(
        `${FailReason.BAD_CREDENTIAL}\n${t('loginFailedBadCredential')}`,
        'error',
        { duration: 8000 },
      );
    } finally {
      (globalThis as unknown as { __DEV__: boolean }).__DEV__ = dev;
      delete (env as { TEST_LOGIN?: boolean }).TEST_LOGIN;
    }
  });

  it('says nothing when a login from here succeeds', async () => {
    await setup();
    await act(() => useAuthStore.setState({ loggingIn: true }));
    await act(() =>
      useAuthStore.setState({ loggingIn: false, loggedIn: true }),
    );
    expect(toast).not.toHaveBeenCalled();
  });
});
