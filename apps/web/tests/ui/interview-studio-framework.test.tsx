import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DocumentView } from "@/components/itv/studio/report";
import { type Material, studyFor } from "@/components/itv/studio/deep-model";
import { localAnalysis } from "@/components/itv/studio/deep-local";
import { markdown } from "@/components/itv/studio/deep-export";
import { reportFramework, researchContext, answerCoverage } from "@/components/itv/studio/report-framework";

const originalScroll = HTMLElement.prototype.scrollIntoView;
beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  HTMLElement.prototype.scrollIntoView = vi.fn();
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
  window.history.replaceState(null, "", "/");
  HTMLElement.prototype.scrollIntoView = originalScroll;
  vi.unstubAllGlobals();
});

const study: Material = {
  name: "预约体验",
  brief: "了解取消预约的原因",
  kind: "group",
  version: 2,
  plannedPeople: 3,
  plannedAnswers: 6,
  clips: ["时间临时调整。", "预约入口不明确。"].map((txt, i) => ({
    txt,
    q: "上次为什么取消预约？",
    key: "P" + i + "-1",
    person: "P" + i,
    actor: "预约人",
    time: "00:14",
    num: 1,
    scope: "common",
    questionId: "same",
  })),
};

function open(sim = false) {
  const goStep = vi.fn();
  const view = sim ? "sim-report" : "real-report";
  render(
    <DocumentView
      {...study}
      kind={sim ? "sim" : study.kind}
      view={view}
      goStep={goStep}
      studio={{
        data: {
          stage: view,
          title: study.name,
          brief: study.brief,
          mode: sim ? "sim" : "real",
          tags: [],
          payload: {},
          summary: { people: 3, total: 6, done: 2, recordings: 0, roster: "" },
        },
        interviewId: "guest-itv-framework",
        setBusy: vi.fn(),
        save: vi.fn(),
        pop: vi.fn(),
        flush: vi.fn(),
      }}
    />,
  );
  return goStep;
}

const click = (id: string) => fireEvent.click(screen.getByTestId(id));
it("offers seven focused targets without duplicating the nine chapters or changing report text", async () => {
  open();
  expect(document.querySelectorAll(".article .part")).toHaveLength(9);
  click("toc-framework");
  expect(screen.queryByTestId("chapter-nav-0")).toBeNull();
  expect(screen.getAllByTestId(/^framework-/)).toHaveLength(7);
  for (const { id, label, target } of reportFramework) {
    const link = screen.getByTestId("framework-" + id);
    expect(link).toHaveTextContent(label);
    expect(link).toHaveAttribute("aria-controls", target);
    expect(document.querySelectorAll("#" + target)).toHaveLength(1);
    fireEvent.click(link);
    await waitFor(() => expect(document.getElementById(target)).toHaveFocus());
  }
  click("toc-chapters");
  expect(screen.getAllByTestId(/^chapter-nav-/)).toHaveLength(9);
});
it("opens a map dimension directly and exposes project matrix only in live mode", async () => {
  window.history.replaceState(null, "", "/itv/example/setup?step=real-report&dimension=limits");
  const goStep = open();
  await waitFor(() => expect(document.getElementById("report-limits")).toHaveFocus());
  expect(screen.getByTestId("framework-limits")).toHaveAttribute("aria-current", "location");
  click("report-flow");
  click("nav-real-matrix");
  expect(goStep).toHaveBeenCalledWith("real-matrix");
});
it("leaves unknown deep links on chapter navigation and exposes the simulation follow-up step", async () => {
  window.history.replaceState(null, "", "/itv/example/setup?dimension=source-1");
  const goStep = open(true);
  await waitFor(() => expect(screen.getByTestId("rename")).toBeEnabled());
  expect(screen.getByTestId("toc-chapters")).toHaveAttribute("aria-pressed", "true");
  click("report-flow");
  expect(screen.queryByTestId("nav-real-matrix")).toBeNull();
  click("nav-sim-review");
  expect(goStep).toHaveBeenCalledWith("sim-review");
});
it("keeps evidence numbers, actual coverage and limitations in the printed and Markdown versions", () => {
  open();
  const appendix = document.querySelector(".paper .pg8")!;
  const analysis = localAnalysis(study.kind, study.clips, study.name, study.brief);
  const s = studyFor(study, analysis, false);
  const md = markdown(s, ["", "", "", ""]);
  for (const value of ["研究方法", "2 / 3 位受访者", "2 / 6 条回答", "研究局限", "证据索引", "反证条件"]) {
    expect(appendix).toHaveTextContent(value);
    expect(md).toContain(value);
  }
  expect(md.match(/^## /gm)).toHaveLength(9);
  expect(md).toContain("摘要依据 [" + s.decision.refs[0] + "]");
});
it("does not compare edited prompts or count a simulation role as a real respondent", () => {
  const clips = [study.clips[0]!, { ...study.clips[1]!, q: "哪些人参与？" }];
  const s = studyFor(
    { ...study, clips, kind: "sim" },
    localAnalysis("sim", clips, study.name, study.brief),
    false,
  );
  expect(answerCoverage(s).comparable).toHaveLength(0);
  expect(researchContext(s).limits).toContain("模拟角色");
  expect(researchContext(s).limits).toContain("无法判断");
  expect(researchContext(s).method).toContain("数字专家");
});
