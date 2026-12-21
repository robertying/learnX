import { StyleSheet, View } from 'react-native';
import { Button } from '@expo/ui/swift-ui';
import {
  accessibilityAddTraits,
  buttonBorderShape,
  buttonStyle,
  disabled as disabledModifier,
  font,
  frame,
  labelStyle,
} from '@expo/ui/swift-ui/modifiers';
import BadgeDot from 'components/Badge';
import { systemIcons } from 'helpers/systemIcons';
import {
  PADDING,
  getSpokenLabel,
  type IconButtonProps,
} from './IconButton.shared';
import ThemedHost from 'components/ThemedHost';

export type { IconButtonIcon, IconButtonProps } from './IconButton.shared';

/** An icon-only SwiftUI button with an SF Symbol, tinted with the theme. */
const IconButton: React.FC<IconButtonProps> = ({
  icon,
  size = 24,
  pressed,
  badge,
  disabled,
  onPress,
  accessibilityLabel,
  testID,
  style,
}) => {
  // Reaches 44 pt, Apple's smallest tap target, beyond its padding, also
  // while it's on and drawn filled, so turning it on doesn't shrink it.
  const buttonSize = Math.max(size + 2 * PADDING, MIN_TARGET);
  const badgeInset = (buttonSize - size) / 2 - 2;

  return (
    <View style={style}>
      <ThemedHost matchContents>
        <Button
          systemImage={systemIcons[icon].ios}
          label={getSpokenLabel({ accessibilityLabel, badge }) ?? ''}
          onPress={onPress}
          testID={testID}
          modifiers={[
            labelStyle('iconOnly'),
            ...(pressed
              ? [buttonStyle('bordered'), buttonBorderShape('circle')]
              : [buttonStyle('borderless')]),
            // SF Symbols size with the font; this one draws about `size` tall.
            font({ size: Math.round(size * 0.85) }),
            frame({ width: buttonSize, height: buttonSize }),
            disabledModifier(!!disabled),
            // VoiceOver says a toggle button's state.
            ...(pressed !== undefined
              ? [
                  accessibilityAddTraits(
                    pressed ? ['isToggle', 'isSelected'] : ['isToggle'],
                  ),
                ]
              : []),
          ]}
        />
      </ThemedHost>
      {badge && (
        <BadgeDot
          style={[styles.badge, { top: badgeInset, right: badgeInset }]}
        />
      )}
    </View>
  );
};

const MIN_TARGET = 44;

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
  },
});

export default IconButton;
