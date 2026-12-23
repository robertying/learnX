import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { useState } from 'react';
import { Appearance, Keyboard, StyleSheet, Text, View } from 'react-native';
import { NavigationContext } from '@react-navigation/native';
import { showChoices } from 'components/choiceSheet';
import { playHaptic } from 'services/haptics';
import {
  Form,
  FormButton,
  FormChoiceButton,
  FormEmpty,
  FormFile,
  FormLink,
  FormNumberField,
  FormParagraph,
  FormProfile,
  FormView,
  FormSection,
  FormText,
  FormTextField,
  FormTitle,
  FormToggle,
} from 'components/Form';
import { setFontScale } from 'test-utils/fontScale';

jest.mock('components/choiceSheet', () => ({ showChoices: jest.fn() }));
jest.mock('services/haptics', () => ({ playHaptic: jest.fn() }));

let addListener: jest.SpiedFunction<typeof Keyboard.addListener>;
beforeEach(() => {
  addListener = jest.spyOn(Keyboard, 'addListener');
});
/** Sends a keyboard event to every listener the Form added. */
const keyboardEvent = (name: string, event?: object) =>
  addListener.mock.calls
    .filter(([added]) => added === name)
    .forEach(([, listener]) => (listener as (event?: object) => void)(event));

describe('Form (Android)', () => {
  it('asks from a row with a dialog', async () => {
    const sheet = { title: '物理', choices: [] };
    await render(
      <Form>
        <FormSection>
          <FormChoiceButton title="物理" sheet={sheet} />
        </FormSection>
      </Form>,
    );
    await userEvent.press(screen.getByText('物理'));
    expect(showChoices).toHaveBeenCalledWith(sheet);
  });

  it('opens a page from a link row, with its new-item badge', async () => {
    const onPress = jest.fn();
    await render(
      <Form>
        <FormSection title="Content" footer="Pick the semester to show">
          <FormLink
            title="Semester"
            icon="calendar"
            badge
            onPress={onPress}
            testID="semester"
          />
        </FormSection>
      </Form>,
    );
    // TalkBack reads a section's title as a heading.
    expect(screen.getByRole('header', { name: 'Content' })).toBeTruthy();
    expect(screen.getByText('Pick the semester to show')).toBeTruthy();
    expect(screen.getByTestId('icon-calendar')).toBeTruthy();
    expect(screen.getByTestId('badge')).toBeTruthy();
    // TalkBack reads the badge with the title
    expect(screen.getByLabelText('Semester, New')).toBeTruthy();
    await userEvent.setup().press(screen.getByTestId('semester'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('shows an overline above the title and its subtitle', async () => {
    await render(
      <Form>
        <FormSection>
          <FormText
            overline="Now · Ends in an hour"
            title="Linear Algebra"
            subtitle="09:50–11:25"
            progress={0.5}
          />
          <FormLink overline="Next" title="Physics" onPress={jest.fn()} />
        </FormSection>
      </Form>,
    );
    expect(screen.getByText('Now · Ends in an hour')).toBeOnTheScreen();
    expect(screen.getByText('Linear Algebra')).toBeOnTheScreen();
    expect(screen.getByText('09:50–11:25')).toBeOnTheScreen();
    expect(screen.getByText('Next')).toBeOnTheScreen();
    expect(screen.getByText('Physics')).toBeOnTheScreen();
  });

  it('makes the whole toggle row the switch', async () => {
    const onValueChange = jest.fn();
    await render(
      <FormSection>
        <FormToggle
          title="Notifications"
          value={false}
          onValueChange={onValueChange}
          testID="notifications"
        />
      </FormSection>,
    );
    const row = screen.getByTestId('notifications');
    expect(row.props.accessibilityRole).toBe('switch');
    await userEvent.setup().press(row);
    expect(onValueChange).toHaveBeenCalledWith(true);
    // The Compose switch is silent, so the row plays Android's toggle haptic.
    expect(playHaptic).toHaveBeenCalledWith('toggleOn');
  });

  it('plays the off haptic when a switch turns off', async () => {
    await render(
      <FormSection>
        <FormToggle
          title="Notifications"
          value
          onValueChange={jest.fn()}
          testID="notifications"
        />
      </FormSection>,
    );
    await userEvent.setup().press(screen.getByTestId('notifications'));
    expect(playHaptic).toHaveBeenCalledWith('toggleOff');
  });

  it('marks the chosen row of a list as a selected radio button', async () => {
    const onPress = jest.fn();
    await render(
      <FormSection>
        <FormButton title="English" selected onPress={onPress} testID="en" />
        <FormButton
          title="中文" // oxlint-disable-line learnx/no-han-outside-translations -- test data
          selected={false}
          onPress={onPress}
          testID="zh"
        />
      </FormSection>,
    );
    expect(screen.getByTestId('en').props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.getByTestId('zh').props.accessibilityState).toMatchObject({
      selected: false,
    });
    await userEvent.setup().press(screen.getByTestId('zh'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('shows the link whose page is open beside the Form as selected', async () => {
    const onPress = jest.fn();
    await render(
      <FormSection>
        <FormLink title="Notifications" opened onPress={onPress} testID="on" />
        <FormLink title="Downloads" onPress={jest.fn()} testID="off" />
      </FormSection>,
    );
    expect(screen.getByTestId('on').props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(
      screen.getByTestId('off').props.accessibilityState?.selected,
    ).toBeFalsy();
    await userEvent.setup().press(screen.getByTestId('on'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("doesn't run a loading or disabled button", async () => {
    const onPress = jest.fn();
    await render(
      <FormSection>
        <FormButton title="Log out" loading onPress={onPress} testID="out" />
        <FormButton title="Sync" disabled onPress={onPress} testID="sync" />
      </FormSection>,
    );
    expect(screen.getByTestId('progress')).toBeTruthy();
    await userEvent.setup().press(screen.getByTestId('out'));
    await userEvent.setup().press(screen.getByText('Sync'));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('puts a button at the end of a text row', async () => {
    const onPress = jest.fn();
    await render(
      <FormSection>
        <FormText
          title="Couldn't log in"
          subtitle="updated 5 minutes ago"
          action={{ title: 'Log In', onPress, testID: 'log-in' }}
        />
      </FormSection>,
    );
    expect(screen.getByText("Couldn't log in")).toBeTruthy();
    await userEvent.setup().press(screen.getByTestId('log-in'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('shows a detail, the title of a page and its subtitle', async () => {
    await render(
      <FormSection>
        <FormTitle title="Problem set 3" subtitle="Calculus" />
        <FormText title="Grade" detail="A" detailTint="accent" />
      </FormSection>,
    );
    // The title's row is the heading, read with its subtitle as one node.
    expect(
      screen.getByRole('header', { name: 'Problem set 3 Calculus' }),
    ).toBeTruthy();
    expect(screen.getByText('Calculus')).toBeTruthy();
    expect(screen.getByText('Grade')).toBeTruthy();
    expect(screen.getByText('A')).toBeTruthy();
  });

  it('keeps a text field and its value in step', async () => {
    const Field = () => {
      const [value, setValue] = useState('');
      return (
        <>
          <FormSection>
            <FormTextField
              value={value}
              onChangeText={setValue}
              placeholder="Notes"
              testID="notes"
            />
          </FormSection>
          <FormText title={`typed: ${value}`} />
        </>
      );
    };
    await render(<Field />);
    await userEvent.setup().type(screen.getByTestId('notes'), 'hi');
    expect(await screen.findByText('typed: hi')).toBeTruthy();
  });

  it('refreshes on a pull, showing the indicator until it settles', async () => {
    let finish = () => {};
    const onRefresh = jest.fn(
      () => new Promise<void>(resolve => (finish = resolve)),
    );
    await render(
      <Form onRefresh={onRefresh} testID="form">
        <FormSection>
          <FormText title="Row" />
        </FormSection>
      </Form>,
    );
    const box = screen.getByTestId('pull-to-refresh');
    expect(box.props.accessibilityState.busy).toBe(false);
    // Not awaited: the refresh is still running.
    await act(async () => {
      void box.props.onRefresh();
    });
    expect(onRefresh).toHaveBeenCalled();
    expect(box.props.accessibilityState.busy).toBe(true);
    await act(async () => finish());
    expect(box.props.accessibilityState.busy).toBe(false);
  });

  it('shows a bar under a row in progress', async () => {
    await render(
      <FormSection>
        <FormText title="Downloading" progress={0.4} />
      </FormSection>,
    );
    expect(
      screen
        .getAllByTestId('progress')
        .map(bar => bar.props.accessibilityValue.now),
    ).toEqual([40]);
  });

  it('opens a file unless it is disabled', async () => {
    const open = jest.fn();
    const user = userEvent.setup();
    await render(
      <FormSection>
        <FormFile title="slides.pdf" onPress={open} testID="file" />
        <FormFile title="old.pdf" onPress={open} disabled testID="disabled" />
      </FormSection>,
    );
    await user.press(screen.getByTestId('disabled'));
    expect(open).not.toHaveBeenCalled();
    await user.press(screen.getByTestId('file'));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('takes only positive whole numbers in a number field', async () => {
    const onValueChange = jest.fn();
    await render(
      <FormSection>
        <FormNumberField
          title="Minutes before"
          value={60}
          onValueChange={onValueChange}
        />
      </FormSection>,
    );
    const field = screen.getByDisplayValue('60');
    await fireEvent.changeText(field, '0');
    await fireEvent(field, 'blur');
    expect(onValueChange).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('60')).toBeTruthy();
    await fireEvent.changeText(field, '30');
    expect(onValueChange).not.toHaveBeenCalled();
    await fireEvent(field, 'blur');
    expect(onValueChange.mock.calls).toEqual([[30]]);
  });

  it('shows Done in the header while a number is typed, and lets go of the field with it or the keyboard', async () => {
    const navigation = { setOptions: jest.fn() };
    await render(
      <NavigationContext.Provider value={navigation as never}>
        <Form>
          <FormSection>
            <FormNumberField
              title="Minutes"
              value={15}
              onValueChange={jest.fn()}
            />
          </FormSection>
        </Form>
      </NavigationContext.Provider>,
    );
    // The buttons the header shows on the right.
    const headerButtons = (): { props: { onPress: () => void } }[] =>
      navigation.setOptions.mock.calls
        .map(([options]) => options)
        .findLast(options => 'headerRight' in options)
        ?.headerRight().props.children ?? [];
    const field = screen.getByDisplayValue('15');
    expect(headerButtons()).toHaveLength(0);

    // Done in the header lets go of the field, which puts the keyboard away.
    await fireEvent(field, 'focus');
    expect(headerButtons()).toHaveLength(1);
    await act(() => headerButtons()[0].props.onPress());
    expect(field.props.blur).toHaveBeenCalled();
    expect(headerButtons()).toHaveLength(0);

    // So does the keyboard's ✓ key.
    await fireEvent(field, 'focus');
    await fireEvent(field, 'submitEditing');
    expect(field.props.blur).toHaveBeenCalledTimes(2);
    expect(headerButtons()).toHaveLength(0);

    // And Back putting the keyboard away.
    await fireEvent(field, 'focus');
    await act(() => keyboardEvent('keyboardDidHide'));
    expect(field.props.blur).toHaveBeenCalledTimes(3);
    expect(headerButtons()).toHaveLength(0);
  });

  it('ends above the keyboard, by as much of it as covers the form', async () => {
    jest
      .spyOn(View.prototype, 'measureInWindow')
      .mockImplementation(callback =>
        (callback as (...frame: number[]) => void)(0, 100, 400, 700),
      );
    await render(
      <Form>
        <FormSection>
          <FormText title="Row" />
        </FormSection>
      </Form>,
    );
    // The Form's outermost view.
    const padding = () =>
      StyleSheet.flatten(
        (screen.toJSON() as { props: { style?: unknown } }).props
          .style as never,
      ).paddingBottom;
    // The form ends at 800; the keyboard starts at 600.
    await act(() =>
      keyboardEvent('keyboardDidShow', { endCoordinates: { screenY: 600 } }),
    );
    expect(padding()).toBe(200);
    await act(() => keyboardEvent('keyboardDidHide'));
    expect(padding()).toBe(0);

    // A switch between light and dark can close the keyboard with no
    // keyboardDidHide: the padding goes with it.
    const appearance = jest.spyOn(Appearance, 'addChangeListener');
    jest.spyOn(Keyboard, 'isVisible').mockReturnValue(false);
    await screen.rerender(
      <Form key="again">
        <FormSection>
          <FormText title="Row" />
        </FormSection>
      </Form>,
    );
    await act(() =>
      keyboardEvent('keyboardDidShow', { endCoordinates: { screenY: 600 } }),
    );
    expect(padding()).toBe(200);
    jest.useFakeTimers();
    await act(() =>
      appearance.mock.calls.forEach(([listener]) => (listener as () => void)()),
    );
    expect(padding()).toBe(0);
    await act(() => jest.advanceTimersByTime(300));
    expect(padding()).toBe(0);
  });

  it('shows paragraphs, the profile and React Native views in rows', async () => {
    await render(
      <FormSection>
        <FormProfile name="Rui" detail="2020000000" />
        <FormParagraph text="Some notes" headline />
        <FormView>
          <Text>Embedded</Text>
        </FormView>
      </FormSection>,
    );
    for (const text of ['Rui', '2020000000', 'Some notes', 'Embedded']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(screen.getByTestId('icon-account')).toBeTruthy();
  });

  it('shows a spinner over a view that is still loading, keeping it mounted', async () => {
    const view = (loading: boolean) => (
      <FormView loading={loading}>
        <Text>Embedded</Text>
      </FormView>
    );
    await render(view(true));
    expect(screen.getByTestId('progress')).toBeTruthy();
    expect(screen.getByText('Embedded')).toBeTruthy();
    await screen.rerender(view(false));
    expect(screen.queryByTestId('progress')).toBeNull();
    expect(screen.getByText('Embedded')).toBeTruthy();
  });
  const style = (text: string) =>
    StyleSheet.flatten(screen.getByText(text).props.style);

  it('grays what an empty section says', async () => {
    await render(
      <FormSection>
        <FormEmpty text="Nothing due" />
      </FormSection>,
    );
    expect(style('Nothing due').color).toBe('onSurfaceVariant');
  });

  it('tints a detail by its kind, and grays out a row that is over', async () => {
    setFontScale(1);
    await render(
      <FormSection>
        <FormText title="Grade" detail="A" detailTint="accent" />
        <FormText title="Due" detail="Tomorrow" detailTint="orange" />
        <FormLink
          title="Essay"
          detail="Today"
          detailTint="red"
          onPress={jest.fn()}
        />
        <FormText title="Size" detail="2 MB" />
        <FormText title="Submitted" subtitle="On time" detail="Mon" done />
      </FormSection>,
    );
    expect(style('A').color).toBe('primary');
    expect(screen.getByText('A').props.typography).toBe('titleLarge');
    expect(style('Tomorrow').color).not.toMatch(/^[a-zA-Z]+$/);
    expect(screen.getByText('Tomorrow').props.typography).toBe('labelLarge');
    expect(style('Today').color).not.toMatch(/^[a-zA-Z]+$/);
    expect(style('Today').color).not.toBe(style('Tomorrow').color);
    expect(style('2 MB').color).toBe('onSurfaceVariant');
    expect(screen.getByText('2 MB').props.typography).toBe('bodyMedium');
    for (const text of ['Submitted', 'On time', 'Mon']) {
      expect(style(text).color).toBe('outline');
    }
    // read out as over, with no check drawn
    expect(screen.getByLabelText('Submitted, Ended')).toBeTruthy();
    expect(screen.queryByTestId('icon-check')).toBeNull();
  });

  it("sets an item's title as a list card's, and other rows' in the list's own", async () => {
    await render(
      <FormSection>
        <FormLink item title="Essay" onPress={jest.fn()} />
        <FormText title="Schedule" />
      </FormSection>,
    );
    expect(screen.getByText('Essay').props.typography).toBe('titleMedium');
    expect(screen.getByText('Schedule').props.typography).toBeUndefined();
  });

  it('puts the detail under the subtitle at large font sizes', async () => {
    setFontScale(1.5);
    await render(
      <FormSection>
        <FormText title="Deadline" subtitle="Problem set" detail="Friday" />
        <FormText title="Grade" detail="A" />
      </FormSection>,
    );
    expect(screen.getByText('Problem set\nFriday')).toBeTruthy();
    expect(screen.getByText('A')).toBeTruthy();
  });

  it('colors a destructive button, and a disabled one over it', async () => {
    await render(
      <FormSection>
        <FormButton title="Log out" destructive onPress={jest.fn()} />
        <FormButton title="Erase" destructive disabled onPress={jest.fn()} />
        <FormButton title="Sync" onPress={jest.fn()} />
      </FormSection>,
    );
    expect(style('Log out').color).toBe('error');
    expect(style('Erase').color).toEqual(expect.any(String));
    expect(style('Erase').color).not.toBe('error');
    expect(style('Sync').color).toBeUndefined();
  });

  it('names a text field for screen readers by its label', async () => {
    await render(
      <FormSection>
        <FormTextField
          value=""
          onChangeText={jest.fn()}
          placeholder="Optional"
          label="Content"
        />
      </FormSection>,
    );
    expect(screen.getByLabelText('Content')).toBeTruthy();
  });

  it('crosses out a removed file, which still opens', async () => {
    const open = jest.fn();
    const view = await render(
      <FormSection>
        <FormFile title="old.pdf" struck onPress={open} testID="old" />
      </FormSection>,
    );
    expect(style('old.pdf')).toMatchObject({
      color: 'onSurfaceVariant',
      textDecorationLine: 'line-through',
    });
    // The line through isn't read out
    expect(
      screen.getByLabelText('old.pdf, Will be replaced or removed'),
    ).toBeTruthy();
    await userEvent.setup().press(screen.getByTestId('old'));
    expect(open).toHaveBeenCalled();
    // Kept after all: the title alone again
    await view.rerender(
      <FormSection>
        <FormFile title="old.pdf" onPress={open} testID="old" />
      </FormSection>,
    );
    expect(screen.getByLabelText('old.pdf')).toBeTruthy();
  });

  it('writes several lines, or plain text without capitals or corrections', async () => {
    await render(
      <FormSection>
        <FormTextField value="" onChangeText={jest.fn()} multiline testID="a" />
        <FormTextField value="" onChangeText={jest.fn()} plain testID="b" />
      </FormSection>,
    );
    expect(screen.getByTestId('a').props).toMatchObject({
      multiline: true,
      autoCapitalize: 'sentences',
    });
    expect(screen.getByTestId('b').props).toMatchObject({
      multiline: false,
      autoCapitalize: 'none',
      autoCorrect: false,
    });
  });

  it('shows a spinner in place of a switch that is loading', async () => {
    const onValueChange = jest.fn();
    await render(
      <FormSection>
        <FormToggle
          title="Sync"
          value
          loading
          onValueChange={onValueChange}
          testID="sync"
        />
      </FormSection>,
    );
    expect(screen.getByTestId('progress')).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
    await userEvent.setup().press(screen.getByText('Sync'));
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('leaves out what a row, title, profile or section was not given', async () => {
    await render(
      <>
        <FormSection title="Empty" />
        <FormSection>
          <FormTitle title="Untitled" />
          <FormProfile name="Rui" />
          <FormParagraph text="Body" />
          <FormLink title="Plain link" onPress={jest.fn()} />
        </FormSection>
      </>,
    );
    expect(screen.getByText('Empty')).toBeTruthy();
    expect(screen.getByText('Body').props.typography).toBe('bodyLarge');
    expect(screen.queryByTestId('badge')).toBeNull();
    expect(screen.getByText('Untitled')).toBeTruthy();
  });
});
