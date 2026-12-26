import { act, fireEvent, render, screen } from '@testing-library/react';
import BrowserToolbar from 'components/BrowserToolbar';
import CardMenu from 'components/CardMenu';
import ContainedButton from 'components/ContainedButton';
import DateRangePicker from 'components/DateRangePicker';
import Divider from 'components/Divider';
import HeaderSearch from 'components/HeaderSearch';
import HeaderTitle from 'components/HeaderTitle';
import IconButton from 'components/IconButton';
import LoginFields from 'components/LoginFields';
import ProgressBar from 'components/ProgressBar';
import ScopeChips from 'components/ScopeChips';
import SegmentedTabs from 'components/SegmentedTabs';
import SelectionMark from 'components/SelectionMark';
import Spinner from 'components/Spinner';
import Switch from 'components/Switch';
import SystemIcon from 'components/SystemIcon';
import TextButton from 'components/TextButton';
// tsc reads the iOS file for 'components/ThemedHost'; Jest picks this one.
import ThemedHost from 'components/ThemedHost.web';
import { Toast, toast } from 'components/Toast';
import FluentRoot from 'web/FluentRoot';

// One file for the Electron app's small controls: each is a thin Fluent UI
// component, so the tests check what reaches it and what comes back.

const renderFluent = (children: React.ReactNode) =>
  render(<FluentRoot>{children}</FluentRoot>);

it('presses text and contained buttons unless disabled', () => {
  const onPress = jest.fn();
  renderFluent(
    <>
      <TextButton onPress={onPress} testID="text" bold size="small">
        Open
      </TextButton>
      <TextButton onPress={onPress} testID="struck" struck fill>
        old.pdf
      </TextButton>
      <TextButton onPress={onPress} testID="off" disabled size="large">
        Off
      </TextButton>
      <ContainedButton label="Go" onPress={onPress} testID="go" size="large" />
      <ContainedButton label="No" onPress={onPress} testID="no" disabled />
    </>,
  );
  for (const id of ['text', 'struck', 'off', 'go', 'no']) {
    fireEvent.click(screen.getByTestId(id));
  }
  expect(onPress).toHaveBeenCalledTimes(3);
});

it('shows a tiny spinner as a loading contained button icon, disabled', () => {
  const onPress = jest.fn();
  renderFluent(
    <ContainedButton
      label="Logging in…"
      onPress={onPress}
      testID="busy"
      loading
    />,
  );
  const button = screen.getByTestId('busy') as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(button.textContent).toBe('Logging in…');
  expect(screen.getByRole('progressbar')).toBeTruthy();
  fireEvent.click(button);
  expect(onPress).not.toHaveBeenCalled();
});

