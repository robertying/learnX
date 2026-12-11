import { AppState } from 'react-native';
import { createAppState, installAppState } from 'web/appState';
import {
  installBridge,
  uninstallBridge,
} from 'test-utils/mocks/electronBridge';

afterEach(uninstallBridge);

/** A page whose visibility a test sets, and the app state on it. */
const setUp = ({ focused = true }: { focused?: boolean } = {}) => {
  const bridge = installBridge();
  jest.mocked(bridge.system.focused).mockResolvedValue(focused);
  const pageListeners: (() => void)[] = [];
  const page = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: (_type: string, listener: () => void) => {
      pageListeners.push(listener);
    },
  };
  const state = createAppState(bridge, page as never);
  const [[setFocused]] = jest.mocked(bridge.system.onFocus).mock.calls;
  const show = (visibility: DocumentVisibilityState) => {
    page.visibilityState = visibility;
    pageListeners.forEach(listener => listener());
  };
  return { state, setFocused, show };
};

it('is active with the focus, inactive without it and in the background hidden', () => {
  const { state, setFocused, show } = setUp();
  const changes: string[] = [];
  state.addEventListener('change', next => changes.push(next));
  expect(state.currentState()).toBe('active');

  setFocused(false);
  expect(state.currentState()).toBe('inactive');
  show('hidden');
  expect(state.currentState()).toBe('background');
  // Shown again behind another window, then brought to the front.
  show('visible');
  setFocused(true);
  expect(changes).toEqual(['inactive', 'background', 'inactive', 'active']);
});

it('reports a state once, however often it hears of it', () => {
  const { state, setFocused, show } = setUp();
  const listener = jest.fn();
  state.addEventListener('change', listener);
  setFocused(true);
  show('visible');
  expect(listener).not.toHaveBeenCalled();
  // Hidden to the tray: the focus goes too, which changes nothing more.
  show('hidden');
  setFocused(false);
  expect(listener.mock.calls).toEqual([['background']]);
});

it('starts from the main process’s answer for a window opened behind another', async () => {
  const { state } = setUp({ focused: false });
  const listener = jest.fn();
  state.addEventListener('change', listener);
  expect(state.currentState()).toBe('active');
  await Promise.resolve();
  expect(state.currentState()).toBe('inactive');
  expect(listener).toHaveBeenCalledWith('inactive');
});

it('stops telling a listener that was removed, and has no other events', () => {
  const { state, setFocused } = setUp();
  const listener = jest.fn();
  const subscription = state.addEventListener('change', listener);
  const memory = state.addEventListener('memoryWarning', listener);
  subscription.remove();
  memory.remove();
  setFocused(false);
  expect(listener).not.toHaveBeenCalled();
});

describe('installed', () => {
  const original = {
    currentState: Object.getOwnPropertyDescriptor(AppState, 'currentState'),
    addEventListener: AppState.addEventListener,
  };
  afterEach(() => {
    if (original.currentState) {
      Object.defineProperty(AppState, 'currentState', original.currentState);
    } else {
      delete (AppState as { currentState?: unknown }).currentState;
    }
    AppState.addEventListener = original.addEventListener;
  });

  it('is what react-native’s AppState says in the Electron app', () => {
    const bridge = installBridge();
    installAppState(AppState);
    const [[setFocused]] = jest.mocked(bridge.system.onFocus).mock.calls;
    const listener = jest.fn();
    const subscription = AppState.addEventListener('change', listener);
    setFocused(false);
    expect(AppState.currentState).toBe('inactive');
    expect(listener).toHaveBeenCalledWith('inactive');
    subscription.remove();
  });

  it('leaves React Native Web’s alone without the app around the page', () => {
    installAppState(AppState);
    expect(AppState.addEventListener).toBe(original.addEventListener);
  });
});
