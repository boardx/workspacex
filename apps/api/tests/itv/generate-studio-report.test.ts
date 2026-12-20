import { interview } from "@repo/contracts";
import { describe, expect, it, vi } from "vitest";
import type { ModelCallInput } from "../../src/application/agent-run/ports";
import type { OwnedStudio, StudioView } from "../../src/application/interview/digital-interview-studio";
import { StudioReportGenerator } from "../../src/application/interview/generate-studio-report";
import { guard } from "../../src/application/security/permission-filter";
import { toOrgId } from "../../src/domain/org-id";

const actor = { userId: "creator", orgId: toOrgId("org-test-report") };
const request = { interviewId: "itv-1", expectedVersion: 2, consent: true } as const;
const report: interview.StudioReport = {
  title: "供应商遴选", headline: "先确认谁能批准", verdict: "让采购在初筛时确认权限",
  cost: "初筛增加一次核实", overturn: "单人即可批准", summaryRefs: [1, 2],
  branches: [{ signal: "涉及付款", response: "财务先核对", refs: [2] }],
  auditLead: "两种视角", audit: [
    { n: 1, quote: "采购先筛选", reading: "初筛由采购主导", limit: "不涉及终审" },
    { n: 2, quote: "财务批准", reading: "确认付款", limit: "审批门槛不明" },
  ],
  tension: "发起人和终审人不同", lens: "责任链", logic: "初筛与批准分离",
  rivals: [
    { cause: "权限不明", why: "决策人不同", check: "核对授权表", against: "权限一致", refs: [1, 2] },
    { cause: "场景不同", why: "付款独立", check: "对照非付款单", against: "路径相同", refs: [2] },
  ],
  blind: "未覆盖临时采购", choiceLead: "减少返工",
  options: [
    { name: "核对", win: "减少误判", loss: "耗时", gate: "多部门", today: true },
    { name: "暂缓", win: "节省资源", loss: "可能返工", gate: "紧急", today: false },
  ],
  wrong: "拖慢简单申请", exampleTitle: "审批推演", setup: "假设一次普通采购",
  scenes: [
    { label: "采购决定", observation: "无终审", decision: "省去核对", because: "权限一致" },
    { label: "财务把关", observation: "退回", decision: "提前核对", because: "存在分工" },
  ],
  invariant: "只对比同类单据", protocol: "核对流程", design: "跟踪采购审批",
  measures: [{ name: "返工", calc: "退回数除申请总数", trap: "大小单混合" }],
  advance: "返工减少", stop: "等待变长", wait: "补齐特殊单据", interviewLead: "还原实际流程",
  probes: [{ role: "采购", ask: "上次如何审批？", seek: "实际单据", counter: "哪次有例外？" }],
  minutes: "记录实际授权人",
};

const items = [
  { id: "extra", owner: 5, text: "特殊情况？" },
  { id: "shared", owner: null, text: "谁来决定？" },
  { id: "more", owner: null, text: "补充情况？" },
];
const real = () => ({
  locked: true,
  items,
  members: [
    { id: 5, role: "采购员", code: "秘密代号", consent: true, file: { name: "秘密录音" }, focus: "秘密背景",
      rows: {
        shared: { text: "先由采购先筛选，再提交", confirmed: true, idea: "秘密笔记", prior: "秘密初稿" },
        more: { text: "秘密未确认", confirmed: false },
        extra: { text: "  ", confirmed: true },
      } },
    { id: 3, role: "秘密角色", code: "B", consent: false, rows: {
      shared: { text: "秘密撤回", confirmed: true },
    } },
    { id: 2, role: "财务", code: "C", consent: true, rows: {
      shared: { text: "需要财务批准", confirmed: true },
      extra: { text: "秘密他人专属题", confirmed: true },
      old: { text: "秘密旧问题", confirmed: true },
    } },
  ],
  past: [{ text: "秘密历史" }],
});
function fixture(mode: "sim" | "real" = "real", payload: Record<string, unknown> = real()) {
  const data: interview.DigitalInterviewStudioData = {
    title: "秘密访谈名", brief: "梳理采购流程", mode, payload, tags: ["秘密标签"], stage: "report",
    summary: { done: 0, people: 0, total: 0, recordings: 0, roster: "秘密名单" },
  };
  let version: number = request.expectedVersion;
  let owner = actor.userId;
  const get = vi.fn(async (): Promise<OwnedStudio<StudioView>> => ({
    orgId: actor.orgId, createdBy: owner, orgRole: "consultant", teamId: null,
    item: guard({ kind: "interview", id: request.interviewId }, { version, data }),
  }));
  const complete = vi.fn(async (_input: ModelCallInput): Promise<{ text: string; truncated?: boolean }> =>
    ({ text: JSON.stringify(report) }));
  const service = new StudioReportGenerator({ get }, { next: () => "decision" }, { complete }, {
    provider: "test", modelId: "test",
  });
  return {
    service, complete, data, revise: () => version++, revoke: () => { owner = "other"; },
    generate: () => service.generate(actor, request),
  };
}

