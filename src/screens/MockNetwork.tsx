import { useSyncExternalStore } from 'react';
import { login } from 'data/login';
import {
  getMockNetworkConfig,
  MockFailure,
  MockLatency,
  setMockNetworkConfig,
  subscribeMockNetworkConfig,
} from 'data/mockSource';
import {
  Form,
  FormButton,
  FormScreen,
  FormSection,
  FormToggle,
} from 'components/Form';
import { toast } from 'components/Toast';
import { t } from 'helpers/i18n';

// A dev-only tool for the mock account, so it is not translated.

const latencies: [MockLatency, string][] = [
  ['none', 'None'],
  ['normal', 'Normal (0.3–1.2 s)'],
  ['slow', 'Slow (3–6 s)'],
];

const failures: [MockFailure, string][] = [
  ['none', 'Succeed'],
  ['offline', 'Fail: Offline'],
  ['serverError', 'Fail: Server Error'],
  ['oneCourse', 'Fail: One Course'],
  ['untrustedDevice', 'Fail: Log In From Untrusted Device'],
  ['timeout', 'Fail: Time Out After 20 s'],
  ['quickTimeout', 'Fail: Time Out After 4 s, Retry Sooner'],
];

const MockNetwork: React.FC = () => {
  const config = useSyncExternalStore(
    subscribeMockNetworkConfig,
    getMockNetworkConfig,
  );

  const handleReLogin = () => {
    // What the app does when it comes back after 10 minutes.
    void login({});
    toast(t('loggingIn'), 'none', { duration: 1 * 1000 });
  };

  return (
    <FormScreen>
      <Form>
        <FormSection title="Latency">
          {latencies.map(([value, label]) => (
            <FormButton
              key={value}
              testID={`mock-network-latency-${value}`}
              title={label}
              selected={config.latency === value}
              onPress={() => setMockNetworkConfig({ latency: value })}
            />
          ))}
        </FormSection>
        <FormSection
          title="Requests"
          footer="Applies to every request, login and file downloads included. A file already downloaded opens without a request; refresh it to download it again. A refresh logs in first, so it takes about twice the latency."
        >
          {failures.map(([value, label]) => (
            <FormButton
              key={value}
              testID={`mock-network-failure-${value}`}
              title={label}
              selected={config.failure === value}
              onPress={() => setMockNetworkConfig({ failure: value })}
            />
          ))}
        </FormSection>
        <FormSection
          title="Login"
          footer="A failed login returns to the login screen, which links back here. Settings reset when the app reloads."
        >
          <FormToggle
            testID="mock-network-login-fails"
            icon="badCredential"
            title="Reject Login (Bad Credential)"
            value={!!config.loginFails}
            onValueChange={value => setMockNetworkConfig({ loginFails: value })}
          />
          <FormButton
            testID="mock-network-expire-session"
            icon="login"
            title="Expire Session Now"
            onPress={() => setMockNetworkConfig({ sessionExpired: true })}
          />
          <FormButton
            testID="mock-network-relogin"
            icon="login"
            title="Log In Again Now"
            onPress={handleReLogin}
          />
        </FormSection>
      </Form>
    </FormScreen>
  );
};

export default MockNetwork;
