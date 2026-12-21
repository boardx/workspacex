/**
 * 契约束 `interview` — ③ API 契约（**唯一事实源**）
 *
 * ADR-020：这一份生成四样东西（后端 DTO / 前端类型 / OpenAPI / mock），任何一样都不许手写第二份。
 *
 * 覆盖 feature：F80–F99（phase-01，20 个）
 * 依据 UC：`uc-6-0`（范围与列表）· `uc-6-1`（模板）· `uc-6-2`（研究设计）
 *         · `uc-6-3`（受访者授权）· `uc-6-4`（现场）· `uc-6-5`（回流成洞察）
 *         · `uc-6-6`（自助门户）· `uc-6-7`（访谈对象表）
 * 领域不变量见 `phases/phase-01-run-a-project/contracts/interview/domain.md` 的 `I-n`。
 *
 * ## 主线（人类 2026-07-30 亲自纠正过一次）
 * 访谈模板创建 → 套用模板新建访谈 → 质性访谈 / **虚拟用户画像推演访谈**
 *   → 报告模板 → 洞察报告
 *
 * ## 两条最容易搞错的事
 *
 * ⚠ **访谈没有引导师/组长。** 它的角色是**研究员 / 受访者 / 观察者**一类
 *   （见 `SessionRole`），**不要套工作坊四角色**（`identity.ProjectRole` 的
 *   `facilitator` / `groupLead` / `member` / `observer`）。本文件因此**不 import**
 *   `ProjectRole`——不给下一个人「顺手复用一下」的机会。
 *
 * ⚠ **虚拟来源必须与真人来源可区分，且只有真人来源能把洞察标「强」**（I-28）。
 *   这不是按钮置灰，是**接口层拒绝**（`VIRTUAL_SOURCE_FORBIDDEN`）。
 *   列表的 `counts` 也因此是**两个独立字段**而不是一个总数（D-25 / V5）。
 *
 * 访谈属**用户洞察**类容器，与工作坊**平级**（Q-12 裁 C）——不是工作坊的子流程。
 */
import { z } from "zod";
import { ArtifactError } from "./artifact";
import { ContextPackReason } from "./context-pack";
import { InterviewError, SessionRole } from "./interview/schemas";

export * from "./interview/schemas";
export * from "./interview/digital-schemas";
export * from "./interview/digital-studio";
export * from "./interview/studio-report";

import { generateStudioReport } from "./interview/studio-report";
import { digitalOperations } from "./interview/digital-operations";
import { digitalStudioOperations } from "./interview/digital-studio";
import { sessionOperations } from "./interview/session-operations";
import { analysisSubjectOperations } from "./interview/analysis-subject-operations";

/**
 * Aggregated interview contract operations re-exported from cohesive domain sub-modules.
 */
export const operations = {
  ...digitalOperations,
  ...digitalStudioOperations,
  generateStudioReport,
  ...sessionOperations,
  ...analysisSubjectOperations,
} as const;

export type Operations = typeof operations;
export type OperationName = keyof Operations;

/* ────────────── 跨束「同码同义」的编译期门控（硬要求 ②）────────────── */

type ArtifactErrorT = z.infer<typeof ArtifactError>;
type ContextPackReasonT = z.infer<typeof ContextPackReason>;
type InterviewErrorT = z.infer<typeof InterviewError>;

/**
 * 交集类型 `(A & B)[]` 的成员只能是**两侧都存在**的字面量。
 * 任何一侧改名/删除，`tsc` 立刻红。
 */
export const INTERVIEW_SHARED_WITH_ARTIFACT = [
  "REQUIRES_PINNED",
] as const satisfies readonly (ArtifactErrorT & InterviewErrorT)[];

export const INTERVIEW_SHARED_WITH_CONTEXT_PACK = [
  "PERMISSION_REVOKED_MIDWAY",
] as const satisfies readonly (ContextPackReasonT & InterviewErrorT)[];

/**
 * ⚠ **访谈没有引导师/组长**（人类 2026-07-30 亲自纠正）。
 *
 * 这条断言把它变成会红的东西：`SessionRole` 与 `identity.ProjectRole` 的交集**必须为空**。
 * 有人「顺手把 facilitator 加进 SessionRole 对齐一下」时，`AssertNever` 立刻编译失败。
 *
 * ⚠ 用 `AssertNever` 而不是 `[] as const satisfies readonly never[]`：
 *   后者写法**空数组永远通过**，是一条空转的断言。
 */
type AssertNever<T extends never> = T;
export type SessionRoleMustNotOverlapProjectRole = AssertNever<
  z.infer<typeof SessionRole> & ("facilitator" | "groupLead" | "member")
>;

/* ─────────────────────── 已知契约缺陷（如实登记）─────────────────────── */

