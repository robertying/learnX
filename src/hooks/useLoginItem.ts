import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import DeviceInfo from 'constants/DeviceInfo';
import { MenuBar } from 'modules/menubar';
import { recordError } from 'services/crashReporting';

/** Start at login's state, and a way to change it. */
export interface LoginItem {
  enabled: boolean;
  set: (value: boolean) => Promise<void>;
}

/**
 * Open at Login on the Mac: whether macOS opens learnX (in the menu bar,
 * without a window) when the user logs in, and a way to change it. The
 * login item itself is the state, read again when learnX comes back to the
 * front, so a change made in System Settings shows here. Null on iPhone and
 * iPad. The Electron app has its own (useLoginItem.web.ts).
 */
const useLoginItem = (): LoginItem | null => {
  const offered = DeviceInfo.isMac() && MenuBar !== null;
  const [enabled, setEnabled] = useState<boolean | null>(null);
  // Counts the reads and changes started, so an answer that a later one
  // overtook is dropped.
  const latest = useRef(0);

  useEffect(() => {
    if (!offered) {
      return;
    }
    let current = true;
    const read = () => {
      const started = ++latest.current;
      MenuBar?.getOpenAtLogin().then(
        state => {
          if (current && started === latest.current) {
            setEnabled(state === 'on');
          }
        },
        () => {},
      );
    };
    read();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        read();
      }
    });
    return () => {
      current = false;
      subscription.remove();
    };
  }, [offered]);

  const set = async (value: boolean) => {
    if (enabled === null || value === enabled) {
      return;
    }
    latest.current += 1;
    setEnabled(value);
    // What macOS took: one turned off in System Settings stays off until the
    // user allows it there, which this opens.
    try {
      const state = await MenuBar!.setOpenAtLogin(value);
      setEnabled(state === 'on');
    } catch (error) {
      recordError(error, 'Changing Open at Login');
      setEnabled(!value);
    }
  };

  return enabled === null ? null : { enabled, set };
};

export default useLoginItem;
