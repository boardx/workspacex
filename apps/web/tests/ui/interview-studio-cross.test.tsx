import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CrossAnalysis } from "@/components/itv/studio/cross-analysis";
import { loadEvidence, synthesize, topicName } from "@/components/itv/studio/cross-evidence";
import type { StudioData } from "@/components/itv/studio/studio-types";
import { getStudio } from "@/components/itv/studio/studio-store";
import { triggerTextDownload } from "@/lib/transcript-workspace-tools";

vi.mock("@/components/itv/studio/studio-store", () => ({ getStudio: vi.fn() }));
vi.mock("@/lib/transcript-workspace-tools", () => ({ triggerTextDownload: vi.fn() }));
const get = vi.mocked(getStudio);
const download = vi.mocked(triggerTextDownload);
const sessions = [
  { id: "id1", name: "审批前", version: 4 },
  { id: "id2", name: "审批后", version: 2 },
];
const byId = (key: string) => screen.getByTestId("cross-" + key);
const click = (key: string) => fireEvent.click(byId(key));
function fixture(id: string) {
  const session = sessions.find((s) => s.id === id)!;
  const row = (text: string, confirmed = true) => ({
    text,
    confirmed,
    time: "00:32",
    idea: "研究员私密笔记",
  });
  const data: StudioData = {
    title: session.name,
    mode: "real",
    stage: "real-review",
    brief: "流程",
    tags: [],
    summary: { people: 2, done: 2, total: 5, recordings: 0, roster: "" },
    payload: {
      locked: true,
      generated: false,
      who: 0,
      past: [],
      items: [
        { id: "shared", owner: null, text: "最近一次提交的是什么？", label: "提交" },
        { id: "pending", owner: null, text: "交给谁？", label: "审批" },
        { id: "personal", owner: 0, text: "复核时有什么困难？", label: "提交" },
      ],
      members: [
        {
          id: 0,
          code: "P01",
          role: "审批人",
          focus: "",
          consent: true,
          rows: {
            shared: row(id === "id1" ? "第一次缺报价" : "复核时不需要报价"),
            pending: row("未校对的内容", false),
            personal: row("只有我看过 <i>申请表</i>"),
          },
        },
        {
          id: 1,
          code: "P02",
          role: "经理",
          focus: "",
          consent: false,
          rows: { shared: row("未获授权的内容") },
        },
      ],
    },
  };
  return { version: session.version, data };
}
function mount() {
  get.mockImplementation(async (_, id) => fixture(id));
  return render(<CrossAnalysis scopeKey="my-org" sessions={sessions} onBack={vi.fn()} />);
}
async function compare() {
  click("session-0");
  click("session-1");
  click("compare");
  await screen.findByTestId("cross-matrix");
}
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("reads only selected sessions, separates personal topics and exports authorized, checked quotes", async () => {
  mount();
  expect(get).not.toHaveBeenCalled();
  click("session-0");
  expect(byId("compare")).toBeDisabled();
  fireEvent.change(screen.getByLabelText("搜索真人访谈"), { target: { value: "审批后" } });
  expect(screen.queryByTestId("cross-session-0")).toBeNull();
  click("session-1");
  click("compare");
  await screen.findByTestId("cross-matrix");
  expect(get).toHaveBeenNthCalledWith(1, "my-org", "id1");
  expect(get).toHaveBeenNthCalledWith(2, "my-org", "id2");
  expect(byId("matrix")).toHaveTextContent("共有题");
  expect(byId("matrix")).toHaveTextContent("专属题");
  expect(byId("source")).toHaveTextContent("第一次缺报价");
  fireEvent.change(byId("claim"), { target: { value: "提交前需要报价" } });
  click("support");
  click("cell-0-1");
  expect(byId("source")).toHaveTextContent("复核时不需要报价");
  click("counter");
  expect(byId("matrix")).toHaveTextContent("反例");
  fireEvent.change(byId("theme"), { target: { value: "1" } });
  expect(screen.queryByTestId("cross-cell-0-0")).toBeNull();
  expect(byId("source")).toHaveTextContent("复核时有什么困难");
  click("generate");
  await screen.findByTestId("cross-report");
  expect(byId("report")).toHaveTextContent("支持与反例并存");
  expect(byId("report")).toHaveTextContent("提交前需要报价");
  expect(get).toHaveBeenCalledTimes(4);
  click("ref-3");
  expect(byId("source")).toHaveTextContent("复核时不需要报价");
  expect(byId("source")).toHaveTextContent("S02");
  expect(byId("source")).toHaveTextContent("00:32");
  click("export");
  await waitFor(() => expect(download).toHaveBeenCalledOnce());
  expect(get).toHaveBeenCalledTimes(6);
  const md = download.mock.calls[0]![1];
  expect(md).toContain("[3] S02 · P01");
  expect(md).toContain("审批后");
  expect(md).toContain("最近一次提交的是什么");
  expect(md).toContain("&lt;i&gt;申请表");
  expect(md).not.toMatch(/未校对的内容|未获授权的内容|研究员私密笔记|<i>/);
});

