import { useEffect } from 'react';
import ScreenWebView from 'components/ScreenWebView';
import DeviceInfo from 'constants/DeviceInfo';
import Urls from 'constants/Urls';
import { setChangelogSeen } from 'data/appState';

// In Settings and in the What's New sheet, so it takes no navigation props.
const Changelog: React.FC = () => {
  useEffect(() => {
    setChangelogSeen(DeviceInfo.appVersion());
  }, []);
  return (
    <ScreenWebView
      testID="changelog"
      source={{ uri: `${Urls.repo}/releases` }}
    />
  );
};

export default Changelog;
