/**
 * Interview CRUD, templates, wizard, outline, consent, session roles, withdrawal, live stage, and copilot operations.
 */
import { z } from "zod";
import { OmissionReasonSchema } from "../context-pack";
import {
  InterviewSourceKind,
  SessionRole,
  OutlineStatus,
  OutlineSectionStatus,
  RqCoverageValue,
  ConsentKey,
  SuggestionOutcome,
  WithdrawalOrigin,
  InterviewScope,
  InterviewRow,
  TemplateRow,
  TemplateField,
  OutlineSection,
  ResearchPlanParams,
  ConsentItemCopy,
  ConsentBits,
  SevenSwitches,
  CopilotSuggestion,
  RqCoverage,
  WithdrawalStep,
} from "./schemas";

export const sessionOperations = {
  /* ── A 组 · 范围与列表（uc-6-0）───────────────────────────────── */

  /**
   * listInterviews —— 跨项目列表 + 范围过滤。
   * ⚠ 空态必须区分「本范围无访谈」与「无权查看本范围」（**文案不同**，V7），
   *   且**不生成示例访谈**。
   * ⚠ `counts` **必须是真人/虚拟两个独立字段，不得合并**（D-25 / V5）——
   *   合并后「我们访了 30 个人」里有多少是推演出来的，就再也答不出来了。
   */
  listInterviews: {
    method: "GET", path: "/interviews",
    in: z.object({
      scope: InterviewScope,
      filters: z.object({
        tags: z.array(z.string()).nullable(),
        archived: z.boolean().nullable(),
      }).strict().optional(),
      cursor: z.string().optional(),
      limit: z.number().int().positive().optional(),
    }).strict(),
    out: z.object({
      items: z.array(InterviewRow),
      nextCursor: z.string().nullable(),
      counts: z.object({
        human: z.number().int().nonnegative(),
        virtual: z.number().int().nonnegative(),
      }).strict(),
      /** 区分两种空态：true = 本范围确实没有；false + 空 items = 无权（走 err） */
      emptyBecauseNoData: z.boolean(),
    }).strict(),
    err: ["SCOPE_NOT_VISIBLE", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /**
   * getInterview —— 按 ID 直读。
   * ⚠ **项目负责人不因职位自动获得跨项目/无项目访谈的读权**（R5）。
   *   管理员的项目层读取**写审计且对项目负责人可见**（对齐 identity D-18）。
   */
  getInterview: {
    method: "GET", path: "/interviews/:interviewId",
    in: z.object({ interviewId: z.string() }).strict(),
    out: z.object({
      interviewId: z.string(),
      title: z.string(),
      sourceKind: InterviewSourceKind,
      scope: InterviewScope,
      outlineId: z.string().nullable(),
      outlineStatus: OutlineStatus.nullable(),
      appliedTemplateVersionId: z.string().nullable(),
      startedAt: z.string().nullable(),
    }).strict(),
    err: ["NO_INTERVIEW_ACCESS"] as const,
  },

  /**
   * attachToProjectStep —— 挂载到项目环节。
   * ⚠ `pinnedVersionId` 必须指向**固定快照**，否则 `REQUIRES_PINNED`（D-30，跨束同码）。
   */
  attachToProjectStep: {
    method: "POST", path: "/interviews/:interviewId/attachments",
    in: z.object({
      interviewId: z.string(),
      projectId: z.string(),
      agendaSegmentId: z.string(),
      pinnedVersionId: z.string(),
    }).strict(),
    out: z.object({
      attachmentId: z.string(),
      interviewId: z.string(),
      projectId: z.string(),
      agendaSegmentId: z.string(),
      pinnedVersionId: z.string(),
    }).strict(),
    err: [
      "NO_INTERVIEW_ACCESS", "STEP_CLOSED_OR_ARCHIVED",
      "REQUIRES_PINNED", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /**
   * detachFromProjectStep —— 解除挂载。
   * ⚠ **产出仍在**（回到「不属于任何项目」）；挂载/解除**都写审计**，
   *   范围切换（读操作）**不写**。
   */
  detachFromProjectStep: {
    method: "POST", path: "/interviews/attachments/:attachmentId/detach",
    in: z.object({ attachmentId: z.string() }).strict(),
    out: z.object({
      attachmentId: z.string(), detachedAt: z.string(), interviewStillExists: z.literal(true),
    }).strict(),
    err: ["NO_INTERVIEW_ACCESS", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /* ── B 组 · 模板（uc-6-1）─────────────────────────────────────── */

  /** listTemplates —— ⚠ 空模板库给**两个出口**（新建 / 从已有访谈抽取），**不预置示例模板**（V7） */
  listTemplates: {
    method: "GET", path: "/interviews/templates",
    in: z.object({
      filters: z.object({ tag: z.string().nullable() }).strict().optional(),
      cursor: z.string().optional(),
    }).strict(),
    out: z.object({ items: z.array(TemplateRow) }).strict(),
    err: ["DEPENDENCY_UNAVAILABLE"] as const,
  },

  /** getTemplate —— 详情。入库后可列出**来源访谈**（反向抽取来的模板） */
  getTemplate: {
    method: "GET", path: "/interviews/templates/:templateId",
    in: z.object({ templateId: z.string() }).strict(),
    out: z.object({
      templateId: z.string(),
      versionId: z.string(),
      versionNumber: z.number().int().positive(),
      name: z.string(),
      goal: z.string(),
      sections: z.array(z.object({
        name: z.string(),
        minutes: z.number().int().nonnegative(),
        order: z.number().int().nonnegative(),
      }).strict()),
      dataFields: z.array(TemplateField),
      tags: z.array(z.string()),
      usedCount: z.number().int().nonnegative(),
      sourceInterviewIds: z.array(z.string()),
    }).strict(),
    err: ["NO_INTERVIEW_ACCESS", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /**
   * createTemplate —— 新建。
   * ⚠ **不接受 `usedCount` 入参**——契约里根本没有这个字段（I-8）。
   *   `TEMPLATE_STAT_READONLY` 是给「构造出来的写请求」准备的断言对象。
   */
  createTemplate: {
    method: "POST", path: "/interviews/templates",
    in: z.object({
      name: z.string(),
      goal: z.string(),
      sections: z.array(z.object({
        name: z.string(),
        minutes: z.number().int().nonnegative(),
        order: z.number().int().nonnegative(),
      }).strict()),
      dataFields: z.array(TemplateField),
      tags: z.array(z.string()),
    }).strict(),
    out: z.object({
      templateId: z.string(),
      versionId: z.string(),
      versionNumber: z.number().int().positive(),
    }).strict(),
    err: [
      "TEMPLATE_STAT_READONLY", "TEMPLATE_VERSION_CHANGED", "CONCURRENT_MODIFICATION",
      "AI_GENERATION_UNAVAILABLE", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /** updateTemplate —— ⚠ **产生新版本**，已建访谈不受影响（A2 / I-9） */
  updateTemplate: {
    method: "PUT", path: "/interviews/templates/:templateId",
    in: z.object({
      templateId: z.string(),
      expectedVersionNumber: z.number().int().positive(),
      name: z.string(),
      goal: z.string(),
      sections: z.array(z.object({
        name: z.string(),
        minutes: z.number().int().nonnegative(),
        order: z.number().int().nonnegative(),
      }).strict()),
      dataFields: z.array(TemplateField),
      tags: z.array(z.string()),
    }).strict(),
    out: z.object({
      templateId: z.string(),
      versionId: z.string(),
      versionNumber: z.number().int().positive(),
    }).strict(),
    err: [
      "TEMPLATE_STAT_READONLY", "TEMPLATE_VERSION_CHANGED", "CONCURRENT_MODIFICATION",
      "AI_GENERATION_UNAVAILABLE", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /**
   * applyTemplate —— 套用模板新建访谈（**主线第二步**）。
   * ⚠ 一次性带入**三样**：分段 + 每段时长 + **要收集的数据字段**。
   *   第三样最常被漏——它是 UC-6.5 证据矩阵能成列的前提。
   */
  applyTemplate: {
    method: "POST", path: "/interviews/templates/:templateId/apply",
    in: z.object({
      templateId: z.string(),
      versionId: z.string().nullable(),
      targetInterviewId: z.string().nullable(),
    }).strict(),
    out: z.object({
      interviewId: z.string(),
      appliedTemplateVersionId: z.string(),
      sections: z.array(z.object({
        name: z.string(),
        minutes: z.number().int().nonnegative(),
        order: z.number().int().nonnegative(),
      }).strict()),
      /** ⚠ 缺它就等于没套用完 */
      dataFields: z.array(TemplateField),
    }).strict(),
    err: [
      "TEMPLATE_DRAFT_NOT_CONFIRMED", "NO_INTERVIEW_ACCESS", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /**
   * extractTemplateDraft —— 从已有访谈反向抽取模板草案。
   * ⚠ 结果是**草案**，确认后才入库（V3）。
   * ⚠ 输入受 O-05 约束：**拒绝 AI 分析者的片段不进抽取输入**（I-4）。
   */
  extractTemplateDraft: {
    method: "POST", path: "/interviews/templates/extract",
    in: z.object({ sourceInterviewIds: z.array(z.string()) }).strict(),
    out: z.object({
      draftId: z.string(),
      sections: z.array(z.object({
        name: z.string(),
        minutes: z.number().int().nonnegative(),
        order: z.number().int().nonnegative(),
      }).strict()),
      dataFields: z.array(TemplateField),
      sourceInterviewIds: z.array(z.string()),
    }).strict(),
    err: [
      "AI_GENERATION_UNAVAILABLE", "NO_INTERVIEW_ACCESS", "TEMPLATE_DRAFT_NOT_CONFIRMED",
    ] as const,
  },

  /** confirmTemplateDraft —— 确认后才入库 */
  confirmTemplateDraft: {
    method: "POST", path: "/interviews/templates/drafts/:draftId/confirm",
    in: z.object({ draftId: z.string(), edits: z.string().nullable() }).strict(),
    out: z.object({
      templateId: z.string(),
      versionId: z.string(),
      versionNumber: z.number().int().positive(),
    }).strict(),
    err: [
      "TEMPLATE_DRAFT_NOT_CONFIRMED", "NO_INTERVIEW_ACCESS", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /**
   * checkQuestionQuality —— 诱导性/照抄体检。
   * ⚠ **是提示不是阻断**：`findings` 非空时接口**成功返回**，`err` 里没有「不合格」这种码。
   */
  checkQuestionQuality: {
    method: "POST", path: "/interviews/question-quality/check",
    in: z.object({
      text: z.string(), kind: z.enum(["template", "outline"]),
    }).strict(),
    out: z.object({
      findings: z.array(z.object({
        span: z.object({
          start: z.number().int().nonnegative(), end: z.number().int().nonnegative(),
        }).strict(),
        issue: z.string(),
        suggestion: z.string(),
      }).strict()),
    }).strict(),
    err: ["AI_GENERATION_UNAVAILABLE"] as const,
  },

  /* ── C 组 · 研究设计（uc-6-2）─────────────────────────────────── */

  /**
   * createInterviewFromWizard —— 三步向导。
   * ⚠ 第一步可选「从空白开始」（A2，`templateId` 可空）。
   * ⚠ 无模板/无对象时各步显示**真实空态与创建入口**，**不生成示例大纲**。
   * ⚠ `sourceKind` 决定这是质性访谈还是**虚拟用户画像推演访谈**——
   *   两条主线共用这一个入口，但产出的证据资格从此分野（I-28）。
   */
  createInterviewFromWizard: {
    method: "POST", path: "/interviews/wizard",
    in: z.object({
      scope: InterviewScope,
      sourceKind: InterviewSourceKind,
      templateId: z.string().nullable(),
      subjectIds: z.array(z.string()),
      context: z.object({
        who: z.string(), situation: z.string(), decision: z.string(),
      }).strict(),
    }).strict(),
    out: z.object({
      interviewId: z.string(),
      outlineId: z.string(),
      outlineStatus: z.literal("pending_confirm"),
    }).strict(),
    err: [
      "SPLIT_SESSION_REQUIRED", "SAME_ORG_LIMIT",
      "AI_GENERATION_UNAVAILABLE", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /**
   * generateOutline —— AI 生成大纲。
   * ⚠ 生成失败**保留上一版大纲，不清空**。
   * ⚠ 输入**只经 Context API**（I-33），并受 O-05 过滤（I-4）。
   * ⚠ `force: true` 才覆盖已手改段落；否则 `OUTLINE_OVERWRITE_NEEDS_CONFIRM`，
   *   取消则修改保留（A3）。
   */
  generateOutline: {
    method: "POST", path: "/interviews/:interviewId/outline/generate",
    in: z.object({
      interviewId: z.string(), force: z.boolean().optional(),
    }).strict(),
    out: z.object({
      outlineId: z.string(),
      sections: z.array(OutlineSection),
      status: z.literal("pending_confirm"),
    }).strict(),
    err: [
      "OUTLINE_OVERWRITE_NEEDS_CONFIRM", "AI_GENERATION_UNAVAILABLE", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /** updateOutlineSection —— 逐段手改 */
  updateOutlineSection: {
    method: "PUT", path: "/interviews/outline-sections/:sectionId",
    in: z.object({
      sectionId: z.string(),
      objective: z.string().nullable(),
      openers: z.array(z.string()).nullable(),
      minutes: z.number().int().nonnegative().nullable(),
    }).strict(),
    out: z.object({
      outlineId: z.string(),
      sections: z.array(OutlineSection),
      status: OutlineStatus,
    }).strict(),
    err: [
      "OUTLINE_INCOMPLETE", "DURATION_EXCEEDS_PLAN",
      "CONCURRENT_MODIFICATION", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /** confirmOutline —— 逐段确认。⚠ 未确认即进现场由 `startSession` **服务端拒绝**（I-10） */
  confirmOutline: {
    method: "POST", path: "/interviews/outlines/:outlineId/confirm",
    in: z.object({ outlineId: z.string() }).strict(),
    out: z.object({
      outlineId: z.string(),
      sections: z.array(OutlineSection),
      status: z.literal("confirmed"),
    }).strict(),
    err: [
      "OUTLINE_INCOMPLETE", "DURATION_EXCEEDS_PLAN",
      "CONCURRENT_MODIFICATION", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /** readResearchPlanParams —— ⚠ `retentionDays` 是**只读投影**（单源在项目参数，I-12） */
  readResearchPlanParams: {
    method: "GET", path: "/interviews/:interviewId/research-plan",
    in: z.object({ interviewId: z.string() }).strict(),
    out: ResearchPlanParams,
    err: [
      "RETENTION_PARAMS_MISSING", "CONCURRENT_MODIFICATION", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /**
   * updateResearchPlanParams —— ⚠ **`in` 里没有 `retentionDays`**：
   * 改它要去改项目的「材料保留期」。契约层就不给第二个写入口（I-12 的机械落点）。
   */
  updateResearchPlanParams: {
    method: "PUT", path: "/interviews/:interviewId/research-plan",
    in: z.object({
      interviewId: z.string(),
      plannedMinutes: z.number().int().positive(),
      sameOrgLimit: z.number().int().positive(),
      trainingProhibited: z.boolean(),
      dataController: z.string(),
      contactName: z.string(),
      complianceEmail: z.string(),
    }).strict(),
    out: ResearchPlanParams,
    err: [
      "RETENTION_PARAMS_MISSING", "CONCURRENT_MODIFICATION", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /* ── D 组 · 受访者授权（uc-6-3）───────────────────────────────── */

  /**
   * issueSigningToken —— 发授权链接（7 天、一次性）。
   * ⚠ 四个渲染变量（保留期/数据控制方/联系人/合规邮箱）任一缺失 ⇒ `RETENTION_PARAMS_MISSING`，
   *   **不发**。发一份告知不完整的同意书**比不发更糟**（E2）。
   */
  issueSigningToken: {
    method: "POST", path: "/interviews/:interviewId/signing-tokens",
    in: z.object({ interviewId: z.string(), subjectId: z.string() }).strict(),
    out: z.object({
      tokenId: z.string(), url: z.string(), expiresAt: z.string(),
    }).strict(),
    err: [
      "RETENTION_PARAMS_MISSING", "CONTACT_REQUIRED",
      "NO_INTERVIEW_ACCESS", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /**
   * getConsentPage —— 受访者打开授权页。
   * ⚠ 四项措辞与降级语义**逐字属契约**（AC3）：取消「交给 AI 做分析」当场显示
   *   「你的话只会以原文引述出现，不参与任何自动归纳」；取消署名当场显示
   *   「一律写成『某物流园区运营总监』」。
   * ⚠ `TOKEN_INVALID` 覆盖不存在/过期/已撤销/已使用四种，**不泄露任何访谈内容**。
   */
  getConsentPage: {
    method: "GET", path: "/interviews/consent/:token",
    in: z.object({ token: z.string() }).strict(),
    out: z.object({
      session: z.object({
        subjectAlias: z.string(),
        whenAt: z.string(),
        durationMinutes: z.number().int().nonnegative(),
      }).strict(),
      /** 恒四条，与 `ConsentKey` 一一对应 */
      items: z.array(ConsentItemCopy),
      controller: z.object({
        org: z.string(), contactName: z.string(), complianceEmail: z.string(),
      }).strict(),
      snapshotId: z.string(),
    }).strict(),
    err: ["TOKEN_INVALID"] as const,
  },

  /**
   * submitConsent —— 提交（含 `[全部拒绝]`）。
   * ⚠ **四位全 false 是合法完整结果**，不是失败态，访谈照常可进行。
   * ⚠ 写失败必须**显式对受访者可见**且保留选择（`CONSENT_WRITE_FAILED`）——
   *   **不得显示成功**。最严重的失败模式是「系统认为已授权但本人没提交」。
   * ⚠ 提交同时：签署令牌作废（一次性）+ 签发**门户长效令牌**（I-13）。
   */
  submitConsent: {
    method: "POST", path: "/interviews/consent/:token/submit",
    in: z.object({ token: z.string(), bits: ConsentBits }).strict(),
    out: z.object({
      submissionId: z.string(),
      submittedAt: z.string(),
      snapshotId: z.string(),
      portalToken: z.object({
        tokenId: z.string(), url: z.string(), expiresAt: z.string(),
      }).strict(),
    }).strict(),
    err: [
      "TOKEN_INVALID", "CONSENT_WRITE_FAILED",
      "CONSENT_VERSION_CONFLICT", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /**
   * getConsentMirror —— 研究员侧**只读**镜像。
   * ⚠ **本束不提供任何写他人同意位的操作。** `CONSENT_STAFF_READONLY` 存在的唯一目的，
   *   是让门控能对「构造出来的写请求」断言被拒（I-1 / V4）。
   */
  getConsentMirror: {
    method: "GET", path: "/interviews/:interviewId/consent-mirror",
    in: z.object({ interviewId: z.string() }).strict(),
    out: z.object({
      rows: z.array(z.object({
        subjectId: z.string(),
        bits: ConsentBits,
        submittedAt: z.string().nullable(),
        consentStatus: z.string(),
      }).strict()),
      /** 形如 `"3/4"`——研究员任何时刻都要能看到这个数 */
      grantedOfFour: z.string(),
    }).strict(),
    err: ["NO_INTERVIEW_ACCESS"] as const,
  },

  /**
   * configureSessionRolesAndSwitches —— 本场角色 + 七开关。
   * ⚠ 角色用 `SessionRole`（研究员/联合主持/受访者/观察者/记录 agent），
   *   **不是工作坊四角色**。
   * ⚠ 第七开关 `showAiSuggestionsToSubjects` **默认关**；关闭时服务端**不下发**（I-34）。
   */
  configureSessionRolesAndSwitches: {
    method: "PUT", path: "/interviews/:interviewId/session-config",
    in: z.object({
      interviewId: z.string(),
      roles: z.array(z.object({
        subjectId: z.string(), role: SessionRole,
      }).strict()),
      switches: SevenSwitches,
    }).strict(),
    out: z.object({
      roles: z.array(z.object({
        subjectId: z.string(), role: SessionRole,
      }).strict()),
      switches: SevenSwitches,
    }).strict(),
    err: ["NO_INTERVIEW_ACCESS", "CONCURRENT_MODIFICATION"] as const,
  },

  /**
   * startSession —— **开始访谈的硬门禁**。
   * ⚠ **前端禁用 + 服务端拒绝两侧都要验收**。界面出口是 `[去授权]`，
   *   **不存在「仍要开始」的绕过按钮**——所以本操作没有任何 `force` 入参。
   * ⚠ 多人场部分人未授权：其余人可正常进行，未授权者标
   *   「授权未完成，不会被录音或转写」（E5）。
   */
  startSession: {
    method: "POST", path: "/interviews/:interviewId/start",
    in: z.object({ interviewId: z.string() }).strict(),
    out: z.object({
      startedAt: z.string(),
      /** 未授权但仍在场者——他们不被录音/转写，但访谈照常 */
      excludedSubjectIds: z.array(z.string()),
    }).strict(),
    err: [
      "CONSENT_REQUIRED", "OUTLINE_NOT_CONFIRMED",
      "NO_INTERVIEW_ACCESS", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /**
   * requestWithdrawal —— 五步撤回编排（与 uc-6-6 共用底座）。
   * ⚠ **部分撤回**只对被撤项执行，其余同意位不受影响。
   * ⚠ 第 03 步**标失效不删除**；对外已发布内容走**人工确认后替换**（D-19，两个方向都禁止静默）。
   * ⚠ 第 04 步**只能产生一条给拍板人的复核任务**，禁止自动改写结论；
   *   超时的后果是**催办，不是自动化**（E4）。
   * ⚠ 访谈进行中收紧某项：**即时生效**，正在跑的 AI 归纳任务**中止**，不等到访谈结束。
   */
  requestWithdrawal: {
    method: "POST", path: "/interviews/withdrawals",
    in: z.object({
      subjectId: z.string(),
      scope: z.array(ConsentKey),
      reason: z.string().nullable(),
      origin: WithdrawalOrigin,
    }).strict(),
    out: z.object({
      withdrawalId: z.string(),
      /** 恒五步 */
      steps: z.array(WithdrawalStep),
    }).strict(),
    err: [
      "TOKEN_SCOPE_VIOLATION", "WITHDRAWAL_IN_PROGRESS", "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /** getWithdrawalStatus —— 撤回进度 */
  getWithdrawalStatus: {
    method: "GET", path: "/interviews/withdrawals/:withdrawalId",
    in: z.object({ withdrawalId: z.string() }).strict(),
    out: z.object({ steps: z.array(WithdrawalStep) }).strict(),
    err: ["DEPENDENCY_UNAVAILABLE"] as const,
  },

  /**
   * issueDeletionReceipt —— 出删除回执。
   * ⚠ **物理删除未真正完成前不得发出回执**（E3）——`ERASURE_NOT_COMPLETE`
   *   是这条不变量的唯一守门人。回执一旦发出就是对受访者的承诺。
   */
  issueDeletionReceipt: {
    method: "POST", path: "/interviews/withdrawals/:withdrawalId/receipt",
    in: z.object({ withdrawalId: z.string() }).strict(),
    out: z.object({
      scope: z.array(ConsentKey),
      completedAt: z.string(),
      verifiableId: z.string(),
    }).strict(),
    err: ["ERASURE_NOT_COMPLETE", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /* ── E 组 · 现场（uc-6-4）─────────────────────────────────────── */

  /**
   * getStageState —— 顶部状态条 + 三栏。
   * ⚠ `授权 N/4` 与「X 不参与 AI 分析」**常驻**——让研究员任何时刻知道
   *   这个人的话能不能给 AI。
   * ⚠ 空态：新开一场无发言时三栏各显示**真实空态**，不生成示例建议或假逐字稿。
   */
  getStageState: {
    method: "GET", path: "/interviews/:interviewId/stage",
    in: z.object({ interviewId: z.string() }).strict(),
    out: z.object({
      elapsed: z.number().int().nonnegative(),
      remaining: z.number().int(),
      /** ⚠ 转写失败条目**单列可重试**，逐字稿留可见缺口，**不静默丢段**（E8） */
      transcriptionFailed: z.number().int().nonnegative(),
      proofreadPending: z.number().int().nonnegative(),
      recording: z.boolean(),
      translating: z.string().nullable(),
      auth: z.object({
        grantedOfFour: z.string(),
        /** 常驻显示：这些人的话不参与 AI 分析 */
        aiOptOutNames: z.array(z.string()),
      }).strict(),
      roster: z.array(z.object({
        subjectId: z.string(), displayName: z.string(), role: SessionRole,
      }).strict()),
      outlineProgress: z.string(),
      sections: z.array(OutlineSection),
      rq: z.array(RqCoverage),
    }).strict(),
    err: ["NO_INTERVIEW_ACCESS", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /**
   * setOutlineSectionStatus —— **只有人能写**。
   * ⚠ 记录 agent（Echo）**只能写转写，不写任何状态字段**（R5）——
   *   `writerOrigin` 固定为 `"human"` 正是这条的接口投影。
   */
  setOutlineSectionStatus: {
    method: "POST", path: "/interviews/outline-sections/:sectionId/status",
    in: z.object({
      sectionId: z.string(), status: OutlineSectionStatus,
    }).strict(),
    out: z.object({
      sectionId: z.string(),
      status: OutlineSectionStatus,
      writerOrigin: z.literal("human"),
    }).strict(),
    err: ["AI_WRITE_FORBIDDEN", "CONCURRENT_MODIFICATION", "NO_INTERVIEW_ACCESS"] as const,
  },

  /** setRqCoverage —— 同上，只有人能写 */
  setRqCoverage: {
    method: "POST", path: "/interviews/:interviewId/rq-coverage",
    in: z.object({
      interviewId: z.string(), rqId: z.string(), value: RqCoverageValue,
    }).strict(),
    out: RqCoverage,
    err: ["AI_WRITE_FORBIDDEN", "CONCURRENT_MODIFICATION", "NO_INTERVIEW_ACCESS"] as const,
  },

  /**
   * evaluateSpeakingBalance —— 发言均衡私下提醒。
   * ⚠ 触发需**同时**满足「连续发言 ≥ 阈值（默认 240 秒，可配）」与「他人举手/未答」。
   *   只满足时长而无人举手时**不触发**——否则会在正常长叙述时反复打断研究员
   *   （后台反馈「打断时机过早 👎9」的教训，O-36）。
   * ⚠ **私下 = 只在研究员这一栏出现，不广播、不对受访者可见**（V5 ③）。
   */
  evaluateSpeakingBalance: {
    method: "GET", path: "/interviews/:interviewId/speaking-balance",
    in: z.object({ interviewId: z.string() }).strict(),
    out: z.object({
      alert: z.object({
        continuousSeconds: z.number().int().nonnegative(),
        pendingSpeakerId: z.string(),
        text: z.string(),
      }).strict().nullable(),
    }).strict(),
    err: ["NO_INTERVIEW_ACCESS"] as const,
  },

  /** inviteSpeaker —— 私下邀请某人发言 */
  inviteSpeaker: {
    method: "POST", path: "/interviews/:interviewId/invite-speaker",
    in: z.object({ interviewId: z.string(), subjectId: z.string() }).strict(),
    out: z.object({ invitedAt: z.string(), broadcast: z.literal(false) }).strict(),
    err: ["NO_INTERVIEW_ACCESS"] as const,
  },

  /**
   * listCopilotSuggestions —— 副驾驶建议。
   * ⚠ **副驾驶不可用时现场记录必须继续可用**（转录、提纲勾选、标引述、覆盖度全部照常，E9）——
   *   所以 `COPILOT_UNAVAILABLE` 只影响本端口，不影响 `getStageState`。
   * ⚠ 观察员的人类私密建议走同一栏但 `origin: human_observer`，
   *   **不经 AI 加工原样呈现**并标出提出人。
   * ⚠ 受访者端：`showAiSuggestionsToSubjects` 关闭时**响应体不含该字段**（I-34）。
   */
  listCopilotSuggestions: {
    method: "GET", path: "/interviews/:interviewId/copilot-suggestions",
    in: z.object({
      interviewId: z.string(), since: z.string().optional(),
    }).strict(),
    out: z.object({ items: z.array(CopilotSuggestion) }).strict(),
    err: [
      "SUGGESTION_NO_SOURCE", "SUGGESTION_NOT_FOR_SUBJECT", "COPILOT_UNAVAILABLE",
    ] as const,
  },

  /** actOnSuggestion —— 采纳 / 编辑后采纳 / 忽略 */
  actOnSuggestion: {
    method: "POST", path: "/interviews/copilot-suggestions/:suggestionId/act",
    in: z.object({
      suggestionId: z.string(),
      outcome: SuggestionOutcome,
      editedText: z.string().nullable(),
    }).strict(),
    out: z.object({
      suggestionId: z.string(), outcome: SuggestionOutcome, actedAt: z.string(),
    }).strict(),
    err: ["SUGGESTION_NO_SOURCE", "COPILOT_UNAVAILABLE"] as const,
  },

  /**
   * endAndTranscribe —— 结束并转写。
   * ⚠ 结束页**立刻**返回 5 个 RQ 的覆盖态（AC1）；
   *   转写失败条目**单列可重试，不静默丢段**（E8）。
   */
  endAndTranscribe: {
    method: "POST", path: "/interviews/:interviewId/end",
    in: z.object({ interviewId: z.string() }).strict(),
    out: z.object({
      coverageSummary: z.array(RqCoverage),
      pending: z.object({
        transcriptionFailed: z.number().int().nonnegative(),
        proofread: z.number().int().nonnegative(),
      }).strict(),
    }).strict(),
    err: ["TRANSCRIPTION_FAILED", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /* ── F 组 · 回流成洞察（uc-6-5）───────────────────────────────── */

  /**
   * buildInterviewContextPack —— **per-speaker 前置过滤**（本束合规核心，F93）。
   * ⚠ **过滤发生在这里，不在出口**：`ai_analysis = false` 的受访者片段
   *   **根本不进 `items`**（I-4 / O-05）。出口遮盖是错的实现：模型已经读过了。
   * ⚠ `omissions` 只记**类别与条数**，不泄露被排除者的内容。
   * ⚠ 🔗 `omissions[].reason` 的枚举是 **context-pack 束的单源**（phase-00 已收敛为 7 类），
   *   本束**直接 import 它，不再造一份**——这正是本仓「同一事实两处声明」的高发点。
   */
  buildInterviewContextPack: {
    method: "POST", path: "/interviews/:interviewId/context-pack",
    in: z.object({
      interviewId: z.string(),
      purpose: z.enum(["copilot", "insight", "outline", "template-extract"]),
    }).strict(),
    out: z.object({
      contextPackId: z.string(),
      items: z.array(z.object({
        itemId: z.string(), segmentId: z.string(), subjectId: z.string(),
      }).strict()),
      omissions: z.array(z.object({
        /** ⚠ **引用 context-pack 束的单源枚举**，本束不重列七类 */
        reason: OmissionReasonSchema,
        count: z.number().int().nonnegative(),
      }).strict()),
    }).strict(),
    err: ["DEPENDENCY_UNAVAILABLE"] as const,
  },
} as const;
