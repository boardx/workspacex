import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FloatingFeedbackButton } from "@/components/feedback/floating-feedback-button";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

function setup() {
  const onOpen = vi.fn();
  const { unmount } = render(<FloatingFeedbackButton onOpen={onOpen} />);
  const button = screen.getByRole("button", { name: /Feedback/ });
  vi.spyOn(button.parentElement!, "getBoundingClientRect").mockReturnValue(new DOMRect(8, 8, 900, 440));
  vi.spyOn(button, "getBoundingClientRect").mockReturnValue(new DOMRect(708, 358, 100, 40));
  return { button, onOpen, unmount };
}

const pointer = { button: 0, pointerId: 3, pointerType: "touch", clientX: 720, clientY: 375 };

it("keeps a slightly unsteady tap as a click", () => {
  const { button, onOpen } = setup();
  fireEvent.pointerDown(button, pointer);
  fireEvent.pointerMove(button, { ...pointer, clientX: 718, clientY: 372 });
  fireEvent.pointerUp(button, pointer);
  fireEvent.click(button, { detail: 1 });
  expect(onOpen).toHaveBeenCalledOnce();
  expect(button.style.left).toBe("");
});

it("preserves the pointer offset and relative position across remounts without opening on drop", () => {
  const { button, onOpen, unmount } = setup();
  fireEvent.pointerDown(button, pointer);
  fireEvent.pointerMove(button, { ...pointer, clientX: 420, clientY: 125 });
  fireEvent.pointerUp(button, pointer);
  fireEvent.click(button, { detail: 1 });
  expect(onOpen).not.toHaveBeenCalled();
  expect(button).toHaveStyle({ left: "50%", top: "25%", transform: "translate(-50%, -25%)" });
  fireEvent.click(button, { detail: 0 }); // Native keyboard activation after a drag.
  expect(onOpen).toHaveBeenCalledOnce();
  unmount();
  expect(setup().button).toHaveStyle({ left: "50%", top: "25%" });
});

it("clamps to the available area, ignores other pointers and stops dragging on cancel", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  const { button, onOpen } = setup();
  fireEvent.pointerDown(button, pointer);
  fireEvent.pointerMove(button, { ...pointer, pointerId: 4, clientX: 0 });
  expect(button.style.left).toBe("");
  fireEvent.pointerMove(button, { ...pointer, clientX: -100, clientY: 999 });
  expect(button).toHaveStyle({ left: "0%", top: "100%" });
  fireEvent.pointerCancel(button, pointer);
  fireEvent.pointerMove(button, pointer);
  expect(button).toHaveStyle({ left: "0%", top: "100%" });
  fireEvent.pointerDown(button, pointer);
  fireEvent.pointerUp(button, pointer);
  fireEvent.click(button, { detail: 1 });
  expect(onOpen).toHaveBeenCalledOnce();
});
