import { useImperativeHandle } from 'react';
import { View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import type { CardSwipeableProps } from 'components/CardSwipeable.shared';

export const mockSwipeableMethods = { close: jest.fn() };

const translation = {
  get: () => 0,
  set: () => {},
} as unknown as SharedValue<number>;

/**
 * Stand-in for `components/CardSwipeable`: renders its children in a view
 * (testID `swipeable`, with `enabled`, `hitSlop` as `swipeHitSlop` and its
 * swipe callbacks on its props, for tests to call) and gives the ref a mocked
 * `close`. Both sides' actions are drawn as if swiped open (in
 * `swipe-actions-leading` and `swipe-actions-trailing`), but hidden from
 * queries as a closed swipe's are: find them with `includeHiddenElements`.
 */
const CardSwipeable: React.FC<CardSwipeableProps> = ({
  ref,
  children,
  enabled,
  hitSlop,
  renderLeading,
  renderTrailing,
  onStartDrag,
  onWillOpen,
  onOpen,
  onWillClose,
}) => {
  useImperativeHandle(ref, () => mockSwipeableMethods, []);
  return (
    <View
      testID="swipeable"
      {...{
        enabled,
        swipeHitSlop: hitSlop,
        onStartDrag,
        onWillOpen,
        onOpen,
        onWillClose,
      }}
    >
      {children}
      {(['leading', 'trailing'] as const).map(side => (
        <View
          key={side}
          testID={`swipe-actions-${side}`}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {(side === 'leading' ? renderLeading : renderTrailing)?.(translation)}
        </View>
      ))}
    </View>
  );
};

export default CardSwipeable;
