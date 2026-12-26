import { render } from '@testing-library/react-native';
import { Text } from 'react-native';

// Loaded with the file rather than in the test, which a cold transform cache
// would make slow.
const { FlatList } = require('react-native') as typeof import('react-native');

const list = (data: string[]) => (
  <FlatList data={data} renderItem={({ item }) => <Text>{item}</Text>} />
);

it('renders more list cells in act() when their timer fires between test steps', async () => {
  const error = jest.spyOn(console, 'error');
  const screen = await render(list(['a']));
  // An update starts the list's 50 ms timer to render more cells.
  await screen.rerender(list(['a', 'b']));
  // oxlint-disable-next-line learnx/no-fixed-waits-in-tests -- the list's timer has to be a real one that fires outside act()
  await new Promise(resolve => setTimeout(resolve, 100));
  expect(error).not.toHaveBeenCalled();
});
