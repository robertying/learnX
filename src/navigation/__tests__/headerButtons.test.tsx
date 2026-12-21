import { fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { buildHeaderButtons } from 'navigation/headerButtons';

const onPress = jest.fn();

describe('buildHeaderButtons', () => {
  const options = buildHeaderButtons('right', [
    { id: 'share', label: 'Share', icon: 'share', onPress, disabled: true },
    false,
    {
      id: 'refresh',
      label: 'Refresh',
      icon: 'refresh',
      sfSymbol: 'arrow.trianglehead.2.clockwise.rotate.90',
      onPress,
    },
    { id: 'more', label: 'More', icon: 'info', onPress, nativeItem: false },
    { id: 'menu', element: <Text>Menu</Text> },
    {
      id: 'settings',
      label: 'Settings',
      icon: 'settings',
      onPress,
      badge: true,
    },
  ]);

  it('describes each button as a native item', () => {
    expect(options.unstable_headerRightItems!({} as never)).toEqual([
      {
        type: 'button',
        identifier: 'share',
        label: 'Share',
        icon: { type: 'sfSymbol', name: 'square.and.arrow.up' },
        onPress,
        disabled: true,
        badge: undefined,
      },
      expect.objectContaining({
        identifier: 'refresh',
        icon: {
          type: 'sfSymbol',
          name: 'arrow.trianglehead.2.clockwise.rotate.90',
        },
      }),
      expect.objectContaining({
        identifier: 'settings',
        badge: { value: '' },
      }),
    ]);
  });

  it('draws every button and element in the same order', async () => {
    const HeaderRight = options.headerRight as () => React.ReactElement;
    await render(<HeaderRight />);
    const labels = screen
      .getAllByText(/Share|Refresh|More|Menu|Settings/)
      .map(node => node.props.children);
    expect(labels).toEqual([
      'Share',
      'Refresh',
      'More',
      'Menu',
      expect.stringMatching(/^Settings/),
    ]);
  });

  it('draws a left side, a button that is on, and skips an entry without an element', async () => {
    const left = buildHeaderButtons('left', [
      {
        id: 'close',
        label: 'Close',
        icon: 'close',
        onPress,
        pressed: true,
      },
      { id: 'nothing' },
    ]);
    expect(left.headerRight).toBeUndefined();
    expect(left.unstable_headerLeftItems!({} as never)).toEqual([
      expect.objectContaining({ identifier: 'close', selected: true }),
    ]);
    const HeaderLeft = left.headerLeft as () => React.ReactElement;
    await render(<HeaderLeft />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByText('Close')).toBeTruthy();
  });

  it('draws a text button where the header draws its own, and an icon as a native item', async () => {
    const submit = buildHeaderButtons('right', [
      {
        id: 'submit',
        label: 'Submit',
        icon: 'upload',
        text: true,
        onPress,
        testID: 'submit',
      },
    ]);
    expect(submit.unstable_headerRightItems!({} as never)).toEqual([
      expect.objectContaining({
        identifier: 'submit',
        icon: { type: 'sfSymbol', name: expect.any(String) },
      }),
    ]);
    const HeaderRight = submit.headerRight as () => React.ReactElement;
    await render(<HeaderRight />);
    await fireEvent.press(screen.getByTestId('submit'));
    expect(screen.getByText('Submit')).toBeTruthy();
    expect(onPress).toHaveBeenCalled();
  });
});
