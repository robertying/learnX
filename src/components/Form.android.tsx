import { Fragment, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, type ViewProps } from 'react-native';
import {
  Badge,
  CircularProgressIndicator,
  Column,
  LazyColumn,
  LinearProgressIndicator,
  ListItem,
  OutlinedTextField,
  PullToRefreshBox,
  RadioButton,
  RNHostView,
  Row,
  Switch,
  Text,
  TextButton,
  TextField,
  useMaterialColors,
  useNativeState,
  type TextFieldRef,
} from '@expo/ui/jetpack-compose';
import {
  background,
  clickable,
  clip,
  fillMaxSize,
  fillMaxWidth,
  padding,
  selectable,
  semantics,
  Shapes,
  size,
  testID as testIDModifier,
  toggleable,
  width,
} from '@expo/ui/jetpack-compose/modifiers';
import type { ModifierConfig } from '@expo/ui/jetpack-compose/modifiers';
import KeyboardInsetView from 'components/KeyboardInsetView';
import SafeArea from 'components/SafeArea';
import { useMaterialTheme } from 'theme';
import { t } from 'helpers/i18n';
import { useFieldText } from 'hooks/useFieldText';
import useNumberFieldDone, {
  NumberFieldFocusContext,
  useNumberFieldFocus,
} from 'hooks/useNumberFieldDone';
import useNumberDraft from 'hooks/useNumberDraft';
import {
  positionRows,
  stackDetail,
  type FormButtonProps,
  type FormChoiceButtonProps,
  type FormEmptyProps,
  type FormFileProps,
  type FormIcon,
  type FormItemRowProps,
  type FormLinkProps,
  type FormNumberFieldProps,
  type FormParagraphProps,
  type FormProfileProps,
  type FormProps,
  type FormRowPosition,
  type FormSectionProps,
  type FormTextFieldProps,
  type FormTextProps,
  type FormTitleProps,
  type FormToggleProps,
  type FormViewProps,
} from './Form.shared';
import { showChoices } from './choiceSheet';
import ThemedHost from 'components/ThemedHost';
import SystemIcon from 'components/SystemIcon';
import { textStyles, useFontScale } from 'components/Text';
import { playHaptic } from 'services/haptics';

export * from './Form.shared';

// The Material 3 grouped list (as in Android's Settings): sections of rows on
// surfaceContainer, fully rounded at the section's ends and slightly rounded
// between rows, 2 dp apart. The same layout as @expo/ui's FieldGroup.

const FULL = 20;
const SMALL = 4;
const radii: Record<FormRowPosition, number[]> = {
  only: [FULL, FULL, FULL, FULL],
  first: [FULL, FULL, SMALL, SMALL],
  middle: [SMALL, SMALL, SMALL, SMALL],
  last: [SMALL, SMALL, FULL, FULL],
};
const getRowShape = (position: FormRowPosition = 'only') => {
  const [topStart, topEnd, bottomStart, bottomEnd] = radii[position];
  return clip(
    Shapes.RoundedCorner({ topStart, topEnd, bottomStart, bottomEnd }),
  );
};

const withTestID = (testID?: string) =>
  testID ? [testIDModifier(testID)] : [];

/** A row of a section: a list item in the section's color and corners. */
// Section titles and a detail page's title are headings, as SwiftUI makes a
// section's header: TalkBack says so, and its reading controls jump between
// them.
const headingModifiers = [semantics({ heading: true })];

const SectionItem: React.FC<{
  position?: FormRowPosition;
  testID?: string;
  /** A heading (a page's title): the row is one TalkBack node. */
  heading?: boolean;
  children: ReactNode;
}> = ({ position, testID, heading, children }) => {
  const colors = useMaterialColors();
  return (
    <ListItem
      colors={{ containerColor: colors.surfaceContainer }}
      modifiers={[
        fillMaxWidth(),
        getRowShape(position),
        ...(heading ? headingModifiers : []),
        ...withTestID(testID),
      ]}
    >
      {children}
    </ListItem>
  );
};

