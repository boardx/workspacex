import React, { useState } from "react";
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DocumentView } from "@/components/itv/studio/report";
import { localAnalysis } from "@/components/itv/studio/deep-local";
import {
  checkedAnalysis,
  fingerprint,
  readReport,
  studyFor,
  type Material,
} from "@/components/itv/studio/deep-model";
import { markdown, decisionText } from "@/components/itv/studio/deep-export";
import type { StudioData } from "@/components/itv/studio/studio-types";
import { ApiError, apiRequest } from "@/lib/api-client";

vi.mock("@/lib/api-client", async (original) => ({
  ...(await original<typeof import("@/lib/api-client")>()),
  apiRequest: vi.fn(),
}));
const call = vi.mocked(apiRequest);
beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) {
      this.open = true;
    },
    close(this: HTMLDialogElement) {
      this.open = false;
    },
  });
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

const mat: Material = {
  kind: "group",
  name: "审批体验",
  brief: "谁需要补充材料？",
  version: 2,
  clips: ["税额没有单列，因此第一次申请被退回。", "我把报价单补齐之后一次通过。"].map((txt, i) => ({
    key: "p" + i,
    person: "P0" + (i + 1),
    actor: "经办人",
    note: "私有核对记录",
    q: "上次发生了什么？",
    time: "00:13",
    txt,
    scope: "common",
    questionId: "c1",
    num: 1,
  })),
};
const result = { ...localAnalysis(mat.kind, mat.clips, mat.name, mat.brief), title: "优先核对退回原因" };
const click = (name: string) => fireEvent.click(screen.getByTestId(name));
function mount(id = "itv-1", payload: Record<string, unknown> = {}, sim = false) {
  const flush = vi.fn(async () => 43),
    save = vi.fn(),
    pop = vi.fn(),
    goStep = vi.fn();
  const requestReport = { current: sim };
  const initial: StudioData = {
    title: mat.name,
    brief: mat.brief,
    mode: sim ? "sim" : "real",
    stage: sim ? "sim-report" : "real-report",
    tags: [],
    payload,
    summary: { people: 2, total: 2, done: 2, recordings: 0, roster: "" },
  };
  function Workspace() {
    const [data, update] = useState(initial);
    return (
      <DocumentView
        {...mat}
        kind={sim ? "sim" : mat.kind}
        view={initial.stage}
        requestReport={requestReport}
        goStep={goStep}
        studio={{
          data,
          flush,
          pop,
          interviewId: id,
          setBusy: vi.fn(),
          save(next, summary) {
            save(next);
            update({ ...data, payload: next, summary });
          },
        }}
      />
    );
  }
  const view = render(<Workspace />);
  return { save, flush, goStep, view };
}
it("authorizes live analysis explicitly, saves it with the right version and reopens without a model call", async () => {
  call.mockResolvedValueOnce(result);
  const { save, flush, view } = mount();
  await waitFor(() => expect(screen.getByTestId("deep-analysis")).toBeEnabled());
  expect(call).not.toHaveBeenCalled();
  click("deep-analysis");
  expect(screen.getByRole("dialog")).toHaveTextContent("授权范围");
  expect(call).not.toHaveBeenCalled();
  click("confirm-analysis");
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  expect(call).toHaveBeenCalledWith("/interviews/digital/itv-1/studio/report", {
    method: "POST",
    body: { expectedVersion: 43, consent: true },
    signal: expect.any(AbortSignal),
  });
  expect(flush).toHaveBeenCalledTimes(2);
  const next = save.mock.calls[0]![0];
  expect(next.deepReport.analysis.title).toEqual(result.title);
  view.unmount();
  mount("itv-1", next);
  await waitFor(() => expect(screen.getByTestId("generated")).toHaveTextContent(result.title));
  expect(call).toHaveBeenCalledTimes(1);
});
it("keeps saved analysis and the report title when only the interview label changes", async () => {
  const key = await fingerprint(mat);
  const record = { fingerprint: key, title: "项目复盘", analysis: result };
  const renamed = await fingerprint({ ...mat, name: "审批体验访谈 A" });
  expect(readReport(record, renamed, mat.clips)).toMatchObject(record);
  expect(await fingerprint({ ...mat, brief: "补交了什么材料？" })).not.toBe(key);
});
it("only offers cancellation before the write starts", async () => {
  call.mockResolvedValueOnce(result);
  const { flush } = mount();
  let finish!: (version: number) => void;
  flush.mockResolvedValueOnce(43).mockImplementationOnce(
    () =>
      new Promise<number>((resolve) => {
        finish = resolve;
      }),
  );
  await waitFor(() => expect(screen.getByTestId("deep-analysis")).toBeEnabled());
  click("deep-analysis");
  click("confirm-analysis");
  await screen.findByText(/正在保存报告/);
  expect(screen.queryByTestId("cancel-analysis")).toBeNull();
  expect(screen.getByTestId("deep-analysis")).toBeDisabled();
  finish(44);
  await waitFor(() => expect(screen.getByTestId("deep-analysis")).toBeEnabled());
});
it("ignores a late response after cancellation even when another analysis has started", async () => {
  let finish!: (output: unknown) => void;
  call
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValueOnce({ ...result, title: "重试报告" });
  const { save } = mount();
  await waitFor(() => expect(screen.getByTestId("deep-analysis")).toBeEnabled());
  click("deep-analysis");
  click("confirm-analysis");
  await waitFor(() => expect(call).toHaveBeenCalledTimes(1));
  click("cancel-analysis");
  click("deep-analysis");
  click("confirm-analysis");
  await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  await act(async () => {
    finish(result);
  });
  expect(save).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId("generated")).toHaveTextContent("重试报告");
});
it("explains the material limit without losing the readable report", async () => {
  call.mockRejectedValueOnce(new ApiError(400, "DIGITAL_INTERVIEW_REPORT_TOO_LARGE", {}));
  const { save } = mount();
  await waitFor(() => expect(screen.getByTestId("deep-analysis")).toBeEnabled());
  click("deep-analysis");
  click("confirm-analysis");
  expect(await screen.findByRole("alert")).toHaveTextContent(/超过.*字符.*拆分访谈/);
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByTestId("export-report")).toBeEnabled();
});
it("generates only once after the explicit simulation action and keeps the previous edition recoverable", async () => {
  call.mockResolvedValueOnce(result).mockResolvedValueOnce({ ...result, title: "第二次分析" });
  const { save } = mount("itv-1", {}, true);
  await waitFor(() => expect(screen.getByTestId("generated")).toHaveTextContent(result.title));
  expect(call).toHaveBeenCalledTimes(1);
  click("deep-analysis");
  click("confirm-analysis");
  await waitFor(() => expect(screen.getByTestId("generated")).toHaveTextContent("第二次分析"));
  click("deep-analysis");
  click("restore-analysis");
  expect(screen.getByTestId("generated")).toHaveTextContent(result.title);
  expect(save).toHaveBeenCalledTimes(3);
});
it("does not persist unchecked quotations on a retry", async () => {
  call.mockResolvedValueOnce({ ...result, audit: [{ ...result.audit[0], quote: "虚构的内容" }] });
  const key = await fingerprint(mat);
  const { save } = mount("itv-1", { deepReport: { fingerprint: key, analysis: result } });
  await waitFor(() => expect(screen.getByTestId("deep-analysis")).toBeEnabled());
  click("deep-analysis");
  click("confirm-analysis");
  expect(await screen.findByRole("alert")).toHaveTextContent("原文校验");
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByTestId("generated")).toHaveTextContent(result.title);
});
it("keeps a guest report editable locally without reusing a title for other material", async () => {
  const { save } = mount("guest-itv-reader");
  expect(screen.queryByTestId("deep-analysis")).toBeNull();
  await waitFor(() => expect(screen.getByTestId("rename")).toBeEnabled());
  click("rename");
  fireEvent.change(screen.getByTestId("edit-title"), { target: { value: "项目复盘" } });
  click("save");
  const record = save.mock.calls[0]![0].deepReport;
  expect(readReport(record, await fingerprint(mat), mat.clips)?.title).toBe("项目复盘");
  expect(
    readReport(record, await fingerprint({ ...mat, clips: [...mat.clips].reverse() }), mat.clips),
  ).toBeUndefined();
  expect(screen.getByTestId("generated")).toHaveTextContent("项目复盘");
  expect(call).not.toHaveBeenCalled();
});
it("checks every reference, including the alternative explanations", () => {
  expect(checkedAnalysis({ ...result, summaryRefs: [0] }, mat.clips)).toBeUndefined();
  expect(
    checkedAnalysis({ ...result, branches: [{ ...result.branches[0], refs: [99] }] }, mat.clips),
  ).toBeUndefined();
  expect(
    checkedAnalysis({ ...result, rivals: result.rivals.map((r) => ({ ...r, refs: [3] })) }, mat.clips),
  ).toBeUndefined();
});
it("exports numbered evidence and paired assumptions without converting interview text into HTML", () => {
  const s = studyFor(mat, result, true);
  s.sources[0]!.note = "<iframe>保留备注</iframe>";
  s.sources[0]!.follow = "第二次提交不再退回";
  const md = markdown(s, ["20", "6", "2", "12"]);
  expect(md.match(/^## /gm)).toHaveLength(9);
  expect(md).toContain("共 40 对");
  expect(md).toContain("试算基于假设");
  expect(md).toContain("第二次提交不再退回");
  expect(md).toContain("&lt;iframe&gt;");
  expect(md).not.toContain("<iframe>");
  expect(decisionText(s)).toContain("[1]");
  expect(markdown(s, ["", "", "", ""])).toContain("未试算");
});
it("does not carry opt-in notes into a later export or native browser print", async () => {
  const { view } = mount();
  click("export-report");
  expect(screen.getByTestId("include-notes")).not.toBeChecked();
  click("include-notes");
  expect(screen.getByTestId("include-notes")).toBeChecked();
  click("close");
  expect(view.container.querySelector(".paper")).not.toHaveTextContent("私有核对记录");
  click("export-report");
  expect(screen.getByTestId("include-notes")).not.toBeChecked();
});
it("keeps evidence numbers, simulation label and follow-up but omits notes from copies", async () => {
  const { sourceText } = await import("@/components/itv/studio/evidence");
  const value = sourceText({ ...mat.clips[0]!, probe: "后来呢？", follow: "后来已补齐。" }, 1, true);
  expect(value).toContain("[1] 模拟回答");
  expect(value).toContain("00:13");
  expect(value).toContain("上次发生了什么？");
  expect(value).toContain("后来已补齐。");
  expect(value).not.toContain("私有核对记录");
});
it("separates personal responses and compares only the same common question", async () => {
  const { view } = mount();
  expect(view.container.querySelectorAll(".compare-answers .person-answer")).toHaveLength(2);
  expect(screen.getByTestId("compare-0")).toHaveAttribute("aria-pressed", "true");
  const mismatched = studyFor(
    { ...mat, clips: [mat.clips[0]!, { ...mat.clips[1]!, questionId: "c2" }] },
    result,
    false,
  );
  expect(mismatched.sources[0]?.sharedKey).not.toBe(mismatched.sources[1]?.sharedKey);
});
