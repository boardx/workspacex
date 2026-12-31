// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { createTargetPicker } from "@/components/feedback/snip-targets";

function box(tag: string, x: number, y: number, width: number, height: number, parent: HTMLElement = document.body) {
  const element = parent.appendChild(document.createElement(tag));
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(new DOMRect(x, y, width, height));
  return element;
}

afterEach(() => {
  document.body.replaceChildren();
  document.body.style.removeProperty("pointer-events");
  vi.restoreAllMocks();
});

it("picks a card or its control behind the Radix overlay without re-reading layout", () => {
  document.body.style.pointerEvents = "none";
  const card = box("section", 20, 30, 360, 160);
  card.setAttribute("aria-hidden", "true");
  const button = box("button", 100, 70, 80, 36, card);
  box("img", 102, 74, 48, 28, button);
  const overlay = box("dialog", 0, 0, 700, 600);
  overlay.setAttribute("data-html2canvas-ignore", "");
  box("button", 50, 50, 200, 100, overlay);

  const pick = createTargetPicker();
  expect(pick(44, 62)).toEqual({ x: 20, y: 30, width: 360, height: 160 });
  expect(pick(108, 78)).toEqual({ x: 100, y: 70, width: 80, height: 36 });
  expect(pick(180, 78)).toEqual({ x: 20, y: 30, width: 360, height: 160 });
  expect(pick(1, 2)).toBeNull();
  expect(card.getBoundingClientRect).toHaveBeenCalledOnce();
  expect(button.getBoundingClientRect).toHaveBeenCalledOnce();
  expect(document.body.style.pointerEvents).toBe("none");
});

it("prefers the retained feedback window and skips its full subtree when hidden", () => {
  const backdrop = box("div", 0, 0, window.innerWidth, window.innerHeight);
  backdrop.style.cssText = "position: fixed; z-index: 50";
  const dialog = box("div", 80, 100, 500, 400, backdrop);
  dialog.setAttribute("role", "dialog");
  const behind = box("div", 0, 0, 640, 500);
  behind.style.cssText = "position: relative; z-index: 5";
  box("button", 90, 120, 80, 30, behind).style.cssText = "position: relative; z-index: 9999";

  expect(createTargetPicker()(120, 130)).toEqual({ x: 80, y: 100, width: 500, height: 400 });
  backdrop.setAttribute("data-html2canvas-ignore", "");
  expect(createTargetPicker()(120, 130)).toEqual({ x: 90, y: 120, width: 80, height: 30 });
});

it("clips a partially scrolled surface to its scrollport and to the viewport", () => {
  const scroll = box("div", -20, 40, 340, 240);
  scroll.style.overflowY = "auto";
  const card = box("div", -6, 16, 260.2, 146.3, scroll);
  card.style.backgroundColor = "white";
  expect(createTargetPicker()(60, 65)).toEqual({ x: 0, y: 40, width: 255, height: 123 });
  expect(createTargetPicker()(60, 28)).toBeNull();
});

it("never selects a page control behind a retained fullscreen dialog", () => {
  box("button", 130, 150, 90, 34);
  const dialog = box("div", 0, 0, window.innerWidth, window.innerHeight);
  dialog.setAttribute("role", "dialog");
  box("input", 30, 40, 240, 48, dialog);
  const pick = createTargetPicker();
  expect(pick(142, 158)).toBeNull();
  expect(pick(42, 58)).toEqual({ x: 30, y: 40, width: 240, height: 48 });
});

it("ignores tiny icons, fullscreen wrappers and invisible ancestors", () => {
  const page = box("section", 0, 0, window.innerWidth, window.innerHeight);
  box("img", 4, 4, 12, 12, page);
  for (const style of ["display: none", "visibility: hidden", "opacity: 0"]) {
    const hidden = box("div", 2, 2, 600, 400, page);
    hidden.style.cssText = style;
    box("article", 4, 4, 300, 200, hidden);
  }
  expect(createTargetPicker()(10, 10)).toBeNull();
});
