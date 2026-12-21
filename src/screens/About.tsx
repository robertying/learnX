import { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Updates from 'expo-updates';
import DeviceInfo from 'constants/DeviceInfo';
import {
  Form,
  FormButton,
  FormScreen,
  FormSection,
  FormText,
} from 'components/Form';
import { t } from 'helpers/i18n';
import Urls, { getPrivacyPolicyUrl } from 'constants/Urls';
import { openLink } from 'helpers/openLink';
import { SettingsStackParams } from 'navigation/types';
import packageJson from '../../package.json';

type Props = NativeStackScreenProps<SettingsStackParams, 'About'>;

const contributors = [
  { name: 'Rui Ying', github: 'robertying' },
  { name: 'HeziCyan', github: 'hezicyan' },
  { name: 'Yinuo Chen', github: 'Brunch-Life' },
  { name: 'Junbo Niu', github: 'lyrenius' },
  { name: 'Rui Zhou', github: 'iur33' },
];

// This year's, so it never goes stale.
const copyright = `© ${new Date().getFullYear()} Rui Ying`;

// The build, then the over-the-air update running, if any (the start of its
// id, which the update's server and crash reports name it by).
const formatVersion = () => {
  const build = `${packageJson.version} (${DeviceInfo.buildNo()})`;
  return Updates.updateId && !Updates.isEmbeddedLaunch
    ? `${build} · ${Updates.updateId.slice(0, 8)}`
    : build;
};

const openGitHub = (path: string) => openLink(`https://github.com/${path}`);

const About: React.FC<Props> = () => (
  <FormScreen>
    <Form testID="about">
      <FormSection footer={copyright}>
        <FormText icon="info" title={t('version')} detail={formatVersion()} />
        <FormButton
          icon="website"
          title={t('website')}
          detail="tsinghua.app/learnX"
          onPress={() => openLink(Urls.website)}
        />
        <FormButton
          icon="code"
          title={t('sourceCode')}
          detail="robertying/learnX"
          onPress={() => openGitHub('robertying/learnX')}
        />
        <FormButton
          icon="privacyPolicy"
          title={t('privacyPolicy')}
          onPress={() => openLink(getPrivacyPolicyUrl())}
        />
        <FormButton
          icon="license"
          // oxlint-disable-next-line learnx/no-han-outside-translations -- ICP filing number, shown as filed
          title="浙ICP备20024838号-2A"
          onPress={() => openLink('https://beian.miit.gov.cn/')}
        />
      </FormSection>
      <FormSection title={t('contributors')}>
        {contributors.map(({ name, github }) => (
          <FormButton
            key={github}
            icon="person"
            title={name}
            detail={github}
            onPress={() => openGitHub(github)}
          />
        ))}
      </FormSection>
      <FormSection title={t('specialThanks')}>
        <FormButton
          icon="library"
          title="Harry Chen"
          detail="thu-learn-lib"
          onPress={() => openGitHub('Harry-Chen/thu-learn-lib')}
        />
        <FormText icon="design" title="Yayu Xiao" detail={t('appIcon')} />
      </FormSection>
      <FormSection title={t('openSourceLibraries')}>
        {Object.keys(packageJson.dependencies).map(name => (
          <FormText key={name} title={name} />
        ))}
      </FormSection>
    </Form>
  </FormScreen>
);

export default About;
