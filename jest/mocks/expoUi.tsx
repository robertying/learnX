import { useSyncExternalStore, type ReactNode } from 'react';
import {
  Pressable,
  Text,
  TextInput as RNTextInput,
  View,
  ViewProps,
} from 'react-native';
import type { useNativeState } from './expoSwiftUi';

/**
 * Stand-ins for the @expo/ui views the app uses, which render SwiftUI or
 * Jetpack Compose. They are plain views with the same props, so tests can
 * press a button, flip a switch (`fireEvent(switch, 'valueChange', true)`)
 * and find an SF Symbol by testID (`icon-<name>`).
 */
export const Host = ({ children, style }: ViewProps) => (
  <View style={style}>{children}</View>
);

export const Icon = ({ name }: { name: string }) => (
  <View testID={`icon-${name}`} />
);

// Passes its SwiftUI modifiers on as a prop, so a test can tell which it got.
export const Button = ({
  label,
  children,
  disabled,
  onPress,
  modifiers,
  testID,
}: {
  label?: string;
  children?: ReactNode;
  disabled?: boolean;
  onPress?: () => void;
  modifiers?: unknown[];
  testID?: string;
}) => (
  <Pressable
    testID={testID}
    {...{ modifiers }}
    accessibilityRole="button"
    accessibilityState={{ disabled: !!disabled }}
    disabled={disabled}
    onPress={onPress}
  >
    {/* As in @expo/ui, content replaces the label. */}
    {children ?? <Text>{label}</Text>}
  </Pressable>
);

export const Switch = ({
  value,
  onValueChange,
  disabled,
  label,
  testID,
}: {
  value: boolean;
  onValueChange?: (value: boolean) => void;
  disabled?: boolean;
  label?: string;
  testID?: string;
}) => (
  <View
    testID={testID}
    accessible
    accessibilityRole="switch"
    accessibilityLabel={label}
    accessibilityState={{ checked: value, disabled: !!disabled }}
    {...{ onValueChange: disabled ? undefined : onValueChange }}
  />
);

/** A plain text input showing the native state's text. */
export const TextInput = ({
  value,
  onFocus,
  onBlur,
  accessibilityLabel,
  testID,
}: {
  value: ReturnType<typeof useNativeState<string>>;
  onFocus?: () => void;
  onBlur?: () => void;
  accessibilityLabel?: string;
  testID?: string;
}) => (
  <RNTextInput
    value={useSyncExternalStore(value.subscribe, value.get)}
    onChangeText={value.set}
    onFocus={onFocus}
    onBlur={onBlur}
    accessibilityLabel={accessibilityLabel}
    testID={testID}
  />
);
