import { Linking } from 'react-native';
import { render, screen, userEvent } from '@testing-library/react-native';
import * as Updates from 'expo-updates';
import DeviceInfo from 'constants/DeviceInfo';
import { t } from 'helpers/i18n';
import About from 'screens/About';
import packageJson from '../../../package.json';
import { buildScreenProps } from 'test-utils/screenProps';

it('shows the version with its build, and every dependency', async () => {
  await render(<About {...buildScreenProps()} />);
  expect(
    screen.getByText(`${packageJson.version} (${DeviceInfo.buildNo()})`),
  ).toBeTruthy();
  expect(screen.getByText(t('version'))).toBeTruthy();
  for (const name of Object.keys(packageJson.dependencies)) {
    expect(screen.getByText(name)).toBeTruthy();
  }
});

it('adds the over-the-air update it runs to the version', async () => {
  jest.replaceProperty(
    Updates,
    'updateId',
    '0f3c9a12-5b7e-4c1d-9e2f-1234567890ab',
  );
  jest.replaceProperty(Updates, 'isEmbeddedLaunch', false);
  await render(<About {...buildScreenProps()} />);
  expect(
    screen.getByText(
      `${packageJson.version} (${DeviceInfo.buildNo()}) · 0f3c9a12`,
    ),
  ).toBeTruthy();
});

it('opens the website, source, privacy policy, contributors, thanks and filing pages', async () => {
  const user = userEvent.setup();
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue();
  await render(<About {...buildScreenProps()} />);
  const links = {
    [t('website')]: 'https://tsinghua.app/learnX',
    [t('sourceCode')]: 'https://github.com/robertying/learnX',
    [t('privacyPolicy')]:
      'https://github.com/robertying/learnX/blob/main/docs/PRIVACY_POLICY_EN.md',
    'Rui Ying': 'https://github.com/robertying',
    'Junbo Niu': 'https://github.com/lyrenius',
    'Rui Zhou': 'https://github.com/iur33',
    'Harry Chen': 'https://github.com/Harry-Chen/thu-learn-lib',
    '浙ICP备20024838号-2A': 'https://beian.miit.gov.cn/',
  };
  for (const [title, url] of Object.entries(links)) {
    await user.press(screen.getByText(title));
    expect(openURL).toHaveBeenLastCalledWith(url);
  }
});
