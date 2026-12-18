import { render, screen } from "@testing-library/react";
import { it, expect } from "vitest";
import { ResearchLiveNotes } from "@/components/research-studio/research-live-notes";
import { runtimeFixture } from "../guided-runtime-fixture";

it("distinguishes empty activity from failed searches", () => {
  const state = { ...runtimeFixture("report"), busy: false, sources: [] };
  const { rerender } = render(<ResearchLiveNotes state={{ ...state, tasks: [] }} />);
  expect(screen.getByText("暂无可展示的研究动态")).toBeVisible();
  rerender(<ResearchLiveNotes state={{ ...state, tasks: [{ ...state.tasks[0]!, sectionId: state.outline[0]!.id, status: "failed", query: "Example" }] }} />);
  expect(screen.getByText(/检索未成功.*Example/)).toBeVisible();
});
