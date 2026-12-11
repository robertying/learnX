import { Linking } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import { noteOpenedFromOutside, resetLaunchNotes } from 'hooks/useLaunchSheet';
import useLinkTaps from 'hooks/useLinkTaps';
import { resetLaunchLinks } from 'services/windows';
import { Windows } from 'test-utils/mocks/windows';

const mockOpen = jest.fn();
jest.mock('hooks/useOpenTarget', () => () => mockOpen);

const launch = async (url: string | null, restored: string | null) => {
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(url);
  Windows.takeRestoredLink.mockReturnValue(restored);
  await renderHook(() => useLinkTaps());
  await act(async () => {});
};

beforeEach(() => {
  resetLaunchLinks();
  resetLaunchNotes();
});

it('reopens what Android restored when nothing launched the app', async () => {
  await launch(null, 'learnx://assignment/a1');
  expect(mockOpen).toHaveBeenCalledWith(
    { type: 'assignment', id: 'a1' },
    { restored: true },
  );
});

it('opens the link that launched the app instead, and drops the restored one', async () => {
  await launch('learnx://notice/n1', 'learnx://assignment/a1');
  expect(mockOpen).toHaveBeenCalledTimes(1);
  expect(mockOpen).toHaveBeenCalledWith(
    { type: 'notice', id: 'n1' },
    { restored: false },
  );
  expect(Windows.takeRestoredLink).toHaveBeenCalled();
});

it('leaves a notification opened meanwhile in front', async () => {
  noteOpenedFromOutside();
  await launch(null, 'learnx://assignment/a1');
  expect(mockOpen).not.toHaveBeenCalled();
});

// A new text or display size: Android makes the activity anew, which mounts
// the app's root again on the JS that is already running.
it('reopens what the window showed when Android makes it anew while the app runs', async () => {
  await launch('learnx://notice/n1', null);
  mockOpen.mockClear();
  jest.mocked(Linking.getInitialURL).mockClear();

  await launch('learnx://notice/n1', 'learnx://assignment/a1');
  // Not the launch link again, and whatever was opened from outside before.
  expect(Linking.getInitialURL).not.toHaveBeenCalled();
  expect(mockOpen).toHaveBeenCalledTimes(1);
  expect(mockOpen).toHaveBeenCalledWith(
    { type: 'assignment', id: 'a1' },
    { restored: true },
  );
});

it('opens nothing on a later mount when Android restored nothing', async () => {
  await launch(null, null);
  await launch(null, null);
  expect(mockOpen).not.toHaveBeenCalled();
});
