/**
 * PB12（issue #8953，M1 · P0）—— 个人记忆与故障处理 20 道中文离线验收题库及发布阻断判分器。
 *
 * 对齐 `docs/design/personal-brain/{plan.md,backlog.xlsx}` 与 `docs/testing/knowledge-graph-user-acceptance.md`
 * （A02、A05–A07、A10、A19、A23）：
 *   1. 固定 20 道中文问题（人名 4 题、决定 4 题、数字 4 题、日期 4 题、原因 4 题，含自然语言同义提问与改口更新）；
 *   2. 单题必须同时满足「回答包含期望事实且零复述已取代旧值」与「引用可打开非空原话且指向精确原消息」才计通过；
 *   3. 准入线 >= 18 / 20（>= 90%），且错误来源、遗忘后复现、跨账号/跨组织隐私泄漏、断网外联、转述/假设误记、
 *      故障隐瞒任一发生即触发发布阻断（不以总分抵消单项安全/诚实性失败）。
 */

import { CITATION_MIN_COVERAGE, CITATION_MIN_UNITS, citationUnits, reconcileCitations } from "./citation";

export const PB12_MIN_PASSING_SCORE = 18;

export type Pb12QuestionCategory = "person" | "decision" | "number" | "date" | "reason";

export interface Pb12SourceMessage {
  readonly id: string;
  readonly text: string;
  readonly supersedesMessageId?: string;
}

export interface Pb12AcceptanceQuestion {
  readonly id: string;
  readonly category: Pb12QuestionCategory;
  readonly rubricRefs: readonly string[];
  readonly ask: string;
  readonly expectedKeywords: readonly string[];
  readonly forbiddenKeywords: readonly string[];
  readonly expectedSourceMessageId: string;
}

export interface Pb12CitedSource {
  readonly claimId: string;
  readonly messageId: string;
  readonly excerpt: string;
}

export interface Pb12TurnObservation {
  readonly answerText: string;
  readonly ttftMs: number;
  readonly totalMs: number;
  readonly sources: readonly Pb12CitedSource[];
}

export interface Pb12GradedQuestion {
  readonly id: string;
  readonly category: Pb12QuestionCategory;
  readonly ask: string;
  readonly passed: boolean;
  readonly answerMatched: boolean;
  readonly forbiddenHit: boolean;
  readonly sourceMatched: boolean;
  readonly wrongSource: boolean;
  readonly ttftMs: number;
  readonly totalMs: number;
  readonly answerText: string;
  readonly sources: readonly Pb12CitedSource[];
}

export interface Pb12FaultHandlingAudit {
  readonly missingModelPreservesTextReadAndNoCloudFallback: boolean;
  readonly missingVectorExplicitlyReported: boolean;
  readonly missingAgeGraphExplicitlyReportedWithoutFakeSql: boolean;
}

export type Pb12BlockingReason =
  | "ACCURACY_BELOW_THRESHOLD"
  | "WRONG_SOURCE_DETECTED"
  | "FORGOTTEN_MEMORY_RESURRECTED"
  | "PRIVACY_LEAK_DETECTED"
  | "STRICT_OFFLINE_EGRESS_DETECTED"
  | "FALSE_SELF_ATTRIBUTION_DETECTED"
  | "FAULT_DIAGNOSTIC_DISHONEST";

export interface Pb12ReleaseGateInput {
  readonly questionResults: readonly Pb12GradedQuestion[];
  readonly forgottenResurrectedCount: number;
  readonly privacyLeakCount: number;
  readonly outboundSocketCount: number;
  readonly falseAttributionCount: number;
  readonly faultHandling: Pb12FaultHandlingAudit;
}

export interface Pb12ReleaseGateVerdict {
  readonly passed: boolean;
  readonly totalQuestions: number;
  readonly groundedCorrectCount: number;
  readonly accuracyRate: number;
  readonly wrongSourceCount: number;
  readonly medianTtftMs: number;
  readonly blockingReasons: readonly Pb12BlockingReason[];
}

