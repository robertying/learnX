import { useEffect } from 'react';
import { holdReload } from 'services/reload';

/**
 * While `active`, keeps the JS from starting again when the app comes back
 * (`services/reload`), as it would for a downloaded over-the-air update: for
 * a screen with something under way that the reload would cut off.
 */
const useReloadHold = (active: boolean) => {
  useEffect(() => (active ? holdReload() : undefined), [active]);
};

export default useReloadHold;
