import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useTheme } from 'theme';
import {
  CardSwipeActionProps,
  getSwipedShare,
  useArmedProgress,
} from './CardSwipeAction.shared';
import CardActionIcon from './CardActionIcon';
import { Text } from './Text';

/** How far the card opens: all the way across. */
export const getOpenWidth = (rowWidth: number) => {
  'worklet';
  return rowWidth;
};

/**
 * A card's swipe action on Android, as in Gmail: the card slides over a
 * full-width background in the action's color with its icon, named under it,
 * at the edge it leaves. Let go past `FULL_SWIPE` (or flung), the card slides
 * off and the action runs; short of it, the card springs back. The icon grows
 * as the swipe passes that point. TalkBack gets the actions from the card
 * itself.
 */
const CardSwipeAction: React.FC<CardSwipeActionProps> = ({
  side,
  action,
  translation,
  rowWidth,
  onArmedChange,
}) => {
  const theme = useTheme();
  const armedProgress = useArmedProgress({
    side,
    translation,
    rowWidth,
    onArmedChange,
  });

  const iconStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + 0.25 * armedProgress.get() }],
  }));

  // Both sides' panels fill the card, the trailing one over the leading one,
  // so only the side the card is moving away from shows.
  const rootStyle = useAnimatedStyle(() => ({
    opacity:
      getSwipedShare(side, translation.get(), rowWidth.get()) > 0 ? 1 : 0,
  }));

  return (
    <Animated.View
      testID={action.testID}
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.root,
        side === 'leading' ? styles.leading : styles.trailing,
        { backgroundColor: theme.colors.statusContainer[action.tone] },
        rootStyle,
      ]}
    >
      <View style={styles.content}>
        <Animated.View style={iconStyle}>
          <CardActionIcon action={action} size={24} />
        </Animated.View>
        <Text
          variant="caption"
          numberOfLines={1}
          style={[
            styles.label,
            { color: theme.colors.onStatusContainer[action.tone] },
          ]}
        >
          {action.label}
        </Text>
      </View>
    </Animated.View>
  );
};

/**
 * Nothing stands in for a card's swipe action until the card is first touched
 * (`CardWrapper`): the panel shows only on the side the card moves away from.
 */
export const CardSwipeActionPlaceholder: React.FC<
  Pick<CardSwipeActionProps, 'side' | 'action'>
> = () => null;

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  leading: {
    alignItems: 'flex-start',
  },
  trailing: {
    alignItems: 'flex-end',
  },
  content: {
    alignItems: 'center',
  },
  // Material's labelMedium
  label: {
    marginTop: 4,
    fontSize: 12,
    lineHeight: 16,
  },
});

export default CardSwipeAction;