it("requires distinct sessions and does not count an unmarked answer as support", async () => {
  get.mockImplementation(async (_, id) => fixture(id));
  await expect(loadEvidence("my-org", [sessions[0]!, sessions[0]!])).rejects.toThrow("不同的真人访谈");
  expect(get).not.toHaveBeenCalled();
  const topics = await loadEvidence("my-org", sessions);
  const claims = new Map([[topicName(topics[0]!), "有报价"]]);
  const marks = new Map<number, "支持">([
    [1, "支持"],
    [2, "支持"],
  ]);
  expect(synthesize(topics, marks, claims)[0]?.status).toBe("单场支持");
  marks.set(3, "支持");
  expect(synthesize(topics, marks, claims)[0]?.status).toBe("多场支持");
});
it.each(["sim", "unlocked", "consent", "unconfirmed"])(
  "rejects ineligible %s history records",
  async (kind) => {
    const bad = fixture("id2");
    if (kind === "sim") bad.data.mode = "sim";
    if (kind === "unlocked") bad.data.payload.locked = false;
    if (kind === "consent") (bad.data.payload.members as { consent: boolean }[])[0]!.consent = false;
    if (kind === "unconfirmed") (bad.data.payload.members as { rows: object }[])[0]!.rows = {};
    get.mockResolvedValueOnce(fixture("id1")).mockResolvedValueOnce(bad);
    await expect(loadEvidence("my-org", sessions)).rejects.toThrow("审批后");
  },
);
it("clears old quotes and stops report generation on changed versions", async () => {
  mount();
  await compare();
  get.mockResolvedValueOnce({ ...fixture("id1"), version: 5 });
  click("generate");
  expect(await screen.findByRole("alert")).toHaveTextContent("已更新");
  expect(screen.queryByTestId("cross-report")).toBeNull();
  expect(screen.queryByText("第一次缺报价")).toBeNull();
  expect(byId("scope")).toBeVisible();
});
it("rechecks permissions at export without leaking rejected payloads", async () => {
  mount();
  await compare();
  click("generate");
  await screen.findByTestId("cross-report");
  get.mockRejectedValueOnce(new Error("秘密"));
  click("export");
  expect(await screen.findByRole("alert")).toHaveTextContent("访问权限");
  expect(screen.queryByText(/秘密/)).toBeNull();
  expect(screen.queryByTestId("cross-report")).toBeNull();
  expect(download).not.toHaveBeenCalled();
});
it("resets evidence, selection and marks on workspace changes", async () => {
  const page = mount();
  await compare();
  click("support");
  page.rerender(<CrossAnalysis scopeKey="another-org" sessions={sessions} onBack={vi.fn()} />);
  expect(byId("scope")).toBeVisible();
  expect(byId("compare")).toBeDisabled();
  expect(screen.queryByTestId("cross-source")).toBeNull();
});

it("reassesses a revised claim without discarding other topics", async () => {
  mount();
  await compare();
  const change = (value: string) => fireEvent.change(byId("claim"), { target: { value } });
  change("报价必填");
  click("support");
  click("cell-0-1");
  click("counter");
  click("cell-1-0");
  click("support");
  click("cell-0-0");
  change("报价必填 ");
  expect(byId("cell-0-0")).toHaveTextContent("支持");
  change("报价可选");
  expect(byId("cell-0-0")).toHaveTextContent("待核对");
  expect(byId("cell-0-1")).toHaveTextContent("待核对");
  expect(byId("cell-1-0")).toHaveTextContent("支持");
  click("generate");
  expect(await screen.findByTestId("cross-report")).not.toHaveTextContent("支持与反例并存");
});
