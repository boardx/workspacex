import React, { useState } from "react";
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
import { apiRequest } from "@/lib/api-client";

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
