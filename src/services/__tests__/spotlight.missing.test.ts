import Storage from 'expo-sqlite/kv-store';
import { mockNotices } from 'data/mock';
import {
  SPOTLIGHT_INDEXED_KEY,
  clearSpotlight,
  updateSpotlight,
} from 'services/spotlight';

jest.mock('services/crashReporting', () => ({ recordError: jest.fn() }));

// Its own file, as the module is the setup's stand-in here: null, as where
// there is no Spotlight (Android).
it('does nothing where there is no Spotlight', async () => {
  await updateSpotlight(
    { notices: mockNotices.slice(0, 1) },
    { hiddenCourses: [] },
  );
  clearSpotlight();
  expect(Storage.getItemSync(SPOTLIGHT_INDEXED_KEY)).toBeNull();
});
