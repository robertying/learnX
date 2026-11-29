import { useIsFocused, useNavigation } from '@react-navigation/native';
import useAppCommand from 'hooks/useAppCommand';
import { settingsTab } from 'navigation/layout';

/**
 * Search (⌘F) and Settings… (⌘,) from the menu bar on iPad and Mac, and
 * their shortcuts in the Electron app (Ctrl+F, Ctrl+,). Only
 * while the main UI is on top, so that a sheet such as a submission in
 * progress isn't closed for them.
 */
const useMainCommands = () => {
  const navigation = useNavigation();
  const isFocused = useIsFocused();

  useAppCommand(
    'search',
    () => navigation.navigate('SearchStack', { screen: 'Search' }),
    isFocused,
  );
  // Back to Settings when it's already in the stack (`pop`), with a page it
  // opened on top in a narrow window, rather than a second Settings.
  useAppCommand(
    'settings',
    () =>
      settingsTab
        ? navigation.navigate('MainTab', {
            screen: 'SettingStack',
            params: { screen: 'Settings', pop: true },
          })
        : navigation.navigate('MainTab', {
            screen: 'TodayStack',
            params: { screen: 'Settings', pop: true },
          }),
    isFocused,
  );
};

export default useMainCommands;
