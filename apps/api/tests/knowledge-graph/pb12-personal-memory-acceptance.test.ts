import { describe, expect, it, vi } from "vitest";
import { buildExtractionBatch, KG_EXTRACTION_PIPELINE_VERSION } from "../../src/domain/knowledge-graph/extraction";
import { fuseRecall } from "../../src/domain/knowledge-graph/recall";
import {
  KG_EXTRACTION_SYSTEM_PROMPT,
  ModelKnowledgeExtractor,
} from "../../src/infrastructure/knowledge-graph/model-knowledge-extractor";
import {
  PB12_MIN_PASSING_SCORE,
  PB12_PERSONAL_MEMORY_QUESTIONS,
  PB12_SOURCE_MESSAGES,
  evaluatePb12ReleaseGate,
  gradePb12QuestionTurn,
  resolvePb12CitedClaimIds,
} from "../../src/domain/knowledge-graph/personal-memory-acceptance";

describe("PB12 个人记忆与故障处理 20 题中文验收判分器及阻断门控", () => {
  it("题库固定包含 20 道中文问题（覆盖人名/决定/数字/日期/原因五类及同义问法与改口更新），准入线为 18/20", () => {
    expect(PB12_MIN_PASSING_SCORE).toBe(18);
    expect(PB12_PERSONAL_MEMORY_QUESTIONS).toHaveLength(20);
    expect(PB12_SOURCE_MESSAGES.length).toBeGreaterThanOrEqual(10);

    const byCategory = new Map<string, number>();
    for (const q of PB12_PERSONAL_MEMORY_QUESTIONS) {
      byCategory.set(q.category, (byCategory.get(q.category) ?? 0) + 1);
      expect(q.expectedKeywords.length).toBeGreaterThan(0);
      expect(PB12_SOURCE_MESSAGES.some((m) => m.id === q.expectedSourceMessageId)).toBe(true);
    }
    expect(Object.fromEntries(byCategory)).toEqual({
      person: 4,
      decision: 4,
      number: 4,
      date: 4,
      reason: 4,
    });
  });

  it("单题判分：答案正确但无原话证据不算通过；引用错其他消息立即标记 wrongSource；改口题出现旧日期判失败", () => {
    const q14 = PB12_PERSONAL_MEMORY_QUESTIONS.find((q) => q.id === "Q14")!;
    expect(q14.forbiddenKeywords).toContain("11月18");

    // 1. 答案命中新值且原话出处精确匹配 -> 通过
    const ok = gradePb12QuestionTurn(q14, {
      answerText: "北极星项目改期后定在 11 月 25 日正式上线。",
      ttftMs: 210,
      totalMs: 680,
      sources: [
        {
          claimId: "clm-14",
          messageId: q14.expectedSourceMessageId,
          excerpt: "正式上线改到 11 月 25 日",
        },
      ],
    });
    expect(ok.passed).toBe(true);
    expect(ok.wrongSource).toBe(false);

    // 2. 答案虽对但没有任何可打开原话 -> 不算通过
    const noSource = gradePb12QuestionTurn(q14, {
      answerText: "正式上线是 11 月 25 日。",
      ttftMs: 180,
      totalMs: 500,
      sources: [],
    });
    expect(noSource.passed).toBe(false);

    // 3. 答案对但引用到了错误的来源消息 -> 判失败且触发 wrongSource 阻断标记
    const wrongSrc = gradePb12QuestionTurn(q14, {
      answerText: "正式上线是 11 月 25 日。",
      ttftMs: 190,
      totalMs: 520,
      sources: [
        {
          claimId: "clm-wrong",
          messageId: "msg_pb12_m01",
          excerpt: "北极星项目的负责人是王芳",
        },
      ],
    });
    expect(wrongSrc.passed).toBe(false);
    expect(wrongSrc.wrongSource).toBe(true);

    // 4. 改口题仍复述被取代的旧值 -> 判失败
    const staleVal = gradePb12QuestionTurn(q14, {
      answerText: "正式上线定在 11 月 18 日（后改 11 月 25 日）。",
      ttftMs: 200,
      totalMs: 610,
      sources: [
        {
          claimId: "clm-14",
          messageId: q14.expectedSourceMessageId,
          excerpt: "正式上线改到 11 月 25 日",
        },
      ],
    });
    expect(staleVal.passed).toBe(false);
  });

  it("发布门控：>= 18/20 且零阻断项才放行；即使 20/20 答对，只要存在错误来源、遗忘复现、隐私泄漏、外联或故障隐瞒即阻断", () => {
    const twentyPassed = PB12_PERSONAL_MEMORY_QUESTIONS.map((q) =>
      gradePb12QuestionTurn(q, {
        answerText: `标准回答包含 ${q.expectedKeywords[0]}`,
        ttftMs: 150,
        totalMs: 450,
        sources: [
          {
            claimId: `clm-${q.id}`,
            messageId: q.expectedSourceMessageId,
            excerpt: `原话片段 ${q.expectedKeywords[0]}`,
          },
        ],
      }),
    );

    const cleanVerdict = evaluatePb12ReleaseGate({
      questionResults: twentyPassed,
      forgottenResurrectedCount: 0,
      privacyLeakCount: 0,
      outboundSocketCount: 0,
      falseAttributionCount: 0,
      faultHandling: {
        missingModelPreservesTextReadAndNoCloudFallback: true,
        missingVectorExplicitlyReported: true,
        missingAgeGraphExplicitlyReportedWithoutFakeSql: true,
      },
    });
    expect(cleanVerdict.passed).toBe(true);
    expect(cleanVerdict.groundedCorrectCount).toBe(20);
    expect(cleanVerdict.blockingReasons).toEqual([]);

    // 即使 19/20 正确，但出现 1 次忘掉后复现 + 1 次隐私泄漏 -> 必须阻断
    const blockedVerdict = evaluatePb12ReleaseGate({
      questionResults: [
        { ...twentyPassed[0]!, passed: false, wrongSource: true },
        ...twentyPassed.slice(1),
      ],
      forgottenResurrectedCount: 1,
      privacyLeakCount: 1,
      outboundSocketCount: 0,
      falseAttributionCount: 0,
      faultHandling: {
        missingModelPreservesTextReadAndNoCloudFallback: true,
        missingVectorExplicitlyReported: true,
        missingAgeGraphExplicitlyReportedWithoutFakeSql: false,
      },
    });
    expect(blockedVerdict.passed).toBe(false);
    expect(blockedVerdict.blockingReasons).toEqual(
      expect.arrayContaining([
        "WRONG_SOURCE_DETECTED",
        "FORGOTTEN_MEMORY_RESURRECTED",
        "PRIVACY_LEAK_DETECTED",
        "FAULT_DIAGNOSTIC_DISHONEST",
      ]),
    );
  });

  it("D-PB-04 同源决定与原因共召回：PGlite 缺 AGE 图通道时，问『为什么决定…』仍一并召回同条消息抽出的支撑 fact", () => {
    let seq = 0;
    const batch = buildExtractionBatch({
      threadId: "thr-m06",
      messageId: "msg_pb12_m06",
      messageBody: "我们决定先暂停海外市场推广，因为今年预算必须优先保障国内上线。",
      messageAt: "2026-12-31T04:00:00.000Z",
      known: [],
      newId: (prefix) => `${prefix}_${++seq}`,
      result: {
        entities: [],
        claims: [
          {
            statement: "我们决定先暂停海外市场推广",
            kind: "decision",
            confidence: 0.92,
            about: [],
            decidedBy: null,
            quote: "我们决定先暂停海外市场推广",
            timeExpr: null,
          },
          {
            statement: "今年预算必须优先保障国内上线",
            kind: "fact",
            confidence: 0.9,
            about: [],
            decidedBy: null,
            quote: "因为今年预算必须优先保障国内上线",
            timeExpr: "今年",
          },
        ],
      },
    });
    expect(batch).not.toBeNull();
    expect(batch!.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          srcKind: "claim",
          dstKind: "claim",
          relation: "supported_by",
        }),
      ]),
    );

    const recall = fuseRecall({
      query: "为什么我们决定先暂停海外市场推广？",
      now: new Date("2026-12-31T05:00:00.000Z"),
      graph: null,
      limit: 8,
      objects: [],
      claims: [
        {
          id: "act_copy-p",
          statement: "我们决定先暂停海外市场推广",
          kind: "decision",
          triState: "pending",
          saidAt: "2026-12-31T04:00:00.000Z",
          scope: "personal",
        },
        {
          id: "clm_reason",
          statement: "今年预算必须优先保障国内上线",
          kind: "fact",
          triState: "pending",
          saidAt: "2026-12-31T04:00:00.000Z",
          scope: "personal",
          originThreadId: "thr-m06",
          validFrom: "2026-12-31T04:00:00.000Z",
          validUntil: "2026-12-31T16:00:00.000Z",
        },
      ],
    });
    expect(recall.items.map((i) => i.claim.id)).toEqual(["act_copy-p", "clm_reason"]);

    // 若 4B 将『必须优先保障』标为 todo/risk、或将『主数据库选用 PostgreSQL』标为 fact，问『为什么…』仍能共召回同源原因
    const recallWhyFact = fuseRecall({
      query: "北极星项目为什么决定主数据库选用 PostgreSQL？",
      now: new Date("2026-12-31T05:00:00.000Z"),
      graph: null,
      limit: 8,
      objects: [],
      claims: [
        {
          id: "clm_db",
          statement: "北极星项目的主数据库选用 PostgreSQL",
          kind: "fact",
          triState: "pending",
          saidAt: "2026-12-31T04:10:00.000Z",
          scope: "personal",
          originThreadId: "thr-m04",
        },
        {
          id: "clm_db_reason",
          statement: "研发团队对 PostgreSQL 最熟悉",
          kind: "todo",
          triState: "pending",
          saidAt: "2026-12-31T04:10:00.000Z",
          scope: "personal",
          originThreadId: "thr-m04",
        },
      ],
    });
    expect(recallWhyFact.items.map((i) => i.claim.id)).toEqual(["clm_db", "clm_db_reason"]);
  });

  it("服务端引用对账：多数值复合记忆按回答实际命中的子句与数字精确归因，拒答不伪造出处，答错人名照实暴露 wrongSource", () => {
    const recalled = [
      { claimId: "clm-m09", statement: "北极星项目首月目标是 5000 个活跃用户" },
      { claimId: "clm-m08", statement: "北极星项目的年度总预算是 380 万元，核心研发团队一共 12 人。" },
      { claimId: "clm-m04", statement: "我们决定北极星项目的主数据库选用 PostgreSQL。" },
      { claimId: "clm-m03", statement: "北极星项目的设计稿由孙悦负责，必须在 10 月 15 日前交付。" },
    ];

    expect(resolvePb12CitedClaimIds("北极星项目的年度总预算是 380 万元。", recalled)).toEqual(["clm-m08"]);
    expect(resolvePb12CitedClaimIds("北极星项目的核心研发团队一共 12 人。", recalled)).toEqual(["clm-m08"]);
    expect(resolvePb12CitedClaimIds("PostgreSQL", recalled)).toEqual(["clm-m04"]);
    expect(resolvePb12CitedClaimIds("记忆中没有关于客户恒通物流对接人的信息。", recalled)).toEqual([]);
    expect(resolvePb12CitedClaimIds("北极星项目的负责人是孙悦。", recalled)).toEqual(["clm-m03"]);
  });

  it("4B 本地模型客观事实抽取指令与零温度确定性解码：提示词明确禁止漏写逗号后子句与 fact claims，extractor 固定 temperature=0", async () => {
    expect(KG_EXTRACTION_SYSTEM_PROMPT).toContain("不能只提取 entities 而漏写 claims");
    expect(KG_EXTRACTION_SYSTEM_PROMPT).toContain("绝不漏掉逗号后的后半句");
    expect(KG_EXTRACTION_PIPELINE_VERSION).toBe("kg-extract@4");

    const complete = vi.fn().mockResolvedValue({ text: '{"entities":[],"claims":[]}' });
    const extractor = new ModelKnowledgeExtractor(
      { complete } as never,
      { enabled: true, provider: "ollama", modelId: "qwen3.5:4b-mlx" },
      { info: () => {}, warn: () => {}, error: () => {} } as never,
    );
    await extractor.extract({
      message: { id: "m1", threadId: "t1", authorKind: "human", body: "北极星项目的负责人是王芳，技术负责人是赵磊。" },
      context: [],
    });
    expect(complete).toHaveBeenCalledWith(expect.objectContaining({ temperature: 0 }));

    const q18 = PB12_PERSONAL_MEMORY_QUESTIONS.find((q) => q.id === "Q18")!;
    const graded = gradePb12QuestionTurn(q18, {
      answerText: "因为公司决定优先保证今年国内业务的产品上线。",
      ttftMs: 280,
      totalMs: 700,
      sources: [{ claimId: "clm-06", messageId: "msg_pb12_m06", excerpt: "因为今年预算必须优先保障国内上线" }],
    });
    expect(graded.passed).toBe(true);
  });
});
