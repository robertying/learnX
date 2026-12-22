import { useEffect, useEffectEvent, useLayoutEffect } from 'react';
import { AppState } from 'react-native';
import { parseNumberInput } from 'components/Form.shared';

/** The native text state of a field (`useNativeState`). */
interface FieldText {
  get(): string;
  set(value: string): void;
}

/**
 * Applies the number typed in a field once the user is done with it, not with
 * each digit: half of a number (1 of 130) is a valid setting too, which
 * reminders would be scheduled for.
 *
 * Returns what to call when the field loses its focus. The number is also
 * applied when the page closes, or the user leaves the app, with the keyboard
 * still up. Text that isn't a positive whole number gives way to the number
 * in use.
 */
const useNumberDraft = (
  text: FieldText,
  value: number,
  onValueChange: (value: number) => void,
) => {
  const apply = () => {
    const typed = parseNumberInput(text.get()) ?? value;
    if (typed !== value) {
      onValueChange(typed);
    }
    return typed;
  };

  const applyOnLeave = useEffectEvent(apply);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') {
        applyOnLeave();
      }
    });
    return () => subscription.remove();
  }, []);
  // A layout effect: the native text state is released with the other effects.
  useLayoutEffect(
    () => () => {
      applyOnLeave();
    },
    [],
  );

  return () => {
    text.set(String(apply()));
  };
};

export default useNumberDraft;
