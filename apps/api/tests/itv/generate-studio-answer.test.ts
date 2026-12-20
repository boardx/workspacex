import { describe, expect, it, vi } from "vitest";
import { guard } from "../../src/application/security/permission-filter";
import { StudioSimulator } from "../../src/application/interview/generate-studio-answer";
import type { OwnedStudio, StudioView } from "../../src/application/interview/digital-interview-studio";
import { toOrgId } from "../../src/domain/org-id";

const actor = { userId: "creator", orgId: toOrgId("org-test-sim") };
const request = { interviewId: "itv-1", expectedVersion: 2, member: 0, questionIds: ["common"] };
function fixture() {
  let version = request.expectedVersion;
  const data = {
    title: "工作台",
    mode: "sim" as const,
    tags: [],
    brief: "聚焦协作质量",
    stage: "sim-run",
    summary: { people: 2, done: 1, total: 3, recordings: 0, roster: "" },
    payload: {
      locked: true,
      selected: [0, 1],
      profiles: [
        { role: "产品经理", bio: "产品设计", style: "直接", focus: "结果", limits: "建议需验证" },
        { role: "内控专家" },
      ],
      items: [
        { id: "common", owner: null, text: "谁来决定？" },
        { id: "private", owner: 1, text: "独立提问" },
      ],
      entries: { "0|common": { question: "谁来决定？", a: "取决于采购方" } },
    },
  };
  const get = vi.fn(async (): Promise<OwnedStudio<StudioView>> => ({
    orgId: actor.orgId,
    createdBy: actor.userId,
    orgRole: "consultant",
    teamId: null,
    item: guard({ kind: "interview", id: request.interviewId }, { version, data }),
  }));
  const complete = vi.fn(async (_input: { user: string }) => ({ text: '["先查看申请人的权限和审批流。"]' }));
  const service = new StudioSimulator(
    { get },
    { next: () => "decision" },
    { complete },
    { provider: "test", modelId: "test" },
  );
  return {
    service,
    complete,
    data,
    revise: () => {
      version++;
    },
  };
}
describe("studio simulation", () => {
  it("sends only the owner's chosen persona and specific question, not other participants", async () => {
    const { service, complete } = fixture();
    const result = await service.simulate(actor, { ...request, probe: "谁能变更？" });
    expect(result.items).toEqual([{ questionId: "common", answer: "先查看申请人的权限和审批流。" }]);
    const prompt = complete.mock.calls[0]![0].user;
    expect(prompt).toContain("聚焦协作质量");
    expect(prompt).not.toContain("工作台");
    expect(prompt).toContain("谁能变更？");
    expect(prompt).toContain("取决于采购方");
    expect(prompt).not.toContain("独立提问");
    expect(prompt).not.toContain("内控专家");
  });
  it("checks actor, version, locked state and private questions before calling the provider", async () => {
    const { service, complete, data } = fixture();
    await expect(service.simulate({ ...actor, userId: "someone" }, request)).rejects.toMatchObject({
      code: "NO_INTERVIEW_ACCESS",
    });
    await expect(service.simulate(actor, { ...request, expectedVersion: 1 })).rejects.toMatchObject({
      code: "CONCURRENT_MODIFICATION",
    });
    await expect(service.simulate(actor, { ...request, questionIds: ["private"] })).rejects.toMatchObject({
      code: "DIGITAL_INTERVIEW_INPUT_INVALID",
    });
    data.payload.locked = false;
    await expect(service.simulate(actor, request)).rejects.toMatchObject({
      code: "DIGITAL_INTERVIEW_INPUT_INVALID",
    });
    expect(complete).not.toHaveBeenCalled();
  });
  it("shares in-flight model requests and discards stale answers after a revision", async () => {
    const { service, complete, revise } = fixture();
    await Promise.all([service.simulate(actor, request), service.simulate(actor, request)]);
    expect(complete).toHaveBeenCalledTimes(1);
    complete.mockImplementationOnce(async () => {
      revise();
      return { text: '["旧答复"]' };
    });
    await expect(service.simulate(actor, request)).rejects.toMatchObject({ code: "CONCURRENT_MODIFICATION" });
  });
  it("rejects malformed or incomplete provider output, without a fabricated reply", async () => {
    const { service, complete } = fixture();
    complete.mockResolvedValueOnce({ text: "[]" });
    await expect(service.simulate(actor, request)).rejects.toMatchObject({ code: "AI_GENERATION_UNAVAILABLE" });
  });
});
