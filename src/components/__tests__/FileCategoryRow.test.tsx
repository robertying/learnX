import { render, screen, userEvent } from '@testing-library/react-native';
import FileCategoryRow from 'components/FileCategoryRow';

const onPress = jest.fn();

it('names the category and counts its files', async () => {
  await render(
    <FileCategoryRow data={{ title: 'Slides', count: 3 }} onPress={onPress} />,
  );
  await userEvent.press(
    screen.getByRole('button', { name: 'Slides, 3 files' }),
  );
  expect(onPress).toHaveBeenCalledTimes(1);
});

it('counts one file as such', async () => {
  await render(
    <FileCategoryRow data={{ title: 'Labs', count: 1 }} onPress={onPress} />,
  );
  expect(screen.getByRole('button', { name: 'Labs, 1 file' })).toBeTruthy();
});
