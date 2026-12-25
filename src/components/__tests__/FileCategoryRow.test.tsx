import { render, screen, userEvent } from '@testing-library/react-native';
import FileCategoryRow from 'components/FileCategoryRow';

const onPress = jest.fn();

it('names the category and counts its files, with a chevron', async () => {
  await render(
    <FileCategoryRow data={{ title: 'Slides', count: 3 }} onPress={onPress} />,
  );
  expect(screen.getByTestId('chevron')).toBeTruthy();
  await userEvent.press(
    screen.getByRole('button', { name: 'Slides, 3 files' }),
  );
  expect(onPress).toHaveBeenCalledTimes(1);
});