const FormContent: React.FC<FormProps> = ({ children, onRefresh, testID }) => {
  const colors = useMaterialColors();
  const [refreshing, setRefreshing] = useState(false);

  const list = (
    <LazyColumn
      verticalArrangement={{ spacedBy: 24 }}
      // A section's spacing below the last one, as on iOS, so it doesn't
      // end right at the navigation bar.
      contentPadding={{ start: 16, end: 16, top: 16, bottom: 40 }}
      // The Form ends above the keyboard (KeyboardInsetView), so the list
      // keeps a focused number field in view as it shrinks.
      modifiers={[fillMaxSize(), ...withTestID(testID)]}
    >
      {children}
    </LazyColumn>
  );

  if (!onRefresh) {
    return list;
  }

  // `finally` on the promise: React Compiler skips a component with a
  // `try` that has no `catch`.
  const handleRefresh = () => {
    setRefreshing(true);
    return Promise.resolve()
      .then(onRefresh)
      .finally(() => setRefreshing(false));
  };

  return (
    <PullToRefreshBox
      // The indicator takes the box's alignment: @expo/ui replaces Compose's
      // default modifier (align(TopCenter)), so without this it sits at the
      // start edge. The list fills the box either way.
      contentAlignment="topCenter"
      isRefreshing={refreshing}
      onRefresh={handleRefresh}
      indicator={{ color: colors.primary }}
      modifiers={[fillMaxSize()]}
    >
      {list}
    </PullToRefreshBox>
  );
};

export const Form: React.FC<FormProps> = props => {
  const theme = useMaterialTheme();
  const reportNumberFocus = useNumberFieldDone();
  return (
    <KeyboardInsetView style={styles.fill}>
      <ThemedHost
        style={[styles.fill, { backgroundColor: theme.colors.surface }]}
      >
        <NumberFieldFocusContext value={reportNumberFocus}>
          <FormContent {...props} />
        </NumberFieldFocusContext>
      </ThemedHost>
    </KeyboardInsetView>
  );
};

/**
 * The root view of a screen that is a Form. The list's background is the
 * screen's own, so the screen keeps its content inside the safe area as any
 * other does, on the Form's surface color (also behind a title above it).
 */
export const FormScreen: React.FC<ViewProps> = ({ style, ...props }) => {
  const theme = useMaterialTheme();
  return (
    <SafeArea
      style={[{ backgroundColor: theme.colors.surface }, style]}
      {...props}
    />
  );
};

const Caption: React.FC<{ children: string; modifiers: ModifierConfig[] }> = ({
  children,
  modifiers,
}) => {
  const colors = useMaterialColors();
  return (
    <Text
      color={colors.onSurfaceVariant}
      style={{ typography: 'bodyMedium' }}
      modifiers={modifiers}
    >
      {children}
    </Text>
  );
};

const sectionTitleModifiers = [padding(16, 0, 16, 8), ...headingModifiers];

export const FormSection: React.FC<FormSectionProps> = ({
  children,
  title,
  footer,
  footerHidden,
}) => {
  const colors = useMaterialColors();
  const rows = positionRows(children);
  return (
    <Column verticalArrangement={{ spacedBy: 4 }} modifiers={[fillMaxWidth()]}>
      {title ? (
        <Text
          color={colors.primary}
          style={{ typography: 'titleSmall' }}
          modifiers={sectionTitleModifiers}
        >
          {title}
        </Text>
      ) : null}
      {rows.length > 0 ? (
        <Column
          verticalArrangement={{ spacedBy: 2 }}
          modifiers={[fillMaxWidth()]}
        >
          {rows}
        </Column>
      ) : null}
      {footer && !footerHidden ? (
        <Caption modifiers={[padding(16, 4, 16, 0)]}>{footer}</Caption>
      ) : null}
    </Column>
  );
};

const RowIcon: React.FC<{ icon: FormIcon; color: string }> = ({
  icon,
  color,
}) => (
  <RNHostView matchContents>
    <SystemIcon testID={`icon-${icon}`} name={icon} size={24} color={color} />
  </RNHostView>
);

const FormRow: React.FC<
  FormItemRowProps & {
    /** How the row takes a tap: clickable, toggleable or selectable. */
    action?: ModifierConfig;
    titleColor?: string;
    /** Crossed out. */
    struck?: boolean;
    /** A state the row shows only visually (a badge), read after the title. */
    spokenState?: string;
    trailing?: ReactNode;
    /** In Material's selected container color (`FormLinkProps['opened']`). */
    opened?: boolean;
  }
