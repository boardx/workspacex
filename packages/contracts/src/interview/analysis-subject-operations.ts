/**
 * Quotes, insights, evidence matrix, subject portal, subject directory, candidates, and booking operations.
 */
import { z } from "zod";
import {
  InterviewSourceKind,
  ContactRevealPurpose,
  InterviewScope,
  ConsentBits,
  Quote,
  Insight,
  EvidenceMatrix,
  Subject,
  SubjectRequest,
} from "./schemas";

export const analysisSubjectOperations = {
  /**
   * extractQuotes —— 人工抽引述。
   * ⚠ **对 `ai_analysis = false` 的受访者，这个用例照样返回原文**——
   *   限制的是**经模型的处理**，不是研究员的判断。这条最容易被过度实现成「一律不给看」。
   */
  extractQuotes: {
    method: "POST", path: "/interviews/:interviewId/quotes",
    in: z.object({
      interviewId: z.string(),
      segmentIds: z.array(z.string()),
      rqBinding: z.string().nullable(),
    }).strict(),
    out: z.object({ quotes: z.array(Quote) }).strict(),
    err: ["NO_INTERVIEW_ACCESS"] as const,
  },

  /**
   * generateCandidateInsights —— 生成候选洞察。
   * ⚠ 候选**不直接入库**；本次归纳的**排除名单写入留痕**（V2 ⑤）。
   * ⚠ 失败时已抽引述保留，**不产出半截洞察**（E11 / V11）。
   * ⚠ 全员拒绝 AI 分析时退化为「只出引述、不出候选洞察」并**显式说明**（E8）——
   *   `candidates: []` + `degradedToQuotesOnly: true`，不是一个错误。
   */
  generateCandidateInsights: {
    method: "POST", path: "/interviews/insights/candidates",
    in: z.object({
      interviewId: z.string().nullable(),
      themeScope: z.string().nullable(),
      contextPackId: z.string(),
    }).strict(),
    out: z.object({
      candidates: z.array(Insight),
      /** 排除名单**写入留痕**，不是静默跳过 */
      excludedSubjectIds: z.array(z.string()),
      degradedToQuotesOnly: z.boolean(),
    }).strict(),
    err: [
      "INSIGHT_NO_EVIDENCE", "AI_GENERATION_UNAVAILABLE", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /** confirmInsight —— ⚠ 每条洞察**至少挂 1 条证据**；入库时**固化来源快照** */
  confirmInsight: {
    method: "POST", path: "/interviews/insights/:candidateId/confirm",
    in: z.object({
      candidateId: z.string(), edits: z.string().nullable(),
    }).strict(),
    out: Insight,
    err: [
      "INSIGHT_NO_EVIDENCE", "CONCURRENT_MODIFICATION", "REQUIRES_PINNED",
    ] as const,
  },

  /** getEvidenceMatrix —— ⚠ 头部含 `sessionCount` 与 `subjectCount` **两个数** */
  getEvidenceMatrix: {
    method: "GET", path: "/interviews/evidence-matrix",
    in: z.object({ scope: InterviewScope }).strict(),
    out: EvidenceMatrix,
    err: ["NO_INTERVIEW_ACCESS", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /**
   * mergeThemes —— ⚠ **AI 不得自动合并主题**：合并/拆分/调权都是人的显式动作，
   * 留痕且**可回滚**（A3 / V12）。
   * ⚠ `[合并主题]` 前应预览「合并会让哪些格子消失」，尤其提示是否会抹掉唯一 `反例`——
   *   `preview: true` 走预检不写库，`vanishingCells` 就是那份预览。
   */
  mergeThemes: {
    method: "POST", path: "/interviews/themes/merge",
    in: z.object({
      themeIds: z.array(z.string()),
      preview: z.boolean(),
    }).strict(),
    out: z.object({
      mergedThemeId: z.string().nullable(),
      vanishingCells: z.array(z.object({
        themeId: z.string(), subjectId: z.string(), counterexample: z.boolean(),
      }).strict()),
      revertToken: z.string().nullable(),
    }).strict(),
    err: ["COUNTEREXAMPLE_WOULD_VANISH", "CONCURRENT_MODIFICATION"] as const,
  },

  /** splitThemes —— 人的显式动作，留痕可回滚 */
  splitThemes: {
    method: "POST", path: "/interviews/themes/:themeId/split",
    in: z.object({
      themeId: z.string(), intoLabels: z.array(z.string()),
    }).strict(),
    out: z.object({
      themeIds: z.array(z.string()), revertToken: z.string(),
    }).strict(),
    err: ["COUNTEREXAMPLE_WOULD_VANISH", "CONCURRENT_MODIFICATION"] as const,
  },

  /** adjustEvidenceWeight —— 同上。⚠ 调权同样可能抹掉唯一反例 */
  adjustEvidenceWeight: {
    method: "POST", path: "/interviews/evidence/:quoteId/weight",
    in: z.object({ quoteId: z.string(), weight: z.number() }).strict(),
    out: z.object({ quoteId: z.string(), weight: z.number(), revertToken: z.string() }).strict(),
    err: ["COUNTEREXAMPLE_WOULD_VANISH", "CONCURRENT_MODIFICATION"] as const,
  },

  /**
   * markStrongInsight —— **虚拟隔离的接口层门**（V3）。
   * ⚠ **只有真人来源能标强**。虚拟来源一律 `VIRTUAL_SOURCE_FORBIDDEN`——
   *   **接口层拒绝，不是按钮置灰**（AC3）。
   */
  markStrongInsight: {
    method: "POST", path: "/interviews/insights/:insightId/mark-strong",
    in: z.object({ insightId: z.string() }).strict(),
    out: z.object({ ok: z.literal(true) }).strict(),
    err: ["VIRTUAL_SOURCE_FORBIDDEN", "REQUIRES_PINNED"] as const,
  },

  /**
   * referenceForDecision —— 引用为决策依据。
   * ⚠ 同上：虚拟推演**不能作为强证据**，也不能进决策依据（I-28）。
   */
  referenceForDecision: {
    method: "POST", path: "/interviews/insights/:insightId/decision-reference",
    in: z.object({ insightId: z.string(), decisionId: z.string() }).strict(),
    out: z.object({ ok: z.literal(true) }).strict(),
    err: ["VIRTUAL_SOURCE_FORBIDDEN", "REQUIRES_PINNED"] as const,
  },

  /**
   * checkGeneralizationClaim —— 写作约束。
   * ⚠ 阈值 **5**（普遍性断言）与 **8**（跨组织不可逆聚合）是**全仓单一门槛**（O-16 / D-16），
   *   本束**只引用不重新声明**——所以契约里没有这两个数字，只有判定结果。
   * ⚠ 提示文案必须给出**实际的独立受访者数**。
   */
  checkGeneralizationClaim: {
    method: "POST", path: "/interviews/themes/:themeId/generalization-check",
    in: z.object({ themeId: z.string(), draftText: z.string() }).strict(),
    out: z.object({
      blocked: z.boolean(),
      independentSubjects: z.number().int().nonnegative(),
      suggestion: z.string().nullable(),
    }).strict(),
    err: ["GENERALIZATION_UNSUPPORTED"] as const,
  },

  /* ── G 组 · 受访者自助门户（uc-6-6）───────────────────────────── */

  /**
   * getPortalView —— 门户主视图。
   * ⚠ 默认是**只读展示 + 三个显式动作入口**，不把编辑态作为默认态（A3）。
   * ⚠ 令牌失效时**响应体不含任何访谈内容**（V9）。
   */
  getPortalView: {
    method: "GET", path: "/interviews/portal/:portalToken",
    in: z.object({ portalToken: z.string() }).strict(),
    out: z.object({
      bits: ConsentBits,
      submittedAt: z.string(),
      snapshot: z.object({
        snapshotId: z.string(), renderedText: z.string(),
      }).strict(),
      requests: z.array(SubjectRequest),
      controller: z.object({
        org: z.string(), contactName: z.string(), complianceEmail: z.string(),
      }).strict(),
    }).strict(),
    err: ["TOKEN_INVALID", "TOKEN_SCOPE_VIOLATION"] as const,
  },

  /**
   * updateConsentFromPortal —— 本人改同意位。
   * ⚠ **收紧即时生效并触发撤回流；放宽不追溯**——
   *   不得为「补齐」去重新转写已删除的音频（R7）。
   * ⚠ 每次变更**追加一条历史版本，不覆盖**（I-16）；研究员侧只读镜像同步更新。
   */
  updateConsentFromPortal: {
    method: "POST", path: "/interviews/portal/:portalToken/consent",
    in: z.object({ portalToken: z.string(), bits: ConsentBits }).strict(),
    out: z.object({
      submissionId: z.string(),
      submittedAt: z.string(),
      /** 收紧时非空 */
      triggeredWithdrawalId: z.string().nullable(),
    }).strict(),
    err: ["TOKEN_INVALID", "CONSENT_WRITE_FAILED", "WITHDRAWAL_IN_PROGRESS"] as const,
  },

  /**
   * requestTranscriptCopy —— 索取本人逐字稿副本。
   * ⚠ 副本**只含本人发言**：不含他人发言、研究员笔记、AI 建议、主题与洞察；
   *   他人 PII 保持遮盖。
   * ⚠ **[待定 D-8]**：本人 PII 是否对本人解遮盖；交付方式与时限。见 KNOWN_CONTRACT_GAPS。
   */
  requestTranscriptCopy: {
    method: "POST", path: "/interviews/portal/:portalToken/transcript-copy",
    in: z.object({ portalToken: z.string() }).strict(),
    out: z.object({
      requestId: z.string(),
      status: z.string(),
      /** 短时效、一次性链接 */
      downloadUrl: z.string().nullable(),
      expiresAt: z.string().nullable(),
    }).strict(),
    err: [
      "COPY_GENERATION_FAILED", "TOKEN_SCOPE_VIOLATION", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /**
   * requestErasure —— 请求删除。
   * ⚠ 返回体**必须含四段说明**：会删 / 不会删 / 时限 / 不可逆——**缺任一段视为失败**（V10）。
   * ⚠ 「不会删」的清单依赖 **[待定 D-9] 法定留存清单**（合规外部输入）。
   *   **不得承诺「全部消失」而实际做不到。**
   */
  requestErasure: {
    method: "POST", path: "/interviews/portal/:portalToken/erasure",
    in: z.object({
      portalToken: z.string(), acknowledged: z.literal(true),
    }).strict(),
    out: z.object({
      requestId: z.string(),
      willDelete: z.array(z.string()),
      /** ⚠ 依赖法定留存清单（[待定 D-9]）。空数组**不等于**「全部会删」 */
      willNotDelete: z.array(z.string()),
      slaText: z.string(),
      irreversible: z.literal(true),
    }).strict(),
    err: ["TOKEN_SCOPE_VIOLATION", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /**
   * listSubjectRequests —— ⚠ 每条请求返回**状态与预计完成时间**，且随流水线推进更新——
   * **不能只给一句「已提交」就没有下文**（V6）。
   */
  listSubjectRequests: {
    method: "GET", path: "/interviews/portal/:portalToken/requests",
    in: z.object({ portalToken: z.string() }).strict(),
    out: z.object({ items: z.array(SubjectRequest) }).strict(),
    err: ["TOKEN_SCOPE_VIOLATION", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /* ── H 组 · 访谈对象表（uc-6-7）───────────────────────────────── */

  /**
   * listSubjects —— 对象表。
   * ⚠ **观察者不可读对象表**（它含联系方式与未发布的研究意图）。
   * ⚠ 空表给 `[AI 建议人选]` 与 `[＋ 加对象]` 两个出口，**不预置示例对象**。
   * ⚠ `contact` **恒为 mask**——明文只有 `revealContact` 一条路。
   */
  listSubjects: {
    method: "GET", path: "/interviews/subjects",
    in: z.object({
      groupId: z.string().nullable(),
      interviewId: z.string().nullable(),
      filters: z.string().nullable(),
      cursor: z.string().nullable(),
    }).strict(),
    out: z.object({ items: z.array(Subject) }).strict(),
    err: [
      "NO_INTERVIEW_ACCESS", "CONCURRENT_MODIFICATION", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /** createSubject */
  createSubject: {
    method: "POST", path: "/interviews/subjects",
    in: z.object({
      displayName: z.string(),
      roleTitle: z.string(),
      orgName: z.string().nullable(),
      groupId: z.string().nullable(),
      contact: z.string().nullable(),
      sourceKind: InterviewSourceKind,
    }).strict(),
    out: Subject,
    err: [
      "NO_INTERVIEW_ACCESS", "CONCURRENT_MODIFICATION", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /** updateSubject */
  updateSubject: {
    method: "PUT", path: "/interviews/subjects/:subjectId",
    in: z.object({
      subjectId: z.string(),
      displayName: z.string().nullable(),
      roleTitle: z.string().nullable(),
      orgName: z.string().nullable(),
      groupId: z.string().nullable(),
      contact: z.string().nullable(),
    }).strict(),
    out: Subject,
    err: [
      "NO_INTERVIEW_ACCESS", "CONCURRENT_MODIFICATION", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /**
   * revealContact —— 取联系方式明文。
   * ⚠ **agent 主体一律拒绝**（`CONTACT_PLAINTEXT_DENIED`）——这不是权限配置能开的。
   * ⚠ **取到明文也写审计**（不只是被拒时写，I-21）。
   */
  revealContact: {
    method: "POST", path: "/interviews/subjects/:subjectId/reveal-contact",
    in: z.object({
      subjectId: z.string(), purpose: ContactRevealPurpose,
    }).strict(),
    out: z.object({ plaintext: z.string(), auditEventId: z.string() }).strict(),
    err: ["CONTACT_PLAINTEXT_DENIED", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /**
   * exportSubjects —— 导出对象表。
   * ⚠ **默认不含联系方式**；含联系方式的导出是**独立授权动作**——
   *   所以 `includeContact` 只能是 `false`，契约层不给这个口子。
   */
  exportSubjects: {
    method: "POST", path: "/interviews/subjects/export",
    in: z.object({
      scope: InterviewScope, includeContact: z.literal(false),
    }).strict(),
    out: z.object({ fileId: z.string() }).strict(),
    err: ["CONTACT_PLAINTEXT_DENIED", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /**
   * suggestCandidates —— AI 建议人选。
   * ⚠ **不在表中直接生成行**（候选态）；**候选中不含联系方式明文**；
   *   经人确认后才写入（I-23）。
   * ⚠ AI 服务不可用时**手工加对象仍可用**（V12）——所以 `AI_GENERATION_UNAVAILABLE`
   *   只落在本端口，不落在 `createSubject`。
   */
  suggestCandidates: {
    method: "POST", path: "/interviews/subjects/suggest",
    in: z.object({ groupId: z.string() }).strict(),
    out: z.object({
      candidates: z.array(z.object({
        candidateId: z.string(),
        name: z.string().nullable(),
        roleTitle: z.string(),
        reason: z.string(),
        sources: z.array(z.string()),
        origin: z.literal("ai"),
        /** 重复人选**合并提示**而不是产生重复行；合并需人工确认且保留两条来源记录（E2） */
        duplicateOfSubjectId: z.string().nullable(),
      }).strict()),
    }).strict(),
    err: ["AI_GENERATION_UNAVAILABLE", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** acceptCandidate —— 经人确认后写入 */
  acceptCandidate: {
    method: "POST", path: "/interviews/subjects/candidates/:candidateId/accept",
    in: z.object({
      candidateId: z.string(), edits: z.string().nullable(),
    }).strict(),
    out: Subject,
    err: ["CONCURRENT_MODIFICATION", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /**
   * draftBookingInvite —— 生成预约草稿。
   * ⚠ **draft 阶段零外发调用**（I-24 / D-28，外发邮件恒 R3）。
   */
  draftBookingInvite: {
    method: "POST", path: "/interviews/subjects/:subjectId/booking-draft",
    in: z.object({
      subjectId: z.string(), slots: z.array(z.string()),
    }).strict(),
    out: z.object({
      draftId: z.string(), text: z.string(), slots: z.array(z.string()),
    }).strict(),
    err: ["OUTBOUND_REQUIRES_HUMAN", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /**
   * sendBookingInvite —— 外发。
   * ⚠ **只能由人类主体触发**；agent 试图直接外发一律 `OUTBOUND_REQUIRES_HUMAN`。
   */
  sendBookingInvite: {
    method: "POST", path: "/interviews/booking-drafts/:draftId/send",
    in: z.object({ draftId: z.string() }).strict(),
    out: z.object({ sentAt: z.string(), auditEventId: z.string() }).strict(),
    err: ["OUTBOUND_REQUIRES_HUMAN", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /**
   * routeTranscriptToGroup —— 转写回流到组。
   * ⚠ 回流携带**来源资源、版本、触发者、时间与可见范围**；正式引用绑**固定快照**（I-30）。
   * ⚠ `ai_analysis = false` 的对象：回流内容**不参与本组推演模板的自动填充**，
   *   只能以原文引述出现（V8）。
   * ⚠ 撤回后表上**保留该行**但状态为「已撤回」，内容已退出检索——
   *   **不得因为表上还有这一行就以为数据还在**（V9 / E7）。
   */
  routeTranscriptToGroup: {
    method: "POST", path: "/interviews/:interviewId/route-transcript",
    in: z.object({ interviewId: z.string(), subjectId: z.string() }).strict(),
    out: z.object({
      groupId: z.string(),
      artifactRefs: z.array(z.object({
        artifactId: z.string(), versionId: z.string(),
      }).strict()),
      /** true = 该对象拒绝 AI 分析，内容只以原文引述出现，不进自动填充 */
      quotesOnly: z.boolean(),
    }).strict(),
    err: [
      "SUBJECT_NOT_GROUPED", "REQUIRES_PINNED", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },
} as const;
