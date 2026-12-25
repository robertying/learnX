import { render, screen } from '@testing-library/react-native';
import ListHeading from 'components/ListHeading';
import { StyleSheet } from 'react-native';
import { useTheme } from 'theme';

it('is a header in the primary color, as Material section titles', async () => {
  let primary: unknown;
  const ReadTheme = () => {
    primary = useTheme().colors.primary;
    return null;
  };
  await render(
    <>
      <ReadTheme />
      <ListHeading>Categories</ListHeading>
    </>,
  );
  const heading = screen.getByRole('header', { name: 'Categories' });
  expect(StyleSheet.flatten(heading.props.style).color).toBe(primary);
});
