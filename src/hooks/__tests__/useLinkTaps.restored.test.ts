import { Linking } from 'react-native';
import { act, renderHook } from '@testing-library/react-native';
import { noteOpenedFromOutside, resetLaunchNotes } from 'hooks/useLaunchSheet';
import useLinkTaps, { resetLinkTaps } from 'hooks/useLinkTaps';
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
  resetLinkTaps();
  resetLaunchNotes();
});

it('reopens what Android restored when nothing launched the app', async () => {
  await launch(null, 'learnx://assignment/a1');
  expect(mockOpen).toHaveBeenCalledWith({ type: 'assignment', id: 'a1' });
});

it('opens the link that launched the app instead, and drops the restored one', async () => {
  await launch('learnx://notice/n1', 'learnx://assignment/a1');
  expect(mockOpen).toHaveBeenCalledTimes(1);
  expect(mockOpen).toHaveBeenCalledWith({ type: 'notice', id: 'n1' });
  expect(Windows.takeRestoredLink).toHaveBeenCalled();
});

it('leaves a notification opened meanwhile in front', async () => {
  noteOpenedFromOutside();
  await launch(null, 'learnx://assignment/a1');
  expect(mockOpen).not.toHaveBeenCalled();
});
