import { useState } from 'react';
import { PlatformColor } from 'react-native';
import {
  Divider,
  SecureField,
  TextField,
  useNativeState,
  VStack,
  type SecureFieldRef,
  type TextFieldRef,
} from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  autocorrectionDisabled,
  background,
  disabled as disabledModifier,
  foregroundStyle,
  clipShape,
  keyboardType,
  onSubmit,
  padding,
  submitLabel,
  textContentType,
  textInputAutocapitalization,
} from '@expo/ui/swift-ui/modifiers';
import { onTabKey } from 'modules/menus';
import { useFieldText } from 'hooks/useFieldText';
import ThemedHost from 'components/ThemedHost';
import { trim, type LoginFieldsProps } from './LoginFields.shared';

export type { LoginFieldsProps } from './LoginFields.shared';

// Account names and passwords: no capitals or corrections, ASCII keys.
const fieldModifiers = [
  padding({ horizontal: 16, vertical: 14 }),
  textInputAutocapitalization('never'),
  autocorrectionDisabled(true),
  keyboardType('ascii-capable'),
];
// One filled, rounded group, as in Apple's sign-in sheets.
const groupModifiers = [
  background(PlatformColor('tertiarySystemFill')),
  clipShape('roundedRectangle', 12),
];

/**
 * The account and password as system fields (SwiftUI `TextField` and
 * `SecureField`) in one view, with the content types that password AutoFill
 * reads: it fills both and offers to save them after a login.
 */
const LoginFields: React.FC<LoginFieldsProps> = ({
  username,
  password,
  onUsernameChange,
  onPasswordChange,
  onSubmit: submit,
  usernameLabel,
  passwordLabel,
  disabled,
  style,
}) => {
  // A disabled SwiftUI field looks the same as an enabled one: its text dims,
  // as a disabled control's label does. Both modifiers are always there, so
  // only their values change: @expo/ui wraps each modifier in an AnyView, and
  // a different list makes SwiftUI replace the fields' UITextFields. Password
  // AutoFill takes a password field that leaves the window for a login that
  // went through, and offered to save a password the server turned down.
  const disabledModifiers = [
    disabledModifier(!!disabled),
    foregroundStyle(PlatformColor(disabled ? 'tertiaryLabel' : 'label')),
  ];
  const usernameText = useNativeState(username);
  useFieldText(usernameText, {
    value: username,
    onChangeText: onUsernameChange,
    format: trim,
  });
  const passwordText = useNativeState(password);
  useFieldText(passwordText, {
    value: password,
    onChangeText: onPasswordChange,
    format: trim,
  });

  // Next or Tab on the account moves to the password, Shift-Tab back.
  const [usernameField, setUsernameField] = useState<TextFieldRef | null>(null);
  const [passwordField, setPasswordField] = useState<SecureFieldRef | null>(
    null,
  );
  const focusUsername = () => {
    void usernameField?.focus();
  };
  const focusPassword = () => {
    void passwordField?.focus();
  };

  return (
    <ThemedHost matchContents={{ vertical: true }} style={style}>
      <VStack spacing={0} modifiers={groupModifiers}>
        <TextField
          ref={setUsernameField}
          text={usernameText}
          placeholder={usernameLabel}
          testID="login-username"
          modifiers={[
            ...fieldModifiers,
            ...disabledModifiers,
            textContentType('username'),
            submitLabel('next'),
            accessibilityLabel(usernameLabel),
            onSubmit(focusPassword),
            onTabKey(focusPassword),
          ]}
        />
        <Divider modifiers={[padding({ leading: 16 })]} />
        <SecureField
          ref={setPasswordField}
          text={passwordText}
          placeholder={passwordLabel}
          testID="login-password"
          modifiers={[
            ...fieldModifiers,
            ...disabledModifiers,
            textContentType('password'),
            submitLabel('done'),
            accessibilityLabel(passwordLabel),
            onSubmit(submit),
            onTabKey(focusUsername, { backward: true }),
          ]}
        />
      </VStack>
    </ThemedHost>
  );
};

export default LoginFields;