> = ({
  title,
  subtitle,
  overline,
  icon,
  item: itemTitle,
  testID,
  position,
  action,
  titleColor,
  struck,
  spokenState,
  detail,
  detailTint,
  trailing,
  done,
  progress,
  opened,
}) => {
  const colors = useMaterialColors();
  const containerColor = opened
    ? colors.secondaryContainer
    : colors.surfaceContainer;
  const theme = useMaterialTheme();
  const { subtitle: supporting, detail: endDetail } = stackDetail(
    { subtitle, detail },
    useFontScale(),
  );
  // Over: the text in the secondary color, read out as over.
  const contentColor = done ? colors.outline : titleColor;
  // What the row shows only by its look (dimmed, crossed out, a badge).
  const state = done ? t('a11yEnded') : struck ? t('a11yStruck') : spokenState;
  const ends = [
    endDetail ? (
      <Text
        key="detail"
        color={
          done
            ? colors.outline
            : detailTint === 'accent'
              ? colors.primary
              : detailTint
                ? theme.colors.status[detailTint]
                : colors.onSurfaceVariant
        }
        // A plain detail at the supporting text's size: the trailing slot's
        // own (labelSmall) is a caption's.
        style={{
          typography:
            detailTint === 'accent'
              ? 'titleLarge'
              : detailTint
                ? 'labelLarge'
                : 'bodyMedium',
        }}
      >
        {endDetail}
      </Text>
    ) : null,
    trailing ? <Fragment key="trailing">{trailing}</Fragment> : null,
  ].filter(Boolean);
  const end =
    ends.length > 1 ? (
      <Row verticalAlignment="center" horizontalArrangement={{ spacedBy: 8 }}>
        {ends}
      </Row>
    ) : (
      ends[0]
    );
  const renderItem = (rowModifiers: ModifierConfig[]) => (
    <ListItem
      colors={{ containerColor }}
      modifiers={[fillMaxWidth(), ...rowModifiers]}
    >
      <ListItem.HeadlineContent>
        <Text
          color={contentColor}
          // The headline slot's bodyLarge, or for an item the title of a
          // list card (titleMedium, as components/Text's headline).
          style={{
            ...(itemTitle ? { typography: 'titleMedium' as const } : {}),
            ...(struck ? { textDecoration: 'lineThrough' as const } : {}),
          }}
          // Always set: a row that loses its state must read its title alone
          // again, which leaving the modifier out wouldn't undo.
          modifiers={[
            semantics({
              contentDescription: state ? `${title}, ${state}` : title,
            }),
          ]}
        >
          {title}
        </Text>
      </ListItem.HeadlineContent>
      {overline ? (
        <ListItem.OverlineContent>
          <Text color={done ? colors.outline : colors.primary}>{overline}</Text>
        </ListItem.OverlineContent>
      ) : null}
      {supporting ? (
        <ListItem.SupportingContent>
          <Text color={done ? colors.outline : colors.onSurfaceVariant}>
            {supporting}
          </Text>
        </ListItem.SupportingContent>
      ) : null}
      {icon ? (
        <ListItem.LeadingContent>
          <RowIcon
            icon={icon}
            color={contentColor ?? colors.onSurfaceVariant}
          />
        </ListItem.LeadingContent>
      ) : null}
      {end ? <ListItem.TrailingContent>{end}</ListItem.TrailingContent> : null}
    </ListItem>
  );
  const rowModifiers = [
    getRowShape(position),
    ...(action ? [action] : []),
    ...withTestID(testID),
  ];

  if (progress === undefined) {
    return renderItem(rowModifiers);
  }
  // The bar goes under the whole item, across the row: in the supporting
  // slot it would stop where the trailing content starts.
  return (
    <Column
      modifiers={[
        fillMaxWidth(),
        getRowShape(position),
        background(containerColor),
        ...(action ? [action] : []),
        ...withTestID(testID),
      ]}
    >
      {renderItem([])}
      <LinearProgressIndicator
        progress={progress}
        modifiers={[fillMaxWidth(), padding(16, 0, 16, 16)]}
      />
    </Column>
  );
};

/** A row that only shows something. */
export const FormText: React.FC<FormTextProps> = ({ action, ...row }) => (
  <FormRow
    {...row}
    trailing={
      action ? (
        <TextButton
          onClick={action.onPress}
          modifiers={action.testID ? [testIDModifier(action.testID)] : []}
        >
          <Text style={{ typography: 'labelLarge' }}>{action.title}</Text>
        </TextButton>
      ) : null
    }
  />
);

