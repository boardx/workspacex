import React, { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Simulation } from "@/components/itv/studio/simulation";
import { restore, summary, toggleMember } from "@/components/itv/studio/sim-state";
import type { StudioData, StudioProps } from "@/components/itv/studio/studio-types";
import { apiRequest } from "@/lib/api-client";

vi.mock("@/lib/api-client", async (original) => ({
  ...(await original<typeof import("@/lib/api-client")>()),
  apiRequest: vi.fn(),
}));
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

function study() {
  const initial: StudioData = {
    title: "审批流程",
    brief: "哪一步最容易退回？",
    mode: "sim",
    tags: [],
    stage: "sim-run",
    payload: {},
    summary: { people: 0, total: 0, done: 0, recordings: 0, roster: "" },
  };
  const state = ["甲", "乙"].reduce(
    (s, name) =>
      toggleMember(
        s,
        {
          id: name,
          name,
          role: "审核员",
          category: "运营",
          bio: "审核",
          focus: "资料",
          style: "严谨",
          limits: "模拟",
          custom: true,
          disabled: false,
        },
        initial.brief,
      ),
    restore(initial)!,
  );
  state.planned = state.locked = true;
  state.entries = {
    "0|c0": { question: state.items[0]!.text, a: "甲先查资质。" },
    "1|c0": { question: state.items[0]!.text, a: "乙先查报价。" },
    "0|c1": { question: "过期题目", a: "失效内容" },
    "0|p0-0": { question: state.items.find((q) => q.id === "p0-0")!.text, a: "仅甲作答。" },
    "1|p1-0": { question: state.items.find((q) => q.id === "p1-0")!.text, a: "仅乙作答。" },
  };
  return { ...initial, payload: state, summary: summary(state) };
}
const click = (id: string) => fireEvent.click(screen.getByTestId(id));
const fill = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });
function mount(initial: StudioData) {
  let current = initial;
  const flush = vi.fn(async () => 12);
  function Workspace() {
    const [data, set] = useState(current);
    const [busy, setBusy] = useState(false);
    const props: StudioProps = {
      interviewId: "itv-test",
      scopeKey: "test",
      view: data.stage,
      data,
      busy,
      setBusy,
      flush,
      pop: vi.fn(),
      save(payload, summary) {
        current = { ...current, payload, summary };
        set(current);
      },
      next(stage) {
        current = { ...current, stage };
        set(current);
      },
    };
    return <Simulation {...props} />;
  }
  const { unmount } = render(<Workspace />);
  return { get: () => current, unmount };
}

it("aligns common prompts by ID and opens personal answers for the exact expert and question", () => {
  const current = mount(study());
  click("to-sim-review");
  expect(current.get().stage).toBe("sim-review");
  expect(screen.getByTestId("review-answer-0")).toHaveTextContent("甲先查资质");
  expect(screen.getByTestId("review-answer-1")).toHaveTextContent("乙先查报价");
  expect(screen.getAllByRole("option")).toHaveLength(3);
  fill("review-question", "p1-0");
  expect(screen.queryByTestId("review-answer-0")).toBeNull();
  expect(screen.getByTestId("review-answer-1")).toHaveTextContent("仅乙作答");
  click("review-origin-1");
  expect(current.get().stage).toBe("sim-run");
  expect(screen.getByTestId("sim-answer")).toHaveTextContent("仅乙作答");
  expect(apiRequest).not.toHaveBeenCalled();
});

it("uses the selected expert and flushed version, isolates drafts, and restores follow-ups on reload", async () => {
  const current = mount({ ...study(), stage: "sim-review" });
  click("review-probe-0");
  fill("probe", "甲的草稿");
  click("review-probe-1");
  expect(screen.getByTestId("probe")).toHaveValue("");
  fill("probe", "怎么验证报价？");
  vi.mocked(apiRequest).mockResolvedValueOnce({ items: [{ questionId: "c0", answer: "查报价单。" }] });
  click("ask");
  expect(await screen.findByTestId("probe-answer")).toHaveTextContent("查报价单");
  expect(apiRequest).toHaveBeenCalledWith("/interviews/digital/itv-test/studio/simulate", {
    method: "POST",
    body: { member: 1, questionIds: ["c0"], probe: "怎么验证报价？", expectedVersion: 12 },
  });
  expect(current.get().summary.done).toBe(4);
  current.unmount();
  mount(current.get());
  click("review-probe-0");
  expect(screen.getByTestId("probe")).toHaveValue("甲的草稿");
  fill("review-question", "p0-0");
  click("review-log-1-0");
  expect(screen.getByTestId("review-answer-1")).toHaveFocus();
  expect(screen.getByTestId("review-answer-1")).toHaveTextContent("查报价单");
  click("review-back");
  expect(screen.getByTestId("sim-answer")).toHaveTextContent("乙先查报价");
});

it("falls back from an unanswered prompt and preserves the preceding follow-up on revision", async () => {
  const initial = study();
  initial.payload.position = 1;
  initial.payload.entries["1|c0"] = {
    ...initial.payload.entries["1|c0"]!,
    probe: "依据？",
    follow: "旧追问结果",
  };
  const current = mount({ ...initial, stage: "sim-review" });
  expect(screen.getByTestId("review-question")).toHaveValue("c0");
  click("review-probe-1");
  fill("probe", "还有何依据？");
  vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  click("ask");
  expect(apiRequest).not.toHaveBeenCalled();
  vi.mocked(apiRequest).mockResolvedValueOnce({ items: [{ questionId: "c0", answer: "新追问结果" }] });
  click("ask");
  await waitFor(() => expect(screen.getByTestId("probe-answer")).toHaveTextContent("新追问结果"));
  const state = restore(current.get())!;
  expect(state.history[0]!.answers["1|c0"]?.follow).toBe("旧追问结果");
  expect(state.entries["0|c0"]?.follow).toBeUndefined();
  expect(state.version).toBe(2);
});
