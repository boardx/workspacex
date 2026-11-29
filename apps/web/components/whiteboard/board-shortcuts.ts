/** All board shortcuts share focus, IME, native-event and repetition guards. */
export function shouldHandleBoardShortcut(event: KeyboardEvent, host: HTMLElement | null): boolean {
  return ownsShortcut(event, host);
}

/** History commands from a non-editable control in this board's style popover. */
export function shouldHandleBoardPopoverHistory(event: KeyboardEvent, popover: HTMLElement): boolean {
  return ownsShortcut(event, popover, popover);
}

function ownsShortcut(event: KeyboardEvent, host: HTMLElement | null, allowedDialog?: HTMLElement): boolean {
  if(event.defaultPrevented || event.isComposing || event.repeat || event.altKey || !host || !(event.target instanceof Node)) return false;
  // A previous listener can dismiss a picker and detach its focused button.
  // The native dispatch path retains the original owner for this same event.
  const path = event.composedPath();
  if(!host.contains(event.target) && !path.includes(host)) return false;
  const target = event.target instanceof Element ? event.target : event.target.parentElement;
  const editable = 'input,textarea,select,[contenteditable="true"],[contenteditable=""],[contenteditable="plaintext-only"],[role="textbox"],[role="dialog"],[role="menu"],[role="listbox"]';
  const nearestEditable = target?.closest(editable);
  return (!nearestEditable || nearestEditable === allowedDialog) &&
    !path.some(node => node !== allowedDialog && node instanceof Element && node.matches(editable));
}
export const BOARD_TOOL_SHORTCUTS = { v: "select", h: "hand", n: "sticky", t: "text", s: "shape", p: "pen", l: "connector", e: "eraser" } as const;
