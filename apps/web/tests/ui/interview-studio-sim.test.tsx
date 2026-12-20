import React, { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ExpertLibrary, Simulation } from "@/components/itv/studio/simulation";
import { restore, revise, summary, toggleMember } from "@/components/itv/studio/sim-state";
import { INTERVIEW_PERSONAS, personaAnchorId } from "@/lib/interview-personas/persona-library";
import type { StudioData, StudioProps } from "@/components/itv/studio/studio-types";
import { apiRequest } from "@/lib/api-client";

vi.mock("@/components/itv/interview-workbench-header", () => ({ InterviewWorkbenchHeader: () => null }));
vi.mock("@/lib/api-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api-client")>()),
  apiRequest: vi.fn(),
}));
const privateProfiles = vi.hoisted(() => ({
  loadCustomInterviewExperts: vi.fn(),
  createCustomInterviewExpert: vi.fn(),
}));
vi.mock("@/lib/interview-expert-library-api", () => privateProfiles);
beforeEach(() => {
  privateProfiles.loadCustomInterviewExperts.mockResolvedValue({ items: [] });
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
  Object.assign(HTMLElement.prototype, { scrollTo() {} });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  localStorage.clear();
});
const initial: StudioData = {
  title: "审批流程",
  brief: "选择供应商的流程有哪些阻碍？",
  mode: "sim",
  tags: [],
  stage: "sim-people",
  payload: {},
  summary: { people: 0, total: 0, done: 0, recordings: 0, roster: "" },
};
const click = (id: string) => fireEvent.click(screen.getByTestId(id));
function setup(start: StudioData = initial, id = "itv-1") {
  let current = start;
  const flush = vi.fn(async () => 11);
  function Workspace() {
    const [data, sync] = useState(current);
    const [busy, setBusy] = useState(false);
    const props: StudioProps = {
      interviewId: id,
      scopeKey: "test",
      data,
      view: data.stage,
      pop: vi.fn(),
      flush,
      busy,
      setBusy,
      save(payload, summary) {
        current = { ...current, payload, summary };
        sync(current);
      },
      next(stage) {
        current = { ...current, stage };
        sync(current);
      },
    };
    return <Simulation {...props} />;
  }
  const view = render(<Workspace />);
  return { get: () => current, flush, unmount: view.unmount };
}
it("renders original experts as cards, preserves cross-domain selection and groups shared and personal questions", async () => {
  const view = setup();
  await screen.findByTestId("dir-picker");
  expect(screen.getByText("共 " + INTERVIEW_PERSONAS.length + " 位可选专家")).toBeInTheDocument();
  click("dir-pick-0");
  const different = INTERVIEW_PERSONAS.findIndex((p) => p.category !== INTERVIEW_PERSONAS[0]!.category);
  click("dir-filter-" + INTERVIEW_PERSONAS[different]!.category);
  click("dir-pick-" + different);
  click("gen-sim");
  expect(view.get().summary).toMatchObject({ people: 2, total: 10, done: 0 });
  expect(screen.getByTestId("common-list").children.length).toBe(3);
  expect(screen.getByTestId("personal-list").children.length).toBe(2);
  for (const id of ["common-list", "personal-list"]) {
    expect(screen.getByTestId(id)).toHaveTextContent(initial.brief);
    expect(screen.getByTestId(id)).not.toHaveTextContent(initial.title);
  }
  const state = restore(view.get())!;
  expect(state.profiles.map((p) => p.id)).toEqual(
    [0, different].map((i) => personaAnchorId(INTERVIEW_PERSONAS[i]!)),
  );
  click("confirm-guide");
  vi.mocked(apiRequest).mockResolvedValueOnce({ items: [{ questionId: "c0", answer: "先检查预算决策链。" }] });
  click("one");
  expect(await screen.findByTestId("sim-answer")).toHaveTextContent("先检查预算决策链。");
  expect(apiRequest).toHaveBeenCalledWith("/interviews/digital/itv-1/studio/simulate", {
    method: "POST",
    body: expect.objectContaining({ member: 0, questionIds: ["c0"], expectedVersion: 11 }),
  });
  vi.mocked(apiRequest).mockResolvedValueOnce({ items: [{ questionId: "c0", answer: "对照最近一次申请。" }] });
  fireEvent.change(screen.getByTestId("probe"), { target: { value: "如何验证？" } });
  click("ask");
  expect(await screen.findByTestId("probe-answer")).toHaveTextContent("对照最近一次申请。");
  expect(view.get().summary.done).toBe(1);
  view.unmount();
  const reload = setup(view.get());
  expect(screen.getByTestId("probe-answer")).toHaveTextContent("对照最近一次申请。");
  click("make-sim-report");
  expect(reload.get().payload.generated).toBe(true);
  expect(screen.getByTestId("screen-sim-report")).toHaveTextContent("先检查预算决策链。");
});
it("preserves previous versions and does not attach old answers to new questions or personas", () => {
  const p = {
    id: "test",
    name: "甲",
    role: "运营",
    category: "服务",
    bio: "客服",
    focus: "反馈",
    style: "建议",
    limits: "模拟",
    custom: true,
    disabled: false,
  };
  const s = toggleMember(restore(initial)!, p, initial.brief);
  const q = s.items[0]!;
  const answered = { ...s, locked: true, entries: { "0|c0": { question: q.text, a: "回答" } } };
  const next = revise(answered, [{ ...q, text: "新的问题？" }]);
  expect(summary(next).done).toBe(0);
  expect(next.history[0]!.answers["0|c0"]?.a).toBe("回答");
  const removed = toggleMember(answered, p, initial.brief);
  const restored = toggleMember(removed, { ...p, role: "运营负责人" }, initial.brief);
  expect(restored.profiles[0]!.role).toBe("运营");
  expect(restored.profiles[1]!.role).toBe("运营负责人");
  expect(restored.selected).toEqual([1]);
});
it("keeps the display name out of guest answers and preserves the saved guide after renaming", async () => {
  const view = setup(initial, "guest-itv-topic");
  await screen.findByTestId("dir-picker");
  click("dir-pick-0");
  click("gen-sim");
  click("confirm-guide");
  click("one");
  expect(await screen.findByTestId("sim-answer")).toHaveTextContent(initial.brief);
  expect(screen.getByTestId("sim-answer")).not.toHaveTextContent(initial.title);
  const saved = view.get();
  expect(restore({ ...saved, title: "第二轮" })).toEqual(restore(saved));
});
it("rejects failed generation without filling a fabricated answer and supports retry", async () => {
  const view = setup({ ...initial, payload: { expertId: personaAnchorId(INTERVIEW_PERSONAS[0]!) } });
  await waitFor(() => expect(view.get().summary.people).toBe(1));
  click("gen-sim");
  click("confirm-guide");
  vi.mocked(apiRequest).mockRejectedValueOnce(new Error("provider unavailable"));
  click("one");
  expect(await screen.findByRole("alert")).toHaveTextContent("模拟或保存失败");
  expect(screen.queryByTestId("sim-answer")).toBeNull();
  expect(view.get().summary.done).toBe(0);
  expect(screen.getByTestId("make-sim-report")).toBeDisabled();
});
it("creates through the profile API and keeps local availability scoped to the active identity", async () => {
  const start = vi.fn();
  privateProfiles.createCustomInterviewExpert.mockImplementation(async (fields) => ({
    fields,
    expertId: "custom-expert-1",
    origin: "custom",
  }));
  const view = render(<ExpertLibrary scopeKey="alice" start={start} />);
  await screen.findByTestId("dir-manager");
  click("dir-add");
  for (const [k, value] of Object.entries({
    name: "顾问甲",
    role: "采购分析师",
    category: "消费品",
    bio: "采购行业",
  }))
    fireEvent.change(screen.getByTestId("dir-field-" + k), { target: { value } });
  click("dir-save");
  const i = INTERVIEW_PERSONAS.length;
  await screen.findByTestId("dir-invite-" + i);
  click("dir-invite-" + i);
  expect(start).toHaveBeenCalledWith("custom-expert-1");
  click("dir-status-0");
  click("dir-confirm");
  await waitFor(() => expect(screen.queryByTestId("dir-invite-0")).toBeNull());
  view.rerender(<ExpertLibrary scopeKey="bob" start={start} />);
  expect(await screen.findByTestId("dir-invite-0")).toBeInTheDocument();
  expect(screen.queryByTestId("dir-invite-" + i)).toBeNull();
});
