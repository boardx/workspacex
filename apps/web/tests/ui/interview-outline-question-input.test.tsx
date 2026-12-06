import * as React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { InterviewOutlineStep, normalizeOutlineForPersistence } from "@/components/itv/interview-outline-step";

const document = { documentId: "outline", version: 1, contentHash: "a".repeat(64), evidenceMode: "simulated" as const, references: [] };

it("preserves word separators while typing and pasting a question", () => {
  function Editor() {
    const [markdown, setMarkdown] = React.useState("## [A](#expert-a)\n1. Who?");
    return <InterviewOutlineStep document={{ ...document, step: "outline", markdown }} pending={false} onChange={setMarkdown} onSave={vi.fn()} onConfirm={vi.fn()} onGenerate={vi.fn()} />;
  }
  render(<Editor />);
  const question = screen.getByRole("textbox");
  fireEvent.change(question, { target: { value: "Who " } });
  expect(question).toHaveValue("Who ");
  fireEvent.change(question, { target: { value: "Who is\nresponsible?" } });
  expect(question).toHaveValue("Who is responsible?");
});

it("retains unordered English questions with Markdown hard breaks when saving", () => {
  const markdown = "## [A](#expert-a)\n- What is your role?  \n";
  expect(normalizeOutlineForPersistence({ ...document, step: "outline", markdown })).toContain("What is your role?");
});