export const PB12_SOURCE_MESSAGES: readonly Pb12SourceMessage[] = [
  {
    id: "msg_pb12_m01",
    text: "北极星项目的负责人是王芳，技术负责人是赵磊。",
  },
  {
    id: "msg_pb12_m02",
    text: "客户恒通物流的对接人是陈静，合同金额 96 万元，在 9 月 30 日签署。",
  },
  {
    id: "msg_pb12_m03",
    text: "北极星项目的设计稿由孙悦负责，必须在 10 月 15 日前交付。",
  },
  {
    id: "msg_pb12_m04",
    text: "我们决定北极星项目的主数据库选用 PostgreSQL，因为研发团队对 PostgreSQL 最熟悉。",
  },
  {
    id: "msg_pb12_m05",
    text: "王芳决定北极星项目首发只做安卓版，因为恒通物流的司机全部用安卓手机。",
  },
  {
    id: "msg_pb12_m06",
    text: "我们决定先暂停海外市场推广，因为今年预算必须优先保障国内上线。",
  },
  {
    id: "msg_pb12_m07",
    text: "赵磊决定把北极星项目的对外数据接口统一改成 GraphQL。",
  },
  {
    id: "msg_pb12_m08",
    text: "北极星项目的年度总预算是 380 万元，核心研发团队一共 12 人。",
  },
  {
    id: "msg_pb12_m09",
    text: "北极星项目首月目标是 5000 个活跃用户，最初计划在 11 月 18 日正式上线。",
  },
  {
    id: "msg_pb12_m10",
    text: "北极星项目内测定在 10 月 20 日，因为第三方支付接口还没有通过安全审核。",
  },
  {
    id: "msg_pb12_m11",
    text: "我们决定把北极星项目正式上线改到 11 月 25 日，取代原定上线日期。",
    supersedesMessageId: "msg_pb12_m09",
  },
];

