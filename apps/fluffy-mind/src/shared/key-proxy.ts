import { useRef, type FormEvent, type CompositionEvent, type KeyboardEvent } from "react";

/** Keydowns that belong to an IME composition and must reach the input untouched. */
export function isComposing(event: KeyboardEvent) {
  return event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
}

/** A ref holding this render's value, for handlers that run right after a flushSync'd update. */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/** Forward the first committed text to the inspector without interrupting IME composition. */
export function inspectorInput(edit: (seed: string) => void) {
  function forward(input: HTMLTextAreaElement) {
    const seed = input.value;
    if (!seed) return;
    input.value = "";
    edit(seed);
  }
  return {
    onInput(event: FormEvent<HTMLTextAreaElement>) {
      if (!(event.nativeEvent as InputEvent).isComposing) forward(event.currentTarget);
    },
    onCompositionEnd(event: CompositionEvent<HTMLTextAreaElement>) { forward(event.currentTarget); },
  };
}
