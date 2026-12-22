import { Platform } from 'react-native';
import { nativeBuildVersion } from 'expo-application';
import {
  DeviceType,
  deviceType,
  modelName,
  osName,
  osVersion,
  supportedCpuArchitectures,
} from 'expo-device';
import packageJson from '../../package.json';
import { isApple } from 'helpers/platform';

// iOS 26 and later: Liquid Glass, native header subtitles
const ios26 = isApple() && parseInt(String(Platform.Version), 10) >= 26;

// Mac Catalyst, and the iPad app on Apple silicon Macs
const isMac = isApple() && deviceType === DeviceType.DESKTOP;

export default {
  /**
   * The running JS version (`package.json`'s), which an over-the-air update
   * changes; the store version can be older.
   */
  appVersion: () => packageJson.version,
  buildNo: () => nativeBuildVersion ?? '',
  isTablet: () => deviceType === DeviceType.TABLET,
  isIPad: () => osName === 'iPadOS',
  isMac: () => isMac,
  /** The APK flavor to download on Android. */
  abi: () => supportedCpuArchitectures?.[0] || 'universal',
  systemVersion: () => osVersion ?? '',
  /**
   * iOS 26 and later, which draw controls in Liquid Glass and have native
   * header subtitles.
   */
  hasLiquidGlass: () => ios26,
  /** Where iOS starts a scheduled Live Activity by itself. */
  hasScheduledLiveActivities: () => ios26 && !isMac,
  // On a Mac, expo-device names the CPU ("arm64" reads as "Simulator iOS").
  model: () => (isMac ? 'Mac' : modelName || osName || Platform.OS),
};
