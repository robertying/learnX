import { AppState, type AppStateStatus } from 'react-native';
import { renderHook } from '@testing-library/react-native';
import useNumberDraft from 'hooks/useNumberDraft';

/** Renders the hook for a field that shows 15, the number in use. */
const renderDraft = async () => {
  let typed = '15';
  const text = {
    get: () => typed,
    set: (next: string) => {
      typed = next;
    },
  };
  const onValueChange = jest.fn();
  const hook = await renderHook(() => useNumberDraft(text, 15, onValueChange));
  return { text, onValueChange, ...hook };
};

it('applies the number once the field loses its focus', async () => {
  const { text, onValueChange, result } = await renderDraft();
  text.set('130');
  expect(onValueChange).not.toHaveBeenCalled();
  result.current();
  expect(onValueChange.mock.calls).toEqual([[130]]);
  expect(text.get()).toBe('130');
});

it.each(['', '0', '15'])('changes nothing for "%s"', async typed => {
  const { text, onValueChange, result } = await renderDraft();
  text.set(typed);
  result.current();
  expect(onValueChange).not.toHaveBeenCalled();
  expect(text.get()).toBe('15');
});

it('applies it when the page closes', async () => {
  const { text, onValueChange, unmount } = await renderDraft();
  text.set('130');
  await unmount();
  expect(onValueChange.mock.calls).toEqual([[130]]);
});

it('applies it when the user leaves the app', async () => {
  const listen = jest.spyOn(AppState, 'addEventListener');
  const { text, onValueChange } = await renderDraft();
  const change = listen.mock.calls.at(-1)![1] as (s: AppStateStatus) => void;
  text.set('130');
  change('active');
  expect(onValueChange).not.toHaveBeenCalled();
  change('inactive');
  expect(onValueChange.mock.calls).toEqual([[130]]);
});
