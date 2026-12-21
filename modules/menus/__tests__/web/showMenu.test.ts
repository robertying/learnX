import {
  installBridge,
  uninstallBridge,
} from 'test-utils/mocks/electronBridge';
import { getMenuPosition, showMenu } from 'modules/menus/index.web';

afterEach(uninstallBridge);

it('drops a menu from under its anchor, or opens it at the pointer', () => {
  const anchor = document.createElement('div');
  anchor.getBoundingClientRect = () => ({ left: 10, bottom: 40 }) as DOMRect;
  expect(getMenuPosition(anchor)).toEqual({ x: 10, y: 40 });
  expect(getMenuPosition(undefined)).toBeUndefined();
  expect(getMenuPosition({})).toBeUndefined();
});

it("calls back with the chosen item's id, and not when dismissed", async () => {
  const bridge = installBridge({ menu: jest.fn(async () => 'b') });
  const onChoose = jest.fn();
  const items = [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ];
  await showMenu(items, onChoose);
  expect(bridge.menu).toHaveBeenCalledWith(items, undefined);
  expect(onChoose).toHaveBeenCalledWith('b');
  (bridge.menu as jest.Mock).mockResolvedValueOnce(null);
  await showMenu(items, onChoose);
  expect(onChoose).toHaveBeenCalledTimes(1);
});