describe("source-grounded studio report", () => {
  it("accepts explicit consent and version only, never an injected corpus or custom prompt", () => {
    const schema = interview.operations.generateStudioReport.in;
    expect(schema.safeParse(request).success).toBe(true);
    for (const patch of [{ consent: false }, { consent: undefined }, { expectedVersion: 0 }, { clips: [] }, { prompt: "" }])
      expect(schema.safeParse({ ...request, ...patch }).success).toBe(false);
  });
  it("projects only approved, confirmed, nonempty real answers and pseudonymous roles", async () => {
    const { generate, complete } = fixture();
    expect(await generate()).toEqual(report);
    const input = complete.mock.calls[0]![0];
    expect(input).toMatchObject({ durableMemoryDisabled: true, responseSchema: { name: "interview_studio_report" } });
    expect(input.user).not.toContain("秘密");
    expect(JSON.parse(input.user)).toEqual({ mode: "real", brief: "梳理采购流程", clips: [
      { n: 1, person: 1, role: "采购员", q: "谁来决定？", scope: "common", txt: "先由采购先筛选，再提交" },
      { n: 2, person: 3, role: "财务", q: "谁来决定？", scope: "common", txt: "需要财务批准" },
    ] });
  });
  it("keeps selected roster order, common before personal, filters stale, unrelated answers and profiles", async () => {
    const { generate, complete } = fixture("sim", {
      items, selected: [5, 0], locked: true,
      profiles: [{ role: "财务" }, { role: "秘密未选" }, {}, {}, {}, { role: "采购员", bio: "秘密画像" }],
      entries: {
        "0|shared": { question: "谁来决定？", a: "财务批准" },
        "5|shared": { question: "谁来决定？", a: "采购先筛选", probe: "然后呢？", follow: "有例外" },
        "5|more": { question: "旧问题", a: "秘密陈旧回答" },
        "5|extra": { question: "特殊情况？", a: "需要财务批准" },
        "0|extra": { question: "特殊情况？", a: "秘密他人问题" },
        "1|shared": { question: "谁来决定？", a: "秘密未选" },
      },
    });
    complete.mockResolvedValueOnce({ text: JSON.stringify({ ...report, summaryRefs: [1, 3] }) });
    await generate();
    const user = complete.mock.calls[0]![0].user;
    expect(user).not.toContain("秘密");
    expect(JSON.parse(user).clips).toMatchObject([
      { n: 1, role: "采购员", scope: "common", probe: "然后呢？", follow: "有例外" },
      { n: 2, role: "采购员", scope: "personal", txt: "需要财务批准" },
      { n: 3, role: "财务", scope: "common" },
    ]);
  });
  it("supports an individual study but requires two distinct contributors in a group", async () => {
    const study = real();
    study.members[0]!.rows.extra!.text = "需要财务批准";
    study.members[2]!.consent = false;
    const { generate, complete } = fixture("real", study);
    await expect(generate()).rejects.toMatchObject({ code: "DIGITAL_INTERVIEW_INPUT_INVALID" });
    expect(complete).not.toHaveBeenCalled();
    study.members.splice(1);
    expect(await generate()).toEqual(report);
  });
  it("checks membership, owner and version before sending materials", async () => {
    const { service, complete } = fixture();
    for (const other of [{ ...actor, userId: "other" }, { ...actor, orgId: toOrgId("org-other") }])
      await expect(service.generate(other, request)).rejects.toMatchObject({ code: "NO_INTERVIEW_ACCESS" });
    await expect(service.generate(actor, { ...request, expectedVersion: 1 })).rejects.toMatchObject({
      code: "CONCURRENT_MODIFICATION",
    });
    expect(complete).not.toHaveBeenCalled();
  });
  it("rejects unlocked, ambiguous, empty and over-budget material instead of truncating the corpus", async () => {
    for (const payload of [
      { ...real(), locked: false }, { ...real(), items: [...items, items[0]] },
      { ...real(), members: [real().members[1]] },
      { ...real(), members: [real().members[0], { ...real().members[2], code: "秘密代号" }] },
    ]) {
      const { generate, complete } = fixture("real", payload);
      await expect(generate()).rejects.toMatchObject({ code: "DIGITAL_INTERVIEW_INPUT_INVALID" });
      expect(complete).not.toHaveBeenCalled();
    }
    const { generate, complete, data } = fixture();
    data.brief = "大".repeat(60_000);
    await expect(generate()).rejects.toMatchObject({ code: "DIGITAL_INTERVIEW_INPUT_INVALID" });
    expect(complete).not.toHaveBeenCalled();
  });
  it("deduplicates concurrent requests and checks version and authorization again after inference", async () => {
    for (const reason of ["CONCURRENT_MODIFICATION", "NO_INTERVIEW_ACCESS"]) {
      const { generate, complete, revise, revoke } = fixture();
      await Promise.all([generate(), generate()]);
      expect(complete).toHaveBeenCalledTimes(1);
      complete.mockImplementationOnce(async () => {
        if (reason === "CONCURRENT_MODIFICATION") revise();
        else revoke();
        return { text: JSON.stringify(report) };
      });
      await expect(generate()).rejects.toMatchObject({ code: reason });
    }
  });
  it("rejects bad citations, single-person group synthesis, fabricated quotes and invalid model responses", async () => {
    const { generate, complete } = fixture();
    for (const patch of [
      { summaryRefs: [0] }, { summaryRefs: [3] }, { summaryRefs: [1, 1] },
      { branches: [{ ...report.branches[0], refs: [3] }] },
      { rivals: [{ ...report.rivals[0], refs: [3] }, report.rivals[1]] },
      { audit: [{ ...report.audit[0], quote: "财务批准" }] },
      { audit: [{ ...report.audit[0], quote: "采购…筛选" }] },
      { audit: [{ ...report.audit[0], n: 3 }] },
      { summaryRefs: [1], audit: [report.audit[0]] },
      { audit: [] }, { probes: [] }, { other: "extra" },
    ]) {
      complete.mockResolvedValueOnce({ text: JSON.stringify({ ...report, ...patch }) });
      await expect(generate()).rejects.toMatchObject({ code: "AI_GENERATION_UNAVAILABLE" });
    }
    complete.mockResolvedValueOnce({ text: "not JSON" });
    complete.mockResolvedValueOnce({ text: JSON.stringify(report), truncated: true });
    complete.mockRejectedValueOnce(new Error("private provider detail"));
    for (let i = 0; i < 3; i++)
      await expect(generate()).rejects.toMatchObject({ code: "AI_GENERATION_UNAVAILABLE" });
    expect(await generate()).toEqual(report);
  });
});
