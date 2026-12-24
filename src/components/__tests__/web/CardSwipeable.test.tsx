import { Text } from 'react-native';
import { render, screen } from '@testing-library/react';
import { makeMutable } from 'react-native-reanimated';
import CardSwipeable from 'components/CardSwipeable';

jest.mock('react-native-reanimated', () => ({ makeMutable: jest.fn() }));

it('draws the card alone: a mouse has the menu, and Tab would reach the actions', () => {
  render(
    <CardSwipeable
      enabled
      rowWidth={makeMutable(400)}
      renderLeading={() => <Text>Archive</Text>}
      onStartDrag={jest.fn()}
      onWillOpen={jest.fn()}
      onOpen={jest.fn()}
      onWillClose={jest.fn()}
    >
      <Text>Card</Text>
    </CardSwipeable>,
  );
  expect(screen.getByText('Card')).toBeTruthy();
  expect(screen.queryByText('Archive')).toBeNull();
});
