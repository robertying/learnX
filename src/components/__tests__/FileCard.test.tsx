import { act, render, screen } from '@testing-library/react-native';
import dayjs from 'dayjs';
import { NOW, makeFile } from 'test-utils/fixtures/cards';
import FileCard from 'components/FileCard';
import type { File } from 'data/types/state';

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
});

afterEach(() => {
  dayjs.locale('en');
});

describe('FileCard', () => {
  it('shows the time today and turns to yesterday at midnight', async () => {
    await render(
      <FileCard
        data={makeFile({
          uploadTime: dayjs(NOW).subtract(3, 'minute').toISOString(),
        })}
      />,
    );
    expect(screen.getByText('11:57')).toBeTruthy();

    // past midnight
    await act(() => jest.advanceTimersByTime(12 * 60 * 60_000 + 60_000));
    expect(screen.getByText('Yesterday')).toBeTruthy();
  });

  it('shows the category, type, size and upload day', async () => {
    await render(<FileCard data={makeFile()} />);
    expect(screen.getByText('Lecture 5 slides')).toBeTruthy();
    expect(screen.getByText('Slides · PDF · 2.1 MB')).toBeTruthy();
    // the type is in the details: no tile repeats it
    expect(screen.queryByText('PDF')).toBeNull();
    expect(screen.getByText('Yesterday')).toBeTruthy();
  });

  it('leaves out the category where the list is of one', async () => {
    await render(<FileCard data={makeFile()} hideCategory />);
    expect(screen.getByText('PDF · 2.1 MB')).toBeTruthy();
  });

  it('drops a missing category or type from the details', async () => {
    await render(
      <FileCard
        data={makeFile({
          category: undefined,
          fileType: undefined,
        } as unknown as Partial<File>)}
      />,
    );
    expect(screen.getByText('2.1 MB')).toBeTruthy();
  });

  it('marks important and new files', async () => {
    const view = await render(<FileCard data={makeFile()} />);
    expect(screen.queryByTestId('icon-important')).toBeNull();
    expect(screen.queryByTestId('unread-dot')).toBeNull();

    await view.rerender(
      <FileCard data={makeFile({ markedImportant: true, isNew: true })} />,
    );
    expect(screen.getByTestId('icon-important')).toBeTruthy();
    expect(screen.getByTestId('unread-dot')).toBeTruthy();
    expect(
      screen.getByRole('button', {
        name: 'Unread, Lecture 5 slides, Calculus, Yesterday, Important, Slides · PDF · 2.1 MB',
      }),
    ).toBeTruthy();
  });

  it('is named for E2E flows', async () => {
    await render(<FileCard data={makeFile()} />);
    expect(screen.getByTestId('file-card')).toBeOnTheScreen();
  });
});
