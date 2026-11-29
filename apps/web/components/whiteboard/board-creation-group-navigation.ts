import { useState, type FocusEvent, type KeyboardEvent } from "react";

/** Tab enters at the selected option, then leaves from whichever option was browsed last. */
export function useCreationGroupTabStop(selected: string) {
  const [browsed, setBrowsed] = useState<string | null>(null);
  return {
    option: (value: string) => ({
      tabIndex: (browsed ?? selected) === value ? 0 : -1,
      onFocus: () => setBrowsed(value),
    }),
    onBlur: (event: FocusEvent<HTMLElement>) => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setBrowsed(null);
    },
  };
}

/** Move focus among this creation palette's options; activation stays on Enter or Space. */
export function navigateCreationGroup(event: KeyboardEvent<HTMLElement>, columns = 1) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return;
  if (!(event.target instanceof HTMLButtonElement)) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
  const index = buttons.indexOf(event.target);
  if (index < 0) return;
  let next: number;
  switch (event.key) {
    case "Home": next = 0; break;
    case "End": next = buttons.length - 1; break;
    case "ArrowLeft": next = (index + buttons.length - 1) % buttons.length; break;
    case "ArrowRight": next = (index + 1) % buttons.length; break;
    case "ArrowUp":
    case "ArrowDown":
      if (columns === 1) return;
      next = Math.max(0, Math.min(buttons.length - 1, index + (event.key === "ArrowDown" ? columns : -columns)));
      break;
    default: return;
  }
  event.preventDefault();
  event.stopPropagation();
  buttons[next]?.focus();
}