export const KNOWN_CONTRACT_GAPS = {
  /**
   * 🔴 **报告模板 → 洞察报告 这一段主线在本束没有任何端口。**
   *
   * 人类给的主线是：模板创建 → 套用新建访谈 → 质性/虚拟推演访谈 → **报告模板 → 洞察报告**。
   * 前三段在 `usecases.md` 里有完整用例（B/C/D/E/F 组），**后两段一条都没有**：
   * 全文没有 `reportTemplate` / `insightReport` 之类的用例，只有 `Insight` 与
   * `EvidenceMatrix` 这两个中间产物。
   *
   * 本束**没有发明它们**——发明等于替产品设计整个报告产品，而那是另一次签核。
   * ⇒ 后果照实说：主线的最后两段在契约层**不存在**，
   *   `Insight` 之后到「一份洞察报告」之间**无路可走**。
   */
  C_ITV_1: "the last two stages of the main line (report template -> insight report) have NO use cases in usecases.md and no ports here; not invented",

  /**
   * **[已裁 —— 2026-08-05，coord-main 经人类授权，issue #533]**
   *
   * ⚠ 这条不删，保留是为了能看出**裁过什么**：原文记的是「同意位有两套：本束四位
   * vs `recording` 束三项，前三位同名同义却是两份独立声明，改了名字谁也不报警」，
   * 并断言「recording 不需要 `attribution`，这是合理的」。
   *
   * **裁决推翻了那句「合理」**：严格子集 + 逐字相同的三项 = 遗漏的形状，不是设计的形状；
   * 且工作坊/线程录音同样产出可引述片段，同样需要问「能不能署名引述你」。
   * ⇒ 两处收敛为 `./consent-item` 的 `CONSENT_ITEMS`（四项），
   *   `ConsentKey` 与 `RecordingConsentItem` 都是它的别名；
   *   门控见 `apps/api/tests/rec/consent-items-single-source.test.ts`。
   */
  C_ITV_2: "RESOLVED 2026-08-05 (#533): consent items converged to ONE four-member source (contracts/src/consent-item.ts); interview + recording are aliases of it",

  /**
   * **`[待定 D-6]`：`OUTLINE_INCOMPLETE` 是否阻断进现场，未裁。**
   *
   * 本契约把它挂在 `updateOutlineSection` / `confirmOutline` 上（写时校验），
   * 而 `startSession` 的 `err` 里**只有 `OUTLINE_NOT_CONFIRMED`，没有它**。
   * 这等于**默认取了「不阻断」**——一份「2 段还需你改问法」的大纲，
   * 只要被确认过就能进现场。
   *
   * 这是本束替 UC 做的选择，请签核时确认。取「阻断」时要把它加进 `startSession.err`。
   */
  C_ITV_3: "D-6 undecided: OUTLINE_INCOMPLETE is currently write-time only, so startSession does NOT block on it — this is a default chosen by the contract",

  /**
   * **`[待定 D-16]` 模板可见范围三档 / `[待定 D-8]` 本人 PII 解遮盖 / `[待定 D-9]` 法定留存清单。**
   *
   * · 模板可见范围三档未定 ⇒ `createTemplate` / `updateTemplate` 的 `in` 里**没有
   *   visibility 字段**。编一个（比如照抄 `org-wide | team-only`）会让契约看起来
   *   覆盖了那件事，而它是空的。
   * · 本人 PII 是否对本人解遮盖、交付方式与时限未定 ⇒ `requestTranscriptCopy.out`
   *   的 `downloadUrl` / `expiresAt` 都可空，**没有任何字段表达遮盖策略**。
   * · 法定留存清单（🔴 已在 `thresholds.legalHoldCategories` 登记为真阻塞）未定 ⇒
   *   `requestErasure.out.willNotDelete` 的内容**算不出来**。
   *   **不得承诺「全部消失」而实际做不到。**
   */
  C_ITV_4: "D-16 (template visibility tiers), D-8 (self PII unmasking + delivery), D-9 (legal hold list) are all undecided; the corresponding fields are absent or uncomputable rather than invented",

  /**
   * **`checkQuestionQuality` 的「诱导性」判据是跨模块借证（uc-6-1/E1 自标 [设计]）。**
   *
   * 「诱导」二字在原型档案里只命中**问卷**侧；访谈侧只有 `2 段还需你改问法`。
   * 同理 `extractTemplateDraft` 整个建立在标签页括注「来自 3 场项目」
   * 一个**语义未定的字符串**上（uc-6-1/A3 自标 [设计]）。
   * 两处的端口形状都是推的，需人类确认。
   */
  C_ITV_5: "question-quality 'leading question' criterion and reverse template extraction are both borrowed from the survey side / an undefined label string; shapes are designed, not derived",

  /**
   * **`Insight.sourceKind` 的传播规则没写在任何地方。**
   *
   * 一条洞察挂了 5 条引述，其中 4 条来自真人、1 条来自虚拟推演——
   * 这条洞察的 `sourceKind` 是什么？能不能标强？
   * I-28 只说「虚拟来源不能标强」，**没说混合来源怎么算**。
   *
   * 本契约把 `sourceKind` 做成 `Insight` 上的**存储字段**而不是现算，
   * 是为了让这个判定有一个可审计的落点；但**判定规则本身缺失**。
   * 最安全的默认（任一虚拟即整条不可标强）是本束的推测，**不是 UC 写的**。
   */
  C_ITV_6: "no rule for Insight.sourceKind when evidence mixes human and virtual sources; 'any virtual taints the whole insight' is this bundle's guess",

  /**
   * **`CONSENT_STAFF_READONLY` 在契约里不可达。**
   *
   * 本束**刻意不提供**任何写他人同意位的操作（I-1），所以这个码
   * 不出现在任何 `operations[*].err` 里。它只存在于 `InterviewError` 枚举中，
   * 供门控对「构造出来的写请求」断言被拒。
   *
   * 与 `identity` 束「不提供 `DELETE /organizations` 而不是提供但恒拒」是同一手法，
   * 但那边有 `no-forbidden-routes.test.ts` 守着「路由表里不该有它」。
   * ⇒ 本束的对应禁止路由**已加进那份测试**；若将来有人加了
   * `POST /interviews/:id/consent-mirror/:subjectId` 之类的写口，那道门会红。
   */
  C_ITV_7: "CONSENT_STAFF_READONLY is unreachable by design (no staff-write port exists); its guard is the forbidden-routes test, not an err list",
} as const;
