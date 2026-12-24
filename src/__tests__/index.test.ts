import { type ComponentType, createElement } from 'react';
import { AppRegistry, Platform } from 'react-native';
import { render } from '@testing-library/react-native';
import {
  defaultMockNetworkConfig,
  getMockNetworkConfig,
  setMockNetworkConfig,
} from 'data/mockSource';

// What else the entry file sets up, which has tests of its own.
jest.mock('../polyfills', () => ({}));
jest.mock('../App', () => ({ __esModule: true, default: () => null }));
jest.mock('services/background', () => ({
  runInMenuBar: jest.fn(),
  watchAssignmentChanges: jest.fn(),
}));
jest.mock('services/crashReporting', () => ({
  countLoginFailures: jest.fn(),
  installGlobalErrorHandler: jest.fn(),
  installRejectionTracker: jest.fn(),
  logJsBundle: jest.fn(),
  reportLargestResponse: jest.fn(),
}));
jest.mock('services/notificationActions', () => ({
  setUpNotificationActions: jest.fn(),
}));
jest.mock('services/surfaces', () => ({ watchSurfaces: jest.fn() }));
jest.mock('services/updateNotifications', () => ({ watchUpdates: jest.fn() }));
jest.mock('services/windows', () => ({ followMacActivation: jest.fn() }));

afterEach(() => {
  setMockNetworkConfig(defaultMockNetworkConfig);
});

it('applies the launch arguments once, however many windows open', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  const register = jest.spyOn(AppRegistry, 'registerComponent');
  require('../../index');
  const getRoot = register.mock.calls[0][1] as () => ComponentType<{
    mockLoginFails: string;
  }>;
  const openWindow = () =>
    render(createElement(getRoot(), { mockLoginFails: '2' }));

  await openWindow();
  expect(getMockNetworkConfig().loginFails).toBe(2);
  setMockNetworkConfig({ loginFails: 1 });
  await openWindow();

  expect(getMockNetworkConfig().loginFails).toBe(1);
});
