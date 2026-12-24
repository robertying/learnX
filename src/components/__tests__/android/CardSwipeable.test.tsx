import { Text } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { usePanGesture } from 'react-native-gesture-handler';
import { makeMutable, type SharedValue } from 'react-native-reanimated';
import CardSwipeable from 'components/CardSwipeable';

jest.unmock('components/CardSwipeable');
jest.mock('react-native-gesture-handler', () => ({
  usePanGesture: jest.fn(),
  GestureDetector: ({ children }: React.PropsWithChildren) => children,
}));

it('slides all the way across once half as far, and no further', async () => {
  jest.useFakeTimers();
  let translation!: SharedValue<number>;
  const onWillClose = jest.fn();
  const onOpen = jest.fn();
  await render(
    <CardSwipeable
      enabled
      rowWidth={makeMutable(400)}
      renderLeading={value => {
        translation = value;
        return <Text>Archive</Text>;
      }}
      onStartDrag={jest.fn()}
      onWillOpen={jest.fn()}
      onOpen={onOpen}
      onWillClose={onWillClose}
    >
      <Text>Card</Text>
    </CardSwipeable>,
  );
  const swipeTo = async (translationX: number) => {
    const pan = jest.mocked(usePanGesture).mock
      .lastCall![0] as unknown as Record<
      'onUpdate' | 'onDeactivate',
      (event: object) => void
    >;
    await act(() => {
      pan.onUpdate({ translationX });
      pan.onDeactivate({ translationX, velocityX: 0 });
    });
    await act(() => jest.advanceTimersByTimeAsync(3000));
  };

  await swipeTo(200);
  expect(onWillClose).toHaveBeenCalledTimes(1);
  expect(translation.get()).toBe(0);

  await swipeTo(500);
  expect(onOpen).toHaveBeenCalledWith('leading');
  expect(translation.get()).toBe(400);
});