/** A row that opens another page. Material lists don't show a chevron. */
export const FormLink: React.FC<FormLinkProps> = ({
  onPress,
  badge,
  opened,
  ...row
}) => (
  <FormRow
    {...row}
    opened={opened}
    action={opened ? selectable(true, onPress) : clickable(onPress)}
    spokenState={badge ? t('a11yNewBadge') : undefined}
    trailing={badge ? <Badge /> : null}
  />
);

export const FormButton: React.FC<FormButtonProps> = ({
  onPress,
  destructive,
  loading,
  disabled,
  selected,
  ...row
}) => {
  const theme = useMaterialTheme();
  const colors = useMaterialColors();
  const run = () => {
    if (!loading) {
      onPress();
    }
  };
  const choice = selected !== undefined;
  return (
    <FormRow
      {...row}
      titleColor={
        disabled
          ? theme.colors.onSurfaceDisabled
          : destructive
            ? colors.error
            : undefined
      }
      action={
        disabled
          ? undefined
          : choice
            ? selectable(!!selected, run, 'radioButton')
            : clickable(run)
      }
      trailing={
        loading ? (
          <CircularProgressIndicator modifiers={[size(24, 24)]} />
        ) : choice ? (
          // The row takes the tap and reads the state to TalkBack.
          <RadioButton selected={!!selected} />
        ) : null
      }
    />
  );
};

export const FormChoiceButton: React.FC<FormChoiceButtonProps> = ({
  sheet,
  ...row
}) => <FormButton {...row} onPress={() => showChoices(sheet)} />;

/** A file that opens on tap. */
export const FormFile: React.FC<FormFileProps> = ({
  onPress,
  struck,
  disabled,
  ...row
}) => {
  const theme = useMaterialTheme();
  const colors = useMaterialColors();
  return (
    <FormRow
      {...row}
      struck={struck}
      titleColor={
        disabled
          ? theme.colors.onSurfaceDisabled
          : struck
            ? colors.onSurfaceVariant
            : undefined
      }
      action={disabled ? undefined : clickable(onPress)}
    />
  );
};

/**
 * Text the user writes: a filled field in the row's color and shape, without
 * the underline, so it reads as a row of the section.
 */
export const FormTextField: React.FC<FormTextFieldProps> = props => {
  const { placeholder, label, multiline, plain, disabled, testID, position } =
    props;
  const colors = useMaterialColors();
  const text = useNativeState(props.value);
  useFieldText(text, props);
  return (
    <TextField
      value={text}
      enabled={!disabled}
      singleLine={!multiline}
      minLines={multiline ? 6 : 1}
      keyboardOptions={
        plain
          ? { capitalization: 'none', autoCorrectEnabled: false }
          : { capitalization: 'sentences' }
      }
      colors={{
        focusedContainerColor: colors.surfaceContainer,
        unfocusedContainerColor: colors.surfaceContainer,
        disabledContainerColor: colors.surfaceContainer,
        focusedIndicatorColor: 'transparent',
        unfocusedIndicatorColor: 'transparent',
        disabledIndicatorColor: 'transparent',
      }}
      modifiers={[
        fillMaxWidth(),
        getRowShape(position),
        ...withTestID(testID),
        ...(label ? [semantics({ contentDescription: label })] : []),
      ]}
    >
      {placeholder ? (
        <TextField.Placeholder>
          <Text>{placeholder}</Text>
        </TextField.Placeholder>
      ) : null}
    </TextField>
  );
};

export const FormToggle: React.FC<FormToggleProps> = ({
  value,
  onValueChange,
  disabled,
  loading,
  ...row
}) => (
  <FormRow
    {...row}
    action={
      loading
        ? undefined
        : toggleable(
            value,
            () => {
              // The Compose switch plays none of its own.
              playHaptic(value ? 'toggleOff' : 'toggleOn');
              onValueChange(!value);
            },
            {
              role: 'switch',
              enabled: !disabled,
            },
          )
    }
    trailing={
      loading ? (
        <CircularProgressIndicator modifiers={[size(24, 24)]} />
      ) : (
        // No onCheckedChange: the row handles the tap and accessibility.
        <Switch value={value} enabled={!disabled} />
      )
    }
  />
);

const { fontSize, lineHeight, letterSpacing } = textStyles.body;
const numberText = { fontSize, lineHeight, letterSpacing };

