import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { StudioData } from "@/components/itv/studio/studio-types";
import { JourneyTools } from "@/components/itv/studio/journey-map";
import { canVisit } from "@/components/itv/studio/journey-steps";
import { loadDigitalInterview } from "@/lib/itv-guest-runtime";

vi.mock("@/lib/itv-guest-runtime", () => ({ loadDigitalInterview: vi.fn() }));
vi.mock("@/components/project/project-breadcrumb", () => import("@/components/project/project-links"));
const load = vi.mocked(loadDigitalInterview);
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function session(
  id: string,
  mode: "real" | "sim",
  done = 1,
): { id: string; name: string; version: number; data: StudioData } {
  return {
    id,
    name: id,
    version: 1,
    data: {
      title: id,
      mode,
      stage: mode + "-run",
      brief: "采购决策",
      tags: [],
      summary: { done, total: 2, people: 2, recordings: 0, roster: "", reportReady: done === 2 },
      payload: { locked: true, planned: true, members: [{}] },
    },
  };
}
function props() {
  return {
    scopeKey: "guest",
    projectId: null,
    pending: false,
    error: false,
    retry: vi.fn(),
    navigate: vi.fn(),
    create: vi.fn(),
    cross: false,
    sessions: [
      session("访谈甲", "real", 2),
      session("访谈乙", "real"),
      session("未校对", "real", 0),
      session("模拟", "sim", 2),
    ],
  };
}
const click = (id: string) => fireEvent.click(screen.getByTestId(id));
it("only allows steps from the right workflow, after their prerequisites", () => {
  const simulation = session("模拟", "sim", 0).data;
  expect(canVisit("real-review", simulation)).toBe(false);
  expect(canVisit("real-matrix", simulation)).toBe(false);
  expect(canVisit("sim-review", simulation)).toBe(false);
  expect(canVisit("sim-review", session("模拟", "sim", 1).data)).toBe(true);
  const live = session("真人", "real").data;
  expect(canVisit("real-matrix", live)).toBe(true);
  expect(canVisit("sim-run", live)).toBe(false);
  const fresh = { ...live, payload: {} };
  expect(canVisit("real-people", fresh)).toBe(true);
  expect(canVisit("real-guide", fresh)).toBe(false);
  expect(canVisit("real-run", fresh)).toBe(false);
  expect(canVisit("real-matrix", fresh)).toBe(false);
});
it("chooses a saved report and retains its requested analysis dimension", () => {
  render(<JourneyTools {...props()} />);
  click("map-dimension-evidence");
  expect(screen.getByTestId("map-open-模拟").getAttribute("href")).toContain(
    "step=sim-report&dimension=evidence",
  );
  expect(screen.getByTestId("map-open-访谈甲").getAttribute("href")).toContain(
    "step=real-report&dimension=evidence",
  );
  expect(screen.queryByTestId("map-open-访谈乙")).toBeNull();
  expect(load).not.toHaveBeenCalled();
});
it("does not count simulations or unreviewed sessions in cross analysis", () => {
  render(<JourneyTools {...props()} cross />);
  expect(screen.getByText("访谈甲")).toBeTruthy();
  expect(screen.getByText("访谈乙")).toBeTruthy();
  expect(screen.queryByText("模拟")).toBeNull();
  expect(screen.queryByText("未校对")).toBeNull();
});
it("only offers sessions whose identity confirms the active project, and allows retry", async () => {
  const input = props();
  load.mockImplementation(async (id) => {
    if (id === "未校对") throw new Error("offline");
    return { interviewId: id, scope: { projectId: id === "访谈甲" ? "p1" : "p2" } } as Awaited<
      ReturnType<typeof loadDigitalInterview>
    >;
  });
  render(<JourneyTools {...input} projectId="p1" />);
  click("map-real-review");
  const link = await screen.findByTestId("map-open-访谈甲");
  expect(link.getAttribute("href")).toContain("step=real-review&projectId=p1");
  expect(screen.queryByText("访谈乙")).toBeNull();
  expect(screen.queryByText("未校对")).toBeNull();
  fireEvent.click(screen.getByText("重新加载"));
  expect(input.retry).toHaveBeenCalledOnce();
});
