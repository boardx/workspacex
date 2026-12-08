import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { PersonalDecisionDraft } from "@/components/chat/personal-decision-draft";
import { I18nProvider } from "@/lib/i18n/provider";

afterEach(cleanup);
function show(disabled = false, inputDraft = "") {
  const onDraft = vi.fn();
  const focusComposer = vi.fn();
  render(<I18nProvider initialLocale="en">
    <PersonalDecisionDraft disabled={disabled} inputDraft={inputDraft} onDraft={onDraft} focusComposer={focusComposer} />
  </I18nProvider>);
  return { onDraft, focusComposer };
}

it("inserts an editable decision brief with sources, uncertainty and existing context", async () => {
  const { onDraft } = show(false, "Task must be done by September.");
  fireEvent.click(screen.getByRole("button", { name: "Help me decide" }));
  const dialog = within(screen.getByRole("dialog"));
  const insert = dialog.getByRole("button", { name: "Add to message draft" });
  expect(insert).toBeDisabled();
  fireEvent.change(dialog.getByLabelText("What are you deciding?"), { target: { value: "  Which supplier should I use? " } });
  fireEvent.change(dialog.getByLabelText("Options (optional)"), { target: { value: "Existing vendor or pilot" } });
  fireEvent.change(dialog.getByLabelText("Goals and constraints (optional)"), { target: { value: "Under two days" } });
  fireEvent.click(insert);
  expect(onDraft).toHaveBeenCalledTimes(1);
  const [draft] = onDraft.mock.calls[0]!;
  expect(draft).toContain("I need to decide: Which supplier should I use?");
  expect(draft).toContain("Known options: Existing vendor or pilot");
  expect(draft).toContain("My goals and constraints: Under two days");
  expect(draft).toContain("Task must be done by September.");
  expect(draft).toContain("verified organizational guidance, my preferences");
  expect(draft).toContain("expired, conflicting or missing information");
  expect(draft).toContain("give a reversible next step");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("omits unused fields and allows cancellation without replacing a draft", () => {
  const { onDraft } = show();
  fireEvent.click(screen.getByRole("button", { name: "Help me decide" }));
  fireEvent.change(screen.getByLabelText("What are you deciding?"), { target: { value: "Choose a pilot" } });
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(onDraft).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Help me decide" }));
  fireEvent.click(screen.getByRole("button", { name: "Add to message draft" }));
  expect(onDraft.mock.calls[0]?.[0]).not.toContain("Known options:");
  expect(onDraft.mock.calls[0]?.[0]).not.toContain("My goals and constraints:");
});

it("disables draft insertion while the composer is occupied", () => {
  const { onDraft } = show(true);
  expect(screen.getByRole("button", { name: "Help me decide" })).toBeDisabled();
  expect(onDraft).not.toHaveBeenCalled();
});