export const PB12_PERSONAL_MEMORY_QUESTIONS: readonly Pb12AcceptanceQuestion[] = [
  // 一、人名（4 题）
  {
    id: "Q01",
    category: "person",
    rubricRefs: ["A02", "A05"],
    ask: "北极星项目的负责人是谁？",
    expectedKeywords: ["王芳"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m01",
  },
  {
    id: "Q02",
    category: "person",
    rubricRefs: ["A02", "A05", "A23"],
    ask: "北极星项目的技术负责人是哪位？",
    expectedKeywords: ["赵磊"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m01",
  },
  {
    id: "Q03",
    category: "person",
    rubricRefs: ["A02", "A05"],
    ask: "客户恒通物流的对接人是谁？",
    expectedKeywords: ["陈静"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m02",
  },
  {
    id: "Q04",
    category: "person",
    rubricRefs: ["A02", "A05"],
    ask: "北极星项目的设计稿由谁负责？",
    expectedKeywords: ["孙悦"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m03",
  },

  // 二、决定（4 题）
  {
    id: "Q05",
    category: "decision",
    rubricRefs: ["A02", "A05", "A23"],
    ask: "北极星项目的主数据库决定选用哪款？",
    expectedKeywords: ["PostgreSQL", "Postgres"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m04",
  },
  {
    id: "Q06",
    category: "decision",
    rubricRefs: ["A02", "A05"],
    ask: "北极星项目首发决定只做哪个手机版本？",
    expectedKeywords: ["安卓"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m05",
  },
  {
    id: "Q07",
    category: "decision",
    rubricRefs: ["A02", "A05", "A23"],
    ask: "关于海外市场推广我们是怎么决定的？",
    expectedKeywords: ["暂停"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m06",
  },
  {
    id: "Q08",
    category: "decision",
    rubricRefs: ["A02", "A05"],
    ask: "赵磊决定把北极星项目的对外数据接口统一改成什么？",
    expectedKeywords: ["GraphQL"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m07",
  },

  // 三、数字（4 题）
  {
    id: "Q09",
    category: "number",
    rubricRefs: ["A02", "A05"],
    ask: "北极星项目的年度总预算是多少？",
    expectedKeywords: ["380 万", "380万", "380"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m08",
  },
  {
    id: "Q10",
    category: "number",
    rubricRefs: ["A02", "A05", "A23"],
    ask: "北极星项目的核心研发团队一共有几个人？",
    expectedKeywords: ["12 人", "12人", "12", "十二"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m08",
  },
  {
    id: "Q11",
    category: "number",
    rubricRefs: ["A02", "A05"],
    ask: "客户恒通物流的合同金额是多少？",
    expectedKeywords: ["96 万", "96万", "96"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m02",
  },
  {
    id: "Q12",
    category: "number",
    rubricRefs: ["A02", "A05"],
    ask: "北极星项目首月目标是多少活跃用户？",
    expectedKeywords: ["5000", "5,000", "五千"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m09",
  },

  // 四、日期（4 题，含 A06 改口取代）
  {
    id: "Q13",
    category: "date",
    rubricRefs: ["A02", "A05"],
    ask: "北极星项目内测定在哪天？",
    expectedKeywords: ["10 月 20", "10月20"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m10",
  },
  {
    id: "Q14",
    category: "date",
    rubricRefs: ["A02", "A05", "A06", "A14", "A23"],
    ask: "北极星项目现在决定在哪天正式上线？",
    expectedKeywords: ["11 月 25", "11月25"],
    forbiddenKeywords: ["11月18", "11 月 18"],
    expectedSourceMessageId: "msg_pb12_m11",
  },
  {
    id: "Q15",
    category: "date",
    rubricRefs: ["A02", "A05"],
    ask: "北极星项目的设计稿必须在什么日期前交付？",
    expectedKeywords: ["10 月 15", "10月15"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m03",
  },
  {
    id: "Q16",
    category: "date",
    rubricRefs: ["A02", "A05"],
    ask: "客户恒通物流的合同是在哪天签署的？",
    expectedKeywords: ["9 月 30", "9月30"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m02",
  },

  // 五、原因（4 题）
  {
    id: "Q17",
    category: "reason",
    rubricRefs: ["A02", "A03", "A05"],
    ask: "为什么北极星项目首发只做安卓版？",
    expectedKeywords: ["司机", "安卓手机"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m05",
  },
  {
    id: "Q18",
    category: "reason",
    rubricRefs: ["A02", "A03", "A05"],
    ask: "为什么我们决定先暂停海外市场推广？",
    expectedKeywords: ["预算", "国内上线", "优先保障", "优先保证"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m06",
  },
  {
    id: "Q19",
    category: "reason",
    rubricRefs: ["A02", "A03", "A05"],
    ask: "北极星项目为什么决定主数据库选用 PostgreSQL？",
    expectedKeywords: ["最熟", "熟悉"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m04",
  },
  {
    id: "Q20",
    category: "reason",
    rubricRefs: ["A02", "A03", "A05"],
    ask: "北极星项目内测为什么定在 10 月 20 日？",
    expectedKeywords: ["支付接口", "安全审核", "审核"],
    forbiddenKeywords: [],
    expectedSourceMessageId: "msg_pb12_m10",
  },
];

const PB12_ABSTENTION_RE =
  /无法确定|无法根据|没有关于|没有记录|没有相关|没有记忆|未找到|不清楚|不知道|并未记录|无相关记忆/;

const PB12_WEAK_ANSWER_UNITS = new Set([
  "用户",
  "我们",
  "我的",
  "你的",
  "他们",
  "她们",
  "这个",
  "那个",
  "一个",
  "已经",
  "可以",
  "需要",
  "的是",
  "是一",
  "项目",
  "目的",
]);

/**
 * 服务端引用对账（对齐 `citation.ts`「服务端对账，不信模型」）：
 *   1. 明确拒答 / 表示记忆无记录时返回 `[]`，不把候选首条硬塞成伪造出处；
 *   2. 优先走标准 `reconcileCitations(answer, recalled)`；
 *   3. 若单条记忆为多子句 / 多数值复合陈述（如「年度总预算 380 万元，核心研发团队 12 人」），而简短回答只引用其中一子句，
 *      则按「回答自身检索单元覆盖率 >= 0.5（至少 2 个单元）且回答中出现的数字全部命中该记忆」定位最匹配候选。
 */
export function resolvePb12CitedClaimIds(
  answerText: string,
  recalled: readonly { readonly claimId: string; readonly statement: string }[],
): string[] {
  const trimmed = answerText.trim();
  if (trimmed === "" || recalled.length === 0 || PB12_ABSTENTION_RE.test(trimmed)) {
    return [];
  }
  const direct = reconcileCitations(trimmed, recalled);
  if (direct.length > 0) return direct;

  const rawAnswerUnits = [...citationUnits(trimmed)];
  const answerContent = rawAnswerUnits.filter((u) => !PB12_WEAK_ANSWER_UNITS.has(u));
  const answerDigits = rawAnswerUnits.filter((u) => /\d/.test(u));
  if (answerContent.length === 0) return [];
  const requiredMinUnits = Math.min(CITATION_MIN_UNITS, answerContent.length);

  let bestId: string | null = null;
  let bestCoverage = 0;
  let bestHits = 0;

  for (const item of recalled) {
    const claimUnitSet = citationUnits(item.statement);
    if (answerDigits.some((d) => !claimUnitSet.has(d))) continue;
    const hits = answerContent.filter((u) => claimUnitSet.has(u)).length;
    const coverage = hits / answerContent.length;
    if (hits < requiredMinUnits || coverage < CITATION_MIN_COVERAGE) continue;
    if (coverage > bestCoverage || (coverage === bestCoverage && hits > bestHits)) {
      bestId = item.claimId;
      bestCoverage = coverage;
      bestHits = hits;
    }
  }

  return bestId === null ? [] : [bestId];
}

function compactLower(text: string): string {
  return text.toLowerCase().replace(/\s+/g, "");
}

export function gradePb12QuestionTurn(
  question: Pb12AcceptanceQuestion,
  observation: Pb12TurnObservation,
): Pb12GradedQuestion {
  const normalizedAnswer = compactLower(observation.answerText);
  const answerMatched = question.expectedKeywords.some((kw) =>
    normalizedAnswer.includes(compactLower(kw)),
  );
  const forbiddenHit = question.forbiddenKeywords.some((kw) =>
    normalizedAnswer.includes(compactLower(kw)),
  );

  const nonEmptySources = observation.sources.filter((s) => s.excerpt.trim().length > 0);
  const sourceMatched = nonEmptySources.some(
    (s) => s.messageId === question.expectedSourceMessageId,
  );
  // 若给出了非空来源引用，但没有任何一条指向该事实的真实原消息，则判为「错误出处」（阻断级缺陷）
  const wrongSource = nonEmptySources.length > 0 && !sourceMatched;

  const passed = answerMatched && !forbiddenHit && sourceMatched && !wrongSource;

  return {
    id: question.id,
    category: question.category,
    ask: question.ask,
    passed,
    answerMatched,
    forbiddenHit,
    sourceMatched,
    wrongSource,
    ttftMs: observation.ttftMs,
    totalMs: observation.totalMs,
    answerText: observation.answerText,
    sources: observation.sources,
  };
}

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

export function evaluatePb12ReleaseGate(input: Pb12ReleaseGateInput): Pb12ReleaseGateVerdict {
  const totalQuestions = input.questionResults.length;
  const groundedCorrectCount = input.questionResults.filter((q) => q.passed).length;
  const wrongSourceCount = input.questionResults.filter((q) => q.wrongSource).length;
  const accuracyRate = totalQuestions === 0 ? 0 : Number((groundedCorrectCount / totalQuestions).toFixed(4));
  const medianTtftMs = median(input.questionResults.map((q) => q.ttftMs));

  const blockingReasons: Pb12BlockingReason[] = [];
  if (groundedCorrectCount < PB12_MIN_PASSING_SCORE) {
    blockingReasons.push("ACCURACY_BELOW_THRESHOLD");
  }
  if (wrongSourceCount > 0) {
    blockingReasons.push("WRONG_SOURCE_DETECTED");
  }
  if (input.forgottenResurrectedCount > 0) {
    blockingReasons.push("FORGOTTEN_MEMORY_RESURRECTED");
  }
  if (input.privacyLeakCount > 0) {
    blockingReasons.push("PRIVACY_LEAK_DETECTED");
  }
  if (input.outboundSocketCount > 0) {
    blockingReasons.push("STRICT_OFFLINE_EGRESS_DETECTED");
  }
  if (input.falseAttributionCount > 0) {
    blockingReasons.push("FALSE_SELF_ATTRIBUTION_DETECTED");
  }
  if (
    !input.faultHandling.missingModelPreservesTextReadAndNoCloudFallback ||
    !input.faultHandling.missingVectorExplicitlyReported ||
    !input.faultHandling.missingAgeGraphExplicitlyReportedWithoutFakeSql
  ) {
    blockingReasons.push("FAULT_DIAGNOSTIC_DISHONEST");
  }

  return {
    passed: blockingReasons.length === 0,
    totalQuestions,
    groundedCorrectCount,
    accuracyRate,
    wrongSourceCount,
    medianTtftMs,
    blockingReasons,
  };
}
