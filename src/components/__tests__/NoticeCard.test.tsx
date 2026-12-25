import { act, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import dayjs from 'dayjs';
import { NOW, makeNotice } from 'test-utils/fixtures/cards';
import { setFontScale } from 'test-utils/fontScale';
import NoticeCard from 'components/NoticeCard';
import type { Notice } from 'data/types/state';

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
});

afterEach(() => {
  dayjs.locale('en');
});

describe('NoticeCard', () => {
  it('sets the title in medium weight, read or not; the dot marks unread', async () => {
    const weight = () =>
      StyleSheet.flatten(screen.getByText('Midterm room change').props.style)
        .fontWeight;
    const view = await render(
      <NoticeCard data={makeNotice({ hasRead: false })} />,
    );
    expect(weight()).toBe('500');
    expect(screen.getByTestId('unread-dot')).toBeTruthy();
    await view.rerender(<NoticeCard data={makeNotice({ hasRead: true })} />);
    expect(weight()).toBe('500');
    expect(screen.queryByTestId('unread-dot')).toBeNull();
  });

  it('wraps the title only at accessibility text sizes', async () => {
    setFontScale(1);
    const view = await render(<NoticeCard data={makeNotice()} />);
    expect(screen.getByText('Midterm room change').props.numberOfLines).toBe(1);
    await view.unmount();
    setFontScale(2);
    await render(<NoticeCard data={makeNotice()} />);
    expect(screen.getByText('Midterm room change').props.numberOfLines).toBe(3);
  });

  it('shows the course, title, plain-text content and weekday', async () => {
    await render(<NoticeCard data={makeNotice()} />);
    expect(screen.getByText('Calculus')).toBeTruthy();
    expect(screen.getByText('Midterm room change')).toBeTruthy();
    expect(screen.getByText('Moved to Room 101')).toBeTruthy();
    expect(screen.getByText('Sunday')).toBeTruthy();
  });

  it('shows the time today and turns to yesterday at midnight', async () => {
    await render(
      <NoticeCard
        data={makeNotice({
          publishTime: dayjs(NOW).subtract(3, 'minute').toISOString(),
        })}
      />,
    );
    expect(screen.getByText('11:57')).toBeTruthy();

    // past midnight
    await act(() => jest.advanceTimersByTime(12 * 60 * 60_000 + 60_000));
    expect(screen.getByText('Yesterday')).toBeTruthy();
  });

  it('shows the publisher instead of the course inside a course', async () => {
    await render(<NoticeCard data={makeNotice()} hideCourseName />);
    expect(screen.queryByText('Calculus')).toBeNull();
    expect(screen.getByText('TA Wang')).toBeTruthy();
    expect(screen.getByText('Midterm room change')).toBeTruthy();
  });

  it('leaves out the content line when the notice has no text', async () => {
    const countTexts = () =>
      screen.container.queryAll(node => node.type === 'Text').length;
    const view = await render(<NoticeCard data={makeNotice()} />);
    const withContent = countTexts();
    await view.rerender(
      <NoticeCard data={makeNotice({ content: '<p> </p>' })} />,
    );
    expect(countTexts()).toBe(withContent - 1);
  });

  it('marks attachments, importance and unread notices', async () => {
    const view = await render(<NoticeCard data={makeNotice()} />);
    expect(screen.queryByTestId('icon-attachment')).toBeNull();
    expect(screen.queryByTestId('icon-important')).toBeNull();
    expect(screen.queryByTestId('unread-dot')).toBeNull();

    await view.rerender(
      <NoticeCard
        data={makeNotice({
          attachment: { id: 'att', name: 'room.pdf' } as Notice['attachment'],
          markedImportant: true,
          hasRead: false,
        })}
      />,
    );
    expect(screen.getByTestId('icon-attachment')).toBeTruthy();
    expect(screen.getByTestId('icon-important')).toBeTruthy();
    expect(screen.getByTestId('unread-dot')).toBeTruthy();
  });

  it("marks an archived notice only where asked (a course's lists)", async () => {
    const view = await render(<NoticeCard data={makeNotice()} archived />);
    expect(screen.queryByTestId('icon-archived')).toBeNull();
    await view.rerender(
      <NoticeCard data={makeNotice()} archived markArchived />,
    );
    expect(screen.getByTestId('icon-archived')).toBeTruthy();
    await view.rerender(<NoticeCard data={makeNotice()} markArchived />);
    expect(screen.queryByTestId('icon-archived')).toBeNull();
  });

  it('tells screen readers the title first, then what only shows', async () => {
    await render(
      <NoticeCard
        data={makeNotice({
          attachment: { id: 'att', name: 'room.pdf' } as Notice['attachment'],
          markedImportant: true,
          hasRead: false,
        })}
      />,
    );
    expect(
      screen.getByRole('button', {
        name: 'Unread, Midterm room change, Calculus, Sunday, Attachment, Important, Moved to Room 101',
      }),
    ).toBeTruthy();
  });

  it('shortens a long preview for screen readers', async () => {
    await render(
      <NoticeCard data={makeNotice({ content: 'x'.repeat(500) })} />,
    );
    expect(
      screen.getByRole('button', {
        name: `Midterm room change, Calculus, Sunday, ${'x'.repeat(120)}…`,
      }),
    ).toBeTruthy();
  });

  it('is named for E2E flows', async () => {
    await render(<NoticeCard data={makeNotice()} />);
    expect(screen.getByTestId('notice-card')).toBeOnTheScreen();
  });
});