it('labels an icon button, with its badge and toggled state', () => {
  const onPress = jest.fn();
  renderFluent(
    <>
      <IconButton
        icon="refresh"
        accessibilityLabel="Refresh"
        onPress={onPress}
        badge
      />
      <IconButton icon="select" accessibilityLabel="Select" pressed />
      <IconButton icon="reorder" accessibilityLabel="Reorder" pressed={false} />
      <IconButton icon="search" disabled onPress={onPress} testID="bare" />
    </>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Refresh, New' }));
  expect(onPress).toHaveBeenCalledTimes(1);
  // A mode's button says whether it's on; other buttons aren't toggles.
  const pressed = (name: string) =>
    screen.getByRole('button', { name }).getAttribute('aria-pressed');
  expect(pressed('Select')).toBe('true');
  expect(pressed('Reorder')).toBe('false');
  expect(pressed('Refresh, New')).toBeNull();
  fireEvent.click(screen.getByTestId('bare'));
  expect(onPress).toHaveBeenCalledTimes(1);
});

it("shows the web page's buttons as a command bar below it", () => {
  const onBack = jest.fn();
  const onReload = jest.fn();
  renderFluent(
    <BrowserToolbar
      canGoBack
      canGoForward={false}
      loading={false}
      onBack={onBack}
      onForward={jest.fn()}
      onReload={onReload}
      onOpenInBrowser={jest.fn()}
    />,
  );
  const bar = screen.getByRole('toolbar');
  expect(
    [...bar.querySelectorAll('button')].map(b => [
      b.getAttribute('data-testid'),
      b.disabled,
    ]),
  ).toEqual([
    ['courseXBack', false],
    ['courseXForward', true],
    ['courseXReload', false],
    ['courseXOpen', false],
  ]);
  // Opening the page elsewhere sits apart, at the bar's end.
  const pushedToEnd = (element: Element | null): boolean =>
    !!element &&
    // jsdom reads a start margin as a left one
    (getComputedStyle(element).marginLeft === 'auto' ||
      pushedToEnd(element.parentElement));
  expect(pushedToEnd(screen.getByTestId('courseXOpen'))).toBe(true);
  expect(pushedToEnd(screen.getByTestId('courseXReload'))).toBe(false);
  fireEvent.click(screen.getByTestId('courseXBack'));
  fireEvent.click(screen.getByTestId('courseXReload'));
  expect(onBack).toHaveBeenCalledTimes(1);
  expect(onReload).toHaveBeenCalledTimes(1);
});

it('flips a switch and shows a selection mark', () => {
  const onValueChange = jest.fn();
  renderFluent(
    <>
      <Switch
        value
        onValueChange={onValueChange}
        accessibilityLabel="Graduate"
      />
      <SelectionMark checked />
      <SelectionMark checked={false} />
    </>,
  );
  fireEvent.click(screen.getByRole('switch', { name: 'Graduate' }));
  expect(onValueChange).toHaveBeenCalledWith(false);
  expect(screen.getByTestId('icon-selected')).toBeTruthy();
  expect(screen.getByTestId('icon-unselected')).toBeTruthy();
});

it('selects tabs and scopes', () => {
  const onSelect = jest.fn();
  renderFluent(
    <>
      <SegmentedTabs
        titles={['Notices', 'Files']}
        selectedIndex={0}
        onSelect={onSelect}
        accessibilityLabel="Course"
      />
      <ScopeChips
        titles={['All', 'Mine']}
        selectedIndex={1}
        onSelect={onSelect}
      />
    </>,
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Files' }));
  expect(onSelect).toHaveBeenLastCalledWith(1);
  const all = screen.getByRole('button', { name: 'All' });
  const mine = screen.getByRole('button', { name: 'Mine' });
  expect(mine.getAttribute('aria-pressed')).toBe('true');
  expect(all.getAttribute('aria-pressed')).toBe('false');
  expect(screen.queryByRole('radio')).toBeNull();
  fireEvent.click(all);
  expect(onSelect).toHaveBeenLastCalledWith(0);
});

it('shows progress, a spinner with its percentage, and dividers', () => {
  renderFluent(
    <>
      <ProgressBar progress={1.5} accessibilityLabel="Uploading" />
      <Spinner progress={0.42} />
      <Spinner />
      <Divider />
      <Divider vertical />
      <ThemedHost matchContents testID="host" />
      <CardMenu visible actions={[]} onAction={() => {}} onDismiss={() => {}} />
    </>,
  );
  // Fluent's spinners are progress bars too
  expect(
    screen.getAllByRole('progressbar')[0].getAttribute('aria-valuenow'),
  ).toBe('1');
  expect(screen.getByText('42%')).toBeTruthy();
  // Every bar is named for screen readers: by its label, or as loading.
  expect(screen.getByRole('progressbar', { name: 'Uploading' })).toBeTruthy();
  expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeTruthy();
  expect(screen.getAllByRole('separator')).toHaveLength(2);
  expect(screen.getByTestId('host')).toBeTruthy();
});

it('draws an icon in its color, filled where it has a variant', () => {
  const { container } = renderFluent(
    <>
      <SystemIcon name="notices" color="rgb(1, 2, 3)" filled testID="icon" />
      <SystemIcon name="attachment" color="red" size={12} />
    </>,
  );
  expect(screen.getByTestId('icon')).toBeTruthy();
  expect(container.querySelectorAll('svg')).toHaveLength(2);
});

it('has no heading for a detail pane with nothing open', () => {
  renderFluent(<HeaderTitle title="" />);
  expect(screen.queryByRole('heading')).toBeNull();
});

it('titles a header and searches from it', () => {
  const onChangeText = jest.fn();
  renderFluent(
    <>
      <HeaderTitle title="Notices" subtitle="Unread" />
      <HeaderSearch
        defaultValue="hw"
        placeholder="Search"
        onChangeText={onChangeText}
      />
    </>,
  );
  // The page's heading, above its sections' level 2.
  expect(
    screen.getByRole('heading', { name: 'Notices', level: 1 }),
  ).toBeTruthy();
  expect(screen.getByText('Unread')).toBeTruthy();
  const box = screen.getByRole('searchbox', { name: 'Search' });
  expect((box as HTMLInputElement).value).toBe('hw');
  fireEvent.change(box, { target: { value: 'lab' } });
  expect(onChangeText).toHaveBeenCalledWith('lab');
});

it('takes the account and password, moving on with Return', () => {
  const onUsernameChange = jest.fn();
  const onPasswordChange = jest.fn();
  const onSubmit = jest.fn();
  renderFluent(
    <LoginFields
      username=""
      password=""
      onUsernameChange={onUsernameChange}
      onPasswordChange={onPasswordChange}
      onSubmit={onSubmit}
      usernameLabel="Account"
      passwordLabel="Password"
    />,
  );
  const username = screen.getByLabelText('Account');
  const password = screen.getByLabelText('Password');
  fireEvent.change(username, { target: { value: ' me ' } });
  expect(onUsernameChange).toHaveBeenCalledWith('me');
  fireEvent.keyDown(username, { key: 'Enter' });
  expect(document.activeElement).toBe(password);
  fireEvent.change(password, { target: { value: 'pw ' } });
  expect(onPasswordChange).toHaveBeenCalledWith('pw');
  fireEvent.keyDown(password, { key: 'Enter' });
  expect(onSubmit).toHaveBeenCalled();
});

it('disables both login fields when asked', () => {
  renderFluent(
    <LoginFields
      username="a"
      password="b"
      onUsernameChange={() => {}}
      onPasswordChange={() => {}}
      onSubmit={() => {}}
      usernameLabel="Account"
      passwordLabel="Password"
      disabled
    />,
  );
  expect((screen.getByLabelText('Account') as HTMLInputElement).disabled).toBe(
    true,
  );
  expect((screen.getByLabelText('Password') as HTMLInputElement).disabled).toBe(
    true,
  );
});

describe('DateRangePicker', () => {
  const props = {
    title: 'Export',
    startLabel: 'From',
    endLabel: 'To',
    saveLabel: 'Save',
    cancelLabel: 'Cancel',
    startDate: new Date(2026, 10, 2),
    endDate: new Date(2026, 10, 9),
  };

  const value = (label: string) =>
    (screen.getByLabelText(label) as HTMLInputElement).value;
  const type = (label: string, typed: string) =>
    fireEvent.change(screen.getByLabelText(label), {
      target: { value: typed },
    });
  const save = () => screen.getByRole('button', { name: 'Save' });

  it('keeps the end on or after the start, and saves the range', () => {
    const onConfirm = jest.fn();
    renderFluent(
      <DateRangePicker
        {...props}
        visible
        onConfirm={onConfirm}
        onDismiss={() => {}}
      />,
    );
    type('From', '2026-11-20');
    expect(value('To')).toBe('2026-11-20');
    // Before the start, or cleared: shown as typed, and not saved.
    type('To', '2026-11-01');
    expect(value('To')).toBe('2026-11-01');
    expect(screen.getByLabelText('To').getAttribute('aria-invalid')).toBe(
      'true',
    );
    expect(save()).toHaveProperty('disabled', true);
    type('To', '');
    expect(save()).toHaveProperty('disabled', true);
    type('To', '2026-11-25');
    type('From', '');
    expect(save()).toHaveProperty('disabled', true);
    fireEvent.click(save());
    expect(onConfirm).not.toHaveBeenCalled();
    type('From', '2026-11-20');
    expect(screen.getByLabelText('To').getAttribute('aria-invalid')).toBeNull();
    fireEvent.click(save());
    expect(onConfirm).toHaveBeenCalledWith({
      startDate: new Date(2026, 10, 20),
      endDate: new Date(2026, 10, 25),
    });
  });

  it('takes a date typed digit by digit, through the dates on the way', () => {
    const onConfirm = jest.fn();
    renderFluent(
      <DateRangePicker
        {...props}
        visible
        onConfirm={onConfirm}
        onDismiss={() => {}}
      />,
    );
    // 2027 typed over the end's year, as Chromium's date box reports it;
    // the first three are before the start.
    for (const year of ['0002', '0020', '0202', '2027']) {
      type('To', `${year}-11-09`);
      expect(value('To')).toBe(`${year}-11-09`);
    }
    // The start's year the same way: a year of 2 is the year 2, not 1902,
    // and the end only moves once the start passes it.
    for (const year of ['0002', '0020', '0202', '2028']) {
      type('From', `${year}-11-02`);
      expect(value('From')).toBe(`${year}-11-02`);
      expect(value('To')).toBe(year === '2028' ? '2028-11-02' : '2027-11-09');
    }
    type('From', '0002-11-02');
    fireEvent.click(save());
    const early = new Date(2000, 10, 2);
    early.setFullYear(2);
    expect(onConfirm).toHaveBeenCalledWith({
      startDate: early,
      endDate: new Date(2028, 10, 2),
    });
  });

  it('closes on Cancel and Escape, and shows nothing while hidden', () => {
    const onDismiss = jest.fn();
    const { rerender } = renderFluent(
      <DateRangePicker
        {...props}
        visible
        onConfirm={() => {}}
        onDismiss={onDismiss}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onDismiss).toHaveBeenCalledTimes(2);
    rerender(
      <FluentRoot>
        <DateRangePicker
          {...props}
          startDate={undefined}
          endDate={undefined}
          visible={false}
          onConfirm={() => {}}
          onDismiss={onDismiss}
        />
      </FluentRoot>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

it('shows a toast in a status region that stays, until it times out, and hides it on an empty one', () => {
  jest.useFakeTimers();
  renderFluent(<Toast />);
  // There before the first toast, so screen readers announce what comes in.
  const region = screen.getByRole('status');
  expect(region.getAttribute('aria-live')).toBe('polite');
  expect(region.textContent).toBe('');
  act(() => toast('Saved', 'success'));
  expect(screen.getByRole('status')).toBe(region);
  expect(region.textContent).toBe('Saved');
  act(() => {
    jest.advanceTimersByTime(3000);
  });
  expect(screen.queryByTestId('toast')).toBeNull();
  expect(region.textContent).toBe('');
  act(() => toast('Plain', 'none', { duration: 100 }));
  expect(screen.getByText('Plain')).toBeTruthy();
  act(() => toast('', 'none'));
  expect(screen.queryByTestId('toast')).toBeNull();
});

it('draws the other states of the small controls', () => {
  jest.useFakeTimers();
  const onSubmit = jest.fn();
  renderFluent(
    <>
      <HeaderTitle title="Plain" />
      <IconButton icon="close" />
      <LoginFields
        username="a"
        password="b"
        onUsernameChange={() => {}}
        onPasswordChange={() => {}}
        onSubmit={onSubmit}
        usernameLabel="Account"
        passwordLabel="Password"
      />
      <Toast />
    </>,
  );
  fireEvent.keyDown(screen.getByLabelText('Account'), { key: 'a' });
  fireEvent.keyDown(screen.getByLabelText('Password'), { key: 'b' });
  expect(onSubmit).not.toHaveBeenCalled();
  act(() => toast("Couldn't save", 'error'));
  expect(screen.getByRole('status')).toBeTruthy();
  act(() => toast('Careful', 'warning'));
  expect(screen.getByText('Careful')).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Plain' })).toBeTruthy();
  // A toast outlives the components that show it.
  act(() => toast('', 'none'));
});

it('starts a date range today when it has none', () => {
  const onConfirm = jest.fn();
  renderFluent(
    <DateRangePicker
      visible
      title="Range"
      startLabel="From"
      endLabel="To"
      saveLabel="Save"
      cancelLabel="Cancel"
      onConfirm={onConfirm}
      onDismiss={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  const { startDate, endDate } = onConfirm.mock.calls[0][0];
  expect(startDate).toEqual(endDate);
});

it("shows the app's icon as its logo", () => {
  const Logo = require('components/Logo').default;
  renderFluent(<Logo iosSize={96} />);
  expect(document.querySelector('img')).toBeTruthy();
});
