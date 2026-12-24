import { createRef } from 'react';
import { Text } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { usePanGesture } from 'react-native-gesture-handler';
import {
  getAnimatedStyle,
  makeMutable,
  type SharedValue,
} from 'react-native-reanimated';
import CardSwipeable, {
  type CardSwipeableMethods,
} from 'components/CardSwipeable';
import type { CardSwipeableProps } from 'components/CardSwipeable.shared';

jest.unmock('components/CardSwipeable');
// The gesture's callbacks are called by hand, as the native side would.
jest.mock('react-native-gesture-handler', () => ({
  usePanGesture: jest.fn(),
  GestureDetector: ({ children }: React.PropsWithChildren) => children,
}));

type Callback = (event: object) => void;
const pan = () =>
  jest.mocked(usePanGesture).mock.lastCall![0] as unknown as Record<
    'onActivate' | 'onUpdate' | 'onDeactivate',
    Callback
  >;

const settle = () => act(() => jest.advanceTimersByTimeAsync(3000));

/** A finger goes down, moves by each of `moves` in turn, and lifts. */
const swipe = async (
  moves: number[],
  { velocityX = 0, canceled = false } = {},
) => {
  await act(() => {
    pan().onActivate({});
    moves.forEach(translationX => {
      pan().onUpdate({ translationX });
    });
    pan().onDeactivate({
      translationX: moves.at(-1),
      velocityX,
      canceled,
    });
  });
  // The card has only just started to slide.
  await act(() => jest.advanceTimersByTimeAsync(1));
};

const card = () => screen.getByTestId('card-swipeable');

/** The card's `pointerEvents`. The library's type takes and returns nothing. */
const pointerEvents = () =>
  (
    getAnimatedStyle as unknown as (component: object) => {
      pointerEvents: string;
    }
  )(card()).pointerEvents;

const TOUCH = { pageX: 100, pageY: 100, timestamp: 1000 };
const touchDown = () => fireEvent(card(), 'touchStart', { nativeEvent: TOUCH });
/** The finger lifts where it went down, `ms` later. */
const touchUp = (ms = 100) =>
  fireEvent(card(), 'touchEnd', {
    nativeEvent: { ...TOUCH, timestamp: TOUCH.timestamp + ms },
  });

const setup = async (props: Partial<CardSwipeableProps> = {}) => {
  const ref = createRef<CardSwipeableMethods>();
  const handlers = {
    onStartDrag: jest.fn(),
    onWillOpen: jest.fn(),
    onOpen: jest.fn(),
    onWillClose: jest.fn(),
  };
  let translation: SharedValue<number> | undefined;
  await render(
    <CardSwipeable
      ref={ref}
      enabled
      rowWidth={makeMutable(400)}
      renderLeading={value => {
        translation = value;
        return <Text>Leading</Text>;
      }}
      renderTrailing={() => <Text>Trailing</Text>}
      {...handlers}
      {...props}
    >
      <Text>Card</Text>
    </CardSwipeable>,
  );
  return { ref, ...handlers, translation: () => translation?.get() };
};

beforeEach(() => {
  jest.useFakeTimers();
});

it('draws the actions it has behind the card', async () => {
  await setup({ renderTrailing: undefined });
  expect(screen.getByText('Card')).toBeTruthy();
  expect(screen.getByText('Leading')).toBeTruthy();
  expect(screen.queryByText('Trailing')).toBeNull();
});

it('takes sideways swipes only while enabled, off the edge it is told', async () => {
  await setup({ enabled: false, hitSlop: { left: -20 } });
  expect(pan()).toMatchObject({
    enabled: false,
    hitSlop: { left: -20 },
    activeOffsetX: [-10, 10],
  });
});

it('rests open on the button, and says so as it goes', async () => {
  const { onStartDrag, onWillOpen, onOpen, onWillClose, translation } =
    await setup();
  await swipe([20, 60]);
  expect(onStartDrag).toHaveBeenCalledTimes(1);
  expect(onWillOpen).toHaveBeenCalledWith('leading');
  expect(onOpen).not.toHaveBeenCalled();
  await settle();
  expect(onOpen).toHaveBeenCalledWith('leading');
  expect(onWillClose).not.toHaveBeenCalled();
  expect(translation()).toBe(80);
});

it('follows the finger past the button', async () => {
  const { translation } = await setup();
  await act(() => {
    pan().onUpdate({ translationX: 300 });
  });
  expect(translation()).toBe(300);
});

