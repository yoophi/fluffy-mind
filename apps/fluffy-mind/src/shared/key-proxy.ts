import { useLayoutEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";

/** Keydowns that belong to an IME composition and must reach the input untouched. */
export function isComposing(event: KeyboardEvent) {
  return event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;
}

/**
 * What a key does inside a title input: Enter saves, Escape cancels, and a navigation key the caller
 * recognises (`moves`) saves and then acts. Anything else, including Shift+Enter, stays in the input.
 */
export function titleKeyAction(event: KeyboardEvent, moves: boolean): "save" | "cancel" | "move" | null {
  if (isComposing(event)) return null;
  if (moves) return "move";
  if (event.key === "Escape") return "cancel";
  return event.key === "Enter" && !event.shiftKey ? "save" : null;
}

/** A ref holding this render's value, for handlers that run right after a flushSync'd update. */
export function useLatest<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/**
 * State for the invisible key input on the selected item. It stays mounted while a title is typed so IME
 * composition survives, and when it unmounts with its item (a delete) focus follows the selection.
 */
export function useKeyProxy({ selectedId, focus, save, enabled = true }: {
  selectedId: string;
  focus: (id: string) => void;
  save: (id: string, value: string) => void;
  enabled?: boolean;
}) {
  const [typing, setTyping] = useState<string | null>(null);
  const focused = useRef(false);
  useLayoutEffect(() => {
    if (enabled && focused.current && document.activeElement === document.body) focus(selectedId);
  }, [selectedId, enabled]);

  function finish(input: HTMLTextAreaElement, id: string, keep: boolean) {
    if (keep) save(id, input.value);
    input.value = "";
    setTyping(null);
  }
  return {
    typing,
    setTyping,
    finish,
    onFocus: () => { focused.current = true; },
    onBlur(event: FocusEvent<HTMLTextAreaElement>, id: string) {
      if (event.relatedTarget) focused.current = false;
      if (typing === id) finish(event.currentTarget, id, true);
    },
  };
}
