import { useState } from 'react';

/**
 * Brings a web view back after the system ends the process that draws its
 * page, which iOS does to free memory while the app is in the background and
 * Android does when the renderer crashes or is killed. The web view would
 * otherwise stay on screen with nothing in it (iOS) or stop working
 * (Android). Give the web view `key` and spread `handlers` onto it: the key
 * changes, so a new web view loads the source again, as when the screen
 * opens.
 */
const useWebViewRecovery = () => {
  const [generation, setGeneration] = useState(0);
  const remount = () => setGeneration(count => count + 1);
  return {
    key: generation,
    handlers: {
      onContentProcessDidTerminate: remount,
      onRenderProcessGone: remount,
    },
  };
};

export default useWebViewRecovery;