it('springs back from a side without an action', async () => {
  const { onWillOpen, translation } = await setup({
    renderTrailing: undefined,
  });
  await act(() => {
    pan().onUpdate({ translationX: -100 });
  });
  expect(translation()).toBe(-100);
  await swipe([-100]);
  await settle();
  expect(onWillOpen).not.toHaveBeenCalled();
  expect(translation()).toBe(0);
});

it('keeps touches from what is in it only while open', async () => {
  const { ref } = await setup();
  expect(pointerEvents()).toBe('auto');
  await swipe([60]);
  await settle();
  expect(pointerEvents()).toBe('box-only');
  await act(() => ref.current!.close());
  await settle();
  expect(pointerEvents()).toBe('auto');
});

it('stays open after a second swipe that way, or a long press', async () => {
  const { onWillClose, translation } = await setup();
  await swipe([-60]);
  await settle();
  // Out and back to where the finger went down, as fast as a tap.
  await touchDown();
  await swipe([-60, 0]);
  await touchUp();
  await settle();
  await touchDown();
  await touchUp(800);
  await settle();
  expect(onWillClose).not.toHaveBeenCalled();
  expect(translation()).toBe(-80);
});

it('closes again when let go short of the button', async () => {
  const { onWillOpen, onOpen, onWillClose, translation } = await setup();
  await swipe([-20, -30]);
  await settle();
  expect(onWillClose).toHaveBeenCalledTimes(1);
  expect(onWillOpen).not.toHaveBeenCalled();
  expect(onOpen).not.toHaveBeenCalled();
  expect(translation()).toBe(0);
});

it('goes on from the button in a second swipe', async () => {
  const { onStartDrag, onWillOpen, onWillClose, translation } = await setup();
  await swipe([-60]);
  await settle();
  expect(onWillOpen).toHaveBeenLastCalledWith('trailing');
  // Further the same way: let go again there, as past the full-swipe point.
  await swipe([-200]);
  expect(onWillOpen).toHaveBeenCalledTimes(2);
  await settle();
  await swipe([50]);
  await settle();
  expect(onWillClose).toHaveBeenCalledTimes(1);
  expect(translation()).toBe(0);
  // Only a closed card starts a swipe.
  expect(onStartDrag).toHaveBeenCalledTimes(1);
});

it('follows the finger from the button once open', async () => {
  const { translation } = await setup();
  await swipe([60]);
  await settle();
  await act(() => {
    pan().onUpdate({ translationX: -30 });
  });
  expect(translation()).toBe(50);
});

it('opens on a short fling', async () => {
  const { onOpen, translation } = await setup();
  await swipe([20], { velocityX: 1000 });
  await settle();
  expect(onOpen).toHaveBeenCalledWith('leading');
  expect(translation()).toBe(80);
});

it('slides on as fast as it was let go', async () => {
  const slow = await setup();
  await swipe([60]);
  const slowOffset = slow.translation()!;
  await screen.unmount();
  const fast = await setup();
  await swipe([60], { velocityX: 2000 });
  expect(fast.translation()).toBeGreaterThan(slowOffset);
});

it('is not open while a finger catches it on the way', async () => {
  const { onOpen } = await setup();
  await swipe([60]);
  await act(() => {
    pan().onActivate({});
    pan().onUpdate({ translationX: -10 });
  });
  await settle();
  expect(onOpen).not.toHaveBeenCalled();
});

it('closes when asked while a finger drags it', async () => {
  const { ref, translation } = await setup();
  await act(() => {
    pan().onUpdate({ translationX: 60 });
  });
  await act(() => ref.current!.close());
  await settle();
  expect(translation()).toBe(0);
});

it('stays open when the system takes a touch on it', async () => {
  const { translation } = await setup();
  await swipe([60]);
  await settle();
  await swipe([-70], { canceled: true });
  await settle();
  expect(translation()).toBe(80);
});

it('goes back to where it was when the system takes the touch', async () => {
  const { onWillOpen, onWillClose, translation } = await setup();
  await swipe([200], { canceled: true });
  await settle();
  expect(translation()).toBe(0);
  expect(onWillOpen).not.toHaveBeenCalled();
  expect(onWillClose).not.toHaveBeenCalled();
});

it('closes on a tap, or when asked, and only then', async () => {
  const { ref, onWillClose, translation } = await setup();
  await act(() => ref.current!.close());
  await settle();
  expect(onWillClose).not.toHaveBeenCalled();

  await swipe([60]);
  await settle();
  await touchDown();
  await touchUp();
  await settle();
  expect(onWillClose).toHaveBeenCalledTimes(1);
  expect(translation()).toBe(0);

  await swipe([60]);
  await settle();
  await act(() => ref.current!.close());
  await settle();
  expect(onWillClose).toHaveBeenCalledTimes(2);
  expect(translation()).toBe(0);
});