export const FormNumberField: React.FC<FormNumberFieldProps> = ({
  value,
  onValueChange,
  ...row
}) => {
  const text = useNativeState(String(value));
  const field = useRef<TextFieldRef>(null);
  const reportFocus = useNumberFieldFocus();
  const finish = useNumberDraft(text, value, onValueChange);
  // Letting go of the focus also puts the keyboard away.
  const release = () => {
    void field.current?.blur();
  };
  return (
    <FormRow
      {...row}
      trailing={
        <OutlinedTextField
          ref={field}
          value={text}
          singleLine
          // The keyboard's ✓ key, as Done in the header.
          keyboardOptions={{ keyboardType: 'number', imeAction: 'done' }}
          keyboardActions={{ onDone: release }}
          onFocusChanged={focused => {
            reportFocus?.(focused ? release : null);
            if (!focused) {
              finish();
            }
          }}
          // The body size: in the row's trailing slot, the field would take
          // the slot's caption-sized text.
          textStyle={{ ...numberText, textAlign: 'right' }}
          modifiers={[width(96)]}
        />
      }
    />
  );
};

/** Text over several lines, filling the row. */
export const FormParagraph: React.FC<FormParagraphProps> = ({
  text,
  headline,
  testID,
  position,
}) => {
  return (
    <SectionItem position={position} testID={testID}>
      <ListItem.HeadlineContent>
        <Text style={{ typography: headline ? 'titleMedium' : 'bodyLarge' }}>
          {text}
        </Text>
      </ListItem.HeadlineContent>
    </SectionItem>
  );
};

/** What a section says when it has nothing to show. */
export const FormEmpty: React.FC<FormEmptyProps> = ({ text, position }) => {
  const colors = useMaterialColors();
  return (
    <SectionItem position={position}>
      <ListItem.HeadlineContent>
        <Text color={colors.onSurfaceVariant}>{text}</Text>
      </ListItem.HeadlineContent>
    </SectionItem>
  );
};

/** The title of a detail page. */
export const FormTitle: React.FC<FormTitleProps> = ({
  title,
  subtitle,
  testID,
  position,
}) => {
  const colors = useMaterialColors();
  return (
    // The heading goes on the row, which TalkBack reads as one node with the
    // subtitle.
    <SectionItem position={position} testID={testID} heading>
      <ListItem.HeadlineContent>
        <Text style={{ typography: 'headlineSmall' }}>{title}</Text>
      </ListItem.HeadlineContent>
      {subtitle ? (
        <ListItem.SupportingContent>
          <Text color={colors.onSurfaceVariant}>{subtitle}</Text>
        </ListItem.SupportingContent>
      ) : null}
    </SectionItem>
  );
};

/**
 * A React Native view in the row, as wide as the row and as tall as itself.
 * The view stays mounted under the spinner while it loads.
 */
export const FormView: React.FC<FormViewProps> = ({
  children,
  loading,
  position,
}) => {
  const colors = useMaterialColors();
  return (
    <Column
      horizontalAlignment="center"
      modifiers={[
        fillMaxWidth(),
        getRowShape(position),
        background(colors.surfaceContainer),
        padding(16, 12, 16, 12),
      ]}
    >
      {loading ? (
        <CircularProgressIndicator modifiers={[size(32, 32)]} />
      ) : null}
      <RNHostView
        matchContents={{ vertical: true }}
        modifiers={[fillMaxWidth()]}
      >
        {children}
      </RNHostView>
    </Column>
  );
};

/** The account at the top of Settings. */
export const FormProfile: React.FC<FormProfileProps> = ({
  name,
  detail,
  position,
}) => {
  const theme = useMaterialTheme();
  return (
    <SectionItem position={position}>
      <ListItem.HeadlineContent>
        <Text style={{ typography: 'titleLarge' }}>{name}</Text>
      </ListItem.HeadlineContent>
      {detail ? (
        <ListItem.SupportingContent>
          <Text>{detail}</Text>
        </ListItem.SupportingContent>
      ) : null}
      <ListItem.LeadingContent>
        <RNHostView matchContents>
          <SystemIcon
            testID="icon-account"
            name="account"
            size={56}
            color={theme.colors.primary}
          />
        </RNHostView>
      </ListItem.LeadingContent>
    </SectionItem>
  );
};

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
});
