import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { LiveSpaces } from "@/components/home/spatial/Spaces";
import { useLiveLayout } from "@/components/home/spatial/use-live-layout";

function Panel({ user = "alice", close = vi.fn() }: { user?: string; close?: () => void }) {
  const layout = useLiveLayout("org", user);
  return <LiveSpaces layout={layout} zh close={close} />;
}

const click = (id: string) => fireEvent.click(screen.getByTestId(id));

afterEach(() => {
  cleanup();
  localStorage.clear();
});

it("saves both edited views in one visit and reopens on the selected view", () => {
  const close = vi.fn();
  const panel = render(<Panel close={close} />);
  click("blueprint-2");
  click("toggle-lowPower");
  click("preset-personal");
  click("blueprint-0");
  click("toggle-signals");
  expect(localStorage.length).toBe(0);
  click("save-space");
  expect(close).toHaveBeenCalledOnce();
  panel.unmount();

  render(<Panel />);
  expect(screen.getByTestId("preset-personal")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByTestId("blueprint-0")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByTestId("toggle-signals")).toHaveAttribute("aria-checked", "false");
  click("preset-team");
  expect(screen.getByTestId("blueprint-2")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByTestId("toggle-lowPower")).toHaveAttribute("aria-checked", "true");
  expect(screen.getByTestId("toggle-signals")).toHaveAttribute("aria-checked", "true");
});

it("discards both drafts on account change and never writes an untouched view", () => {
  const panel = render(<Panel />);
  click("blueprint-2");
  click("preset-personal");
  click("toggle-lowPower");
  panel.rerender(<Panel user="bob" />);
  expect(screen.getByTestId("blueprint-0")).toHaveAttribute("aria-pressed", "true");
  click("preset-personal");
  expect(screen.getByTestId("toggle-lowPower")).toHaveAttribute("aria-checked", "false");
  click("blueprint-2");
  click("preset-team");
  click("save-space");
  expect(Object.keys(localStorage).some((key) => key.endsWith(":team"))).toBe(false);
  panel.unmount();

  render(<Panel user="bob" />);
  expect(screen.getByTestId("preset-team")).toHaveAttribute("aria-pressed", "true");
  click("preset-personal");
  expect(screen.getByTestId("blueprint-2")).toHaveAttribute("aria-pressed", "true");
});
