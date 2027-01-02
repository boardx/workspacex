import { describe, expect, it, vi } from "vitest";
import { knowledgeGraph as KG } from "@repo/contracts";
import { copyAuthorDecisions } from "../../src/application/knowledge-graph/auto-copy-decisions";
import { buildExtractionBatch } from "../../src/domain/knowledge-graph/extraction";
import { fuseRecall, type RecallClaim } from "../../src/domain/knowledge-graph/recall";
import { selfConstraintLike, selfIntentLike } from "../../src/domain/knowledge-graph/self-intent-claim";
import { toOrgId } from "../../src/domain/org-id";

function makeIdGen() {
  let seq = 0;
  return (prefix: "obj" | "clm" | "edg" | "act") => `${prefix}_${++seq}`;
}

describe("PB09 个人档案维护、转述假设拦截与 decision-supported_by-fact 联合召回", () => {
  it("I-PB-5：引用他人引号内的「我」或假设条件句不得归类为本人自述，也不得从抽取批次产出本人第一人称结论", () => {
    // 1. 契约与领域句式门：假设句与转述句一律排除
    expect(KG.kgProfileSection("fact", "我每周只有周末有空")).toBe("identity");
    expect(KG.kgProfileSection("fact", "假如我每周只有周末有空")).toBeNull();
    expect(KG.kgProfileSection("fact", "我听客户说「我每周只有周末有空」")).toBeNull();
    expect(selfIntentLike("goal", "我的目标是本季度优先保证客户验收")).toBe(true);
    expect(selfIntentLike("goal", "如果我的目标是年底上线，预算就不够")).toBe(false);
    expect(selfIntentLike("preference", "我转述王总原话：我更喜欢线下汇报")).toBe(false);
    expect(selfConstraintLike("fact", "我不能在客户周报里提其他项目")).toBe(true);
    expect(selfConstraintLike("fact", "假设我不能在客户周报里提其他项目")).toBe(false);
    expect(selfConstraintLike("fact", "他说我不能在客户周报里提其他项目")).toBe(false);

    // 2. 抽取批次守卫：即便模型从他人引号原话或假设从句抽出第一人称「我…」，执行器批次也必须剔除该误归属自述
    const quotedMsg = "客户王总在电话里说：“我每周四上午都有内部评审，我的目标是月底结项，我更喜欢当面沟通。”";
    const quotedBatch = buildExtractionBatch({
      threadId: "thr_1",
      messageId: "msg_quoted",
      messageBody: quotedMsg,
      result: {
        entities: [{ name: "王总", kind: "person", aliases: [] }],
        claims: [
          {
            statement: "我每周四上午都有内部评审",
            kind: "fact",
            confidence: 0.9,
            about: [],
            decidedBy: null,
            quote: "我每周四上午都有内部评审",
            timeExpr: null,
          },
          {
            statement: "我的目标是月底结项",
            kind: "goal",
            confidence: 0.9,
            about: [],
            decidedBy: null,
            quote: "我的目标是月底结项",
            timeExpr: null,
          },
          {
            statement: "王总表示月底希望结项",
            kind: "fact",
            confidence: 0.85,
            about: ["王总"],
            decidedBy: null,
            quote: "客户王总在电话里说",
            timeExpr: null,
          },
        ],
      },
      known: [],
      newId: makeIdGen(),
    });
    expect(quotedBatch).not.toBeNull();
    expect(quotedBatch!.claims.map((c) => c.statement)).toEqual(["王总表示月底希望结项"]);

    const hypoMsg = "假如我是财务负责人，我的目标是先把差旅预算砍半。";
    const hypoBatch = buildExtractionBatch({
      threadId: "thr_1",
      messageId: "msg_hypo",
      messageBody: hypoMsg,
      contextBodies: [quotedMsg],
      result: {
        entities: [],
        claims: [
          {
            statement: "我的目标是先把差旅预算砍半",
            kind: "goal",
            confidence: 0.88,
            about: [],
            decidedBy: null,
            quote: "我的目标是先把差旅预算砍半",
            timeExpr: null,
          },
          {
            statement: "我的目标是月底结项",
            kind: "goal",
            confidence: 0.85,
            about: [],
            decidedBy: null,
            quote: "我的目标是月底结项",
            timeExpr: null,
          },
        ],
      },
      known: [],
      newId: makeIdGen(),
    });
    expect(hypoBatch).toBeNull();

    // 3. 本地 4B 模型把说话人「我…」改写为「用户…」时自动还原为「我」，但若原文是谈论产品「用户」则绝不误改
    const speakerProfileBatch = buildExtractionBatch({
      threadId: "thr_1",
      messageId: "msg_speaker_user_prefix",
      messageBody: "我的目标是本季度保住客户验收。我不能在客户周报里提其他项目。",
      result: {
        entities: [],
        claims: [
          {
            statement: "用户的目标是本季度保住客户验收",
            kind: "goal",
            confidence: 0.9,
            about: [],
            decidedBy: null,
            quote: "我的目标是本季度保住客户验收",
            timeExpr: null,
          },
          {
            statement: "用户不能在客户周报里提其他项目",
            kind: "fact",
            confidence: 0.9,
            about: [],
            decidedBy: null,
            quote: "我不能在客户周报里提其他项目",
            timeExpr: null,
          },
        ],
      },
      known: [],
      newId: makeIdGen(),
    });
    expect(speakerProfileBatch!.claims.map((c) => c.statement)).toEqual([
      "我的目标是本季度保住客户验收",
      "我不能在客户周报里提其他项目",
    ]);

    const productUserBatch = buildExtractionBatch({
      threadId: "thr_1",
      messageId: "msg_product_user",
      messageBody: "我今天看反馈表，用户更喜欢新版导出界面。",
      result: {
        entities: [],
        claims: [
          {
            statement: "用户更喜欢新版导出界面",
            kind: "fact",
            confidence: 0.9,
            about: [],
            decidedBy: null,
            quote: "用户更喜欢新版导出界面",
            timeExpr: null,
          },
        ],
      },
      known: [],
      newId: makeIdGen(),
    });
    expect(productUserBatch!.claims.map((c) => c.statement)).toEqual(["用户更喜欢新版导出界面"]);
  });

  it("D-PB-04 / I-PB-6：同一人类消息抽出的 decision 与原因 fact 自动建 supported_by 边、成对复制入个人空间并跨会话联合召回", async () => {
    const decisionMsg = "我们决定把星河项目的客户验收改到周四15:00到16:00，因为客户周四上午临时有内部评审。";
    const batch = buildExtractionBatch({
      threadId: "thr_2",
      messageId: "msg_dec_fact",
      messageBody: decisionMsg,
      result: {
        entities: [{ name: "星河项目", kind: "project", aliases: [] }],
        claims: [
          {
            statement: "我们决定把星河项目的客户验收改到周四15:00到16:00",
            kind: "decision",
            confidence: 0.92,
            about: ["星河项目"],
            decidedBy: null,
            quote: "我们决定把星河项目的客户验收改到周四15:00到16:00",
            timeExpr: null,
          },
          {
            statement: "客户周四上午临时有内部评审",
            kind: "fact",
            confidence: 0.9,
            about: ["星河项目"],
            decidedBy: null,
            quote: "因为客户周四上午临时有内部评审",
            timeExpr: null,
          },
        ],
      },
      known: [],
      newId: makeIdGen(),
    });
    expect(batch).not.toBeNull();
    const decClaim = batch!.claims.find((c) => c.claimKind === "decision")!;
    const factClaim = batch!.claims.find((c) => c.claimKind === "fact")!;
    expect(
      batch!.edges.some(
        (e) =>
          e.srcKind === "claim" &&
          e.srcId === decClaim.id &&
          e.dstKind === "claim" &&
          e.dstId === factClaim.id &&
          e.relation === "supported_by",
      ),
    ).toBe(true);

    // copyAuthorDecisions 同时把决定、同源支撑原因 fact 以及本人第一人称约束 fact 复制进个人空间
    const copiedIds: string[] = [];
    const copiedCount = await copyAuthorDecisions(
      {
        autoCopy: {
          candidates: async () => ({
            author: "u-me",
            fresh: [
              { id: decClaim.id, kind: "decision", statement: "将星河项目的客户验收时间改到周四15:00到16:00" },
              { id: factClaim.id, kind: "fact", statement: factClaim.statement },
              { id: "clm_constraint", kind: "fact", statement: "我不能在客户周报里提其他项目" },
            ],
            personal: [],
          }),
          copy: async (_org, input) => {
            copiedIds.push(input.claimId);
            return `${input.claimId}_p`;
          },
          undo: vi.fn(),
        },
        logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
        newId: () => "act_copy",
      },
      { orgId: toOrgId("org-1"), threadId: "thr_2", messageId: "msg_dec_fact" },
    );
    expect(copiedCount).toBe(3);
    expect(copiedIds).toEqual([decClaim.id, factClaim.id, "clm_constraint"]);

    // 跨会话召回：新个人对话提问「星河验收定在什么时候」，即使与「客户周四上午临时有内部评审」零字面重合，也随决定一并带出
    const sharedSaidAt = "2026-12-31T01:20:00.000Z";
    const candidates: RecallClaim[] = [
      {
        id: "p_dec",
        statement: decClaim.statement,
        kind: "decision",
        triState: "pending",
        saidAt: sharedSaidAt,
        scope: "personal",
      },
      {
        id: "p_reason_fact",
        statement: factClaim.statement,
        kind: "fact",
        triState: "pending",
        saidAt: sharedSaidAt,
        scope: "personal",
      },
      {
        id: "p_unrelated_fact",
        statement: "茶水间咖啡机明天下午维修",
        kind: "fact",
        triState: "pending",
        saidAt: "2026-12-30T09:00:00.000Z",
        scope: "personal",
      },
    ];

    const recalled = fuseRecall({
      query: "星河验收定在什么时候？",
      claims: candidates,
      objects: [],
      graph: [],
      limit: 8,
    });
    const recalledIds = recalled.items.map((i) => i.claim.id);
    expect(recalledIds).toContain("p_dec");
    expect(recalledIds).toContain("p_reason_fact");
    expect(recalledIds).not.toContain("p_unrelated_fact");

    // 4B 本地模型偶发把「决定，理由是…」合并进单条 decision 时，批次确定性拆出支撑 fact 并建 supported_by 边
    const fusedBatch = buildExtractionBatch({
      threadId: "thr_2",
      messageId: "msg_fused_4b",
      messageBody: "我们决定把星河项目的客户验收改到周四15:00到16:00。原因是凌云网关周四上午有断网演练。",
      result: {
        entities: [{ name: "星河项目", kind: "project", aliases: [] }],
        claims: [
          {
            statement: "公司决定将星河项目的客户验收时间改为周四下午15:00至16:00，理由是凌云网关在周四上午有断网演练。",
            kind: "decision",
            confidence: 0.9,
            about: ["星河项目"],
            decidedBy: null,
            quote: "我们决定把星河项目的客户验收改到周四15:00到16:00。原因是凌云网关周四上午有断网演练。",
            timeExpr: null,
          },
        ],
      },
      known: [],
      newId: makeIdGen(),
    });
    expect(fusedBatch).not.toBeNull();
    expect(fusedBatch!.claims.map((c) => c.claimKind)).toEqual(["decision", "fact"]);
    expect(fusedBatch!.edges.some((e) => e.relation === "supported_by")).toBe(true);
  });
});
