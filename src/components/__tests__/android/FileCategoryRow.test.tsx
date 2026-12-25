import { render, screen } from '@testing-library/react-native';
import FileCategoryRow from 'components/FileCategoryRow';

it('has no chevron, as in Material lists', async () => {
  await render(
    <FileCategoryRow
      data={{ title: 'Slides', count: 1 }}
      onPress={jest.fn()}
    />,
  );
  expect(screen.getByRole('button', { name: 'Slides, 1 file' })).toBeTruthy();
  expect(screen.queryByTestId('chevron')).toBeNull();
});
