import { renderHook } from '@testing-library/react-native';
import type { CardSwipeableMethods } from 'components/CardSwipeable';
import useCardSwipe from 'hooks/useCardSwipe';

it('runs the action once the card has slid all the way open, then closes', async () => {
  const onSwipe = jest.fn();
  const close = jest.fn();
  const { result } = await renderHook(() => useCardSwipe({ onSwipe }));
  result.current.snapRef.current = { close } as unknown as CardSwipeableMethods;

  // a full swipe is armed, but the card still slides off first
  result.current.onArmedChange('trailing', true);
  result.current.onWillOpen('trailing');
  expect(onSwipe).not.toHaveBeenCalled();

  result.current.onOpen('trailing');
  expect(onSwipe).toHaveBeenCalledWith('trailing');
  expect(close).toHaveBeenCalledTimes(1);

  // a fling opens it without arming
  result.current.onOpen('leading');
  expect(onSwipe).toHaveBeenLastCalledWith('leading');
});
