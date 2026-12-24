import { useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
  type GestureResponderEvent,
  type NativeTouchEvent,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import {
  DRAG_START,
  getDragOffset,
  getRestOffset,
  isTap,
} from 'helpers/cardSwipe';
import { isApple } from 'helpers/platform';
import { useTheme } from 'theme';
import { getOpenWidth } from './CardSwipeAction';
import type { CardSwipeableProps } from './CardSwipeable.shared';

export type { CardSwipeableMethods } from './CardSwipeable.shared';

type SwipeEvent = 'drag' | 'willOpen' | 'open' | 'willClose';
type Notify = (event: SwipeEvent, offset: number) => void;

/** Slides the card to `rest` and calls back once it has come to rest open. */
const slideTo = (
  translation: SharedValue<number>,
  rest: number,
  velocity: number,
  notify: Notify,
) => {
  'worklet';
  translation.set(
    withSpring(
      rest,
      {
        mass: 2,
        damping: 1000,
        stiffness: 700,
        overshootClamping: true,
        velocity,
        reduceMotion: ReduceMotion.System,
      },
      finished => {
        if (finished && rest !== 0) {
          scheduleOnRN(notify, 'open', rest);
        }
      },
    ),
  );
};

/**
 * A list card that slides sideways over its swipe actions: one on either side,
 * each placing itself in the card's box behind it.
 *
 * In place of gesture handler's `ReanimatedSwipeable`, which keeps some
 * twenty shared values and hundreds of closures for every row, swiped or not:
 * about half a megabyte each on iOS, most of what a row takes. This keeps two
 * shared values, one gesture and one animated style, so add to them only what
 * every row of every list is worth.
 */
const CardSwipeable: React.FC<CardSwipeableProps> = ({
  ref,
  enabled,
  hitSlop,
  rowWidth,
  renderLeading,
  renderTrailing,
  onStartDrag,
  onWillOpen,
  onOpen,
  onWillClose,
  children,
}) => {
  const theme = useTheme();
  const translation = useSharedValue(0);
  // Where the card rests, or slides to: 0, or the width it opens by.
  const rest = useSharedValue(0);

  // The touch on the card, while it may be a tap.
  const touchRef = useRef<NativeTouchEvent | null>(null);

  // One function that never changes, so a render makes no new worklets.
  const handlersRef = useRef<Notify | null>(null);
  useLayoutEffect(() => {
    const handle: Notify = (event, offset) => {
      const side = offset > 0 ? 'leading' : 'trailing';
      switch (event) {
        case 'drag':
          // The touch is a swipe now, wherever it ends.
          touchRef.current = null;
          if (offset === 0) {
            onStartDrag();
          }
          break;
        case 'willOpen':
          onWillOpen(side);
          break;
        case 'open':
          onOpen(side);
          break;
        case 'willClose':
          onWillClose();
          break;
      }
    };
    handlersRef.current = handle;
  });
  const [notify] = useState<Notify>(
    () => (event: SwipeEvent, offset: number) =>
      handlersRef.current?.(event, offset),
  );

  const close = () => {
    scheduleOnUI(() => {
      'worklet';
      if (rest.get() === 0 && translation.get() === 0) {
        return;
      }
      rest.set(0);
      scheduleOnRN(notify, 'willClose', 0);
      slideTo(translation, 0, 0, notify);
    });
  };
  useImperativeHandle(ref, () => ({ close }));

  // A tap on the open card closes it; a swipe or a long press doesn't.
  const handleTouchStart = ({ nativeEvent }: GestureResponderEvent) => {
    touchRef.current = nativeEvent;
  };
  const handleTouchEnd = ({ nativeEvent }: GestureResponderEvent) => {
    if (touchRef.current && isTap(touchRef.current, nativeEvent)) {
      close();
    }
    touchRef.current = null;
  };

  const leading = !!renderLeading;
  const trailing = !!renderTrailing;
  const followsFinger = isApple();

  const pan = usePanGesture({
    enabled,
    hitSlop,
    activeOffsetX: [-DRAG_START, DRAG_START],
    onActivate: () => {
      'worklet';
      scheduleOnRN(notify, 'drag', rest.get());
    },
    onUpdate: event => {
      'worklet';
      const drag = event.translationX;
      translation.set(
        // The card follows the finger wherever it goes on iOS: past the
        // button, to the full-swipe point and beyond.
        followsFinger
          ? rest.get() + drag
          : getDragOffset(
              rest.get(),
              drag,
              { leading, trailing },
              getOpenWidth(rowWidth.get()),
            ),
      );
    },
    onDeactivate: event => {
      'worklet';
      if (event.canceled) {
        slideTo(translation, rest.get(), 0, notify);
        return;
      }
      const next = getRestOffset(
        rest.get(),
        event.translationX,
        event.velocityX,
        { leading, trailing },
        getOpenWidth(rowWidth.get()),
      );
      rest.set(next);
      scheduleOnRN(notify, next === 0 ? 'willClose' : 'willOpen', next);
      slideTo(translation, next, event.velocityX, notify);
    },
  });

  // The open card takes touches whole, so nothing in it is pressed.
  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translation.get() }],
    pointerEvents: rest.get() === 0 ? 'auto' : 'box-only',
  }));

  const surface = { backgroundColor: theme.colors.surface };

  return (
    <GestureDetector gesture={pan}>
      <View style={[styles.root, surface]}>
        {renderLeading?.(translation)}
        {renderTrailing?.(translation)}
        <Animated.View
          testID="card-swipeable"
          style={[surface, cardStyle]}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          {children}
        </Animated.View>
      </View>
    </GestureDetector>
  );
};

const styles = StyleSheet.create({
  root: {
    overflow: 'hidden',
  },
});

export default CardSwipeable;
