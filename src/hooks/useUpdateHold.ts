import { useEffect } from 'react';
import { holdUpdateStart } from 'services/ota';

/**
 * While `active`, keeps a downloaded over-the-air update from starting when
 * the app comes back (`services/ota`): for a screen with something under way
 * that the reload would cut off.
 */
const useUpdateHold = (active: boolean) => {
  useEffect(() => (active ? holdUpdateStart() : undefined), [active]);
};

export default useUpdateHold;
