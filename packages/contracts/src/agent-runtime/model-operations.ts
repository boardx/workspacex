/**
 * Model pool management and model routing operations for the agent-runtime contract.
 */
import { z } from "zod";
import {
  ModelKind,
  ModelShape,
  ModelStatus,
  AdmissionTestItem,
  AdmissionVerdict,
  DisableMode,
  ModelConsumer,
  ModelPurpose,
  RoutingOutcome,
  TaskKind,
  CompositeMember,
  ModelCandidate,
  ModelPoolRow,
  RoutingDecision,
  AdmissionTestRecord,
} from "./schemas";

export const modelOperations = {
  /* ───────────── A 组 · 模型池（F48–F51）───────────── */

  /**
   * UC-20.1 R3 步骤 1–3：接入一个模型。落 `待测试`（I-1 的前置）。
   * ⚠ 凭据加密存储、**永不回显**（I-6）；E2：凭据被拒时**不保存半截配置**。
   */
  registerModel: {
    method: "POST",
    path: "/models",
    in: z
      .object({
        kind: ModelKind,
        shape: ModelShape,
        vendor: z.string().min(1),
        displayName: z.string().min(1),
        capabilityTags: z.array(z.string()),
        contextWindow: z.number().int().positive(),
        unitPrice: z.number().nonnegative(),
        /** ⚠ 受控枚举来自组织配置（I-8 / O-38）；配置外的值 ⇒ `COMPLIANCE_ATTR_UNKNOWN` */
        complianceAttrs: z.array(z.string()),
        /** ⚠ **只写不读**：任何 out 里都不会再出现它（I-6） */
        credential: z.string().nullable(),
        endpoint: z.string().nullable(),
        members: z.array(CompositeMember),
      })
      .strict(),
    out: z.object({ modelId: z.string(), status: ModelStatus }).strict(),
    err: [
      "NOT_ORG_ADMIN",
      "COMPLIANCE_ATTR_UNKNOWN",
      "DEPENDENCY_UNAVAILABLE",
      "REQUEST_TIMEOUT",
    ] as const,
  },

  /**
   * A2：`[配置]` 修改接入参数。
   * ⚠ **改凭据或端点 ⇒ 状态自动回 `待测试`**（`RETEST_REQUIRED` 语义）并从所有下拉中消失（V6）。
   * ⚠ 合规属性变更**须留痕**（它影响可选范围与机密路由）。
   */
  configureModel: {
    method: "PATCH",
    path: "/models/:modelId",
    in: z
      .object({
        modelId: z.string(),
        patch: z
          .object({
            displayName: z.string().optional(),
            capabilityTags: z.array(z.string()).optional(),
            complianceAttrs: z.array(z.string()).optional(),
            credential: z.string().optional(),
            endpoint: z.string().optional(),
          })
          .strict(),
        expectedVersion: z.string(),
      })
      .strict(),
    out: z
      .object({
        modelId: z.string(),
        status: ModelStatus,
        /** true ⇒ 本次改动触发了 `RETEST_REQUIRED` 语义，状态已回 `待测试` */
        retestRequired: z.boolean(),
      })
      .strict(),
    err: [
      "NOT_ORG_ADMIN",
      "VERSION_CHANGED",
      "COMPLIANCE_ATTR_UNKNOWN",
      "RETEST_REQUIRED",
      "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /**
   * 五项第 1 项的真实探活。
   * ⚠ E1：失败必须给出**具体原因**，**不得把失败呈现为「待测试」而无说明**。
   * ⚠ **是否纳入 phase-1 [待定]**（domain ⑫）——形状先落，纳入与否是签核人的事。
   */
  probeConnectivity: {
    method: "POST",
    path: "/models/:modelId/probe",
    in: z.object({ modelId: z.string() }).strict(),
    out: z
      .object({
        reachable: z.boolean(),
        latencyMs: z.number().int().nonnegative(),
        /** ⚠ null 仅在 `reachable: true` 时合法——失败必须说清是哪一种 */
        failureKind: z.enum(["credential", "unreachable", "timeout"]).nullable(),
      })
      .strict(),
    err: ["NOT_ORG_ADMIN", "DEPENDENCY_UNAVAILABLE", "REQUEST_TIMEOUT"] as const,
  },

  /**
   * UC-20.1 R3 步骤 5：五项人工判读记录。
   * ⚠ **append-only**（I-7）：改判**产生第二条**，历史不被覆盖（E4/V5）。
   * ⚠ 测试结论**不可由使用方自填**；O-35：不打分、不设分数线，`evidence` 必填。
   * ⚠ E3：改判为「不通过」时**自动走与停用同一套级联**，退出动作留痕。
   */
  recordAdmissionTest: {
    method: "POST",
    path: "/models/:modelId/admission-tests",
    in: z
      .object({
        modelId: z.string(),
        item: AdmissionTestItem,
        verdict: AdmissionVerdict,
        evidence: z.string().min(1),
      })
      .strict(),
    out: AdmissionTestRecord,
    err: ["NOT_ORG_ADMIN", "DEPENDENCY_UNAVAILABLE"] as const,
  },

  /**
   * UC-20.2 R3 步骤 1。前置：**五项全部「通过」**（I-1）。
   * ⚠ `ADMISSION_TESTS_INCOMPLETE` 的 detail **必须指出卡在哪一项**——
   *   只说「测试未完成」时，管理员无从下手，这道门就退化成一个谜。
   */
  enableModel: {
    method: "POST",
    path: "/models/:modelId/enable",
    in: z.object({ modelId: z.string(), expectedVersion: z.string() }).strict(),
    out: z.object({ modelId: z.string(), status: ModelStatus }).strict(),
    err: [
      "NOT_ORG_ADMIN",
      "ADMISSION_TESTS_INCOMPLETE",
      "COMPOSITE_MEMBER_DISABLED",
      "VERSION_CHANGED",
    ] as const,
  },

  /**
   * 停用前的引用枚举——**无清单不得停用**。
   * ⚠ 四类引用 + **进行中调用数 N**（D-U5 的确认框要显示它）。
   * ⚠ 引用为空时返回空数组（**真实空态，不造数**）。
   */
  listModelReferences: {
    method: "GET",
    path: "/models/:modelId/references",
    in: z.object({ modelId: z.string() }).strict(),
    out: z
      .object({
        /** 停用后必须携带它调 `disableModel`，否则拒绝——「无清单不得停用」的落点 */
        referenceSnapshotId: z.string(),
        agents: z.array(z.string()),
        skills: z.array(z.string()),
        blueprintPolicies: z.array(z.string()),
        activeProjects: z.array(z.string()),
        inFlightCalls: z.number().int().nonnegative(),
      })
      .strict(),
    err: ["NOT_ORG_ADMIN", "REQUEST_TIMEOUT"] as const,
  },

  /**
   * UC-20.2 R3 步骤 3–4：停用与级联（**均为硬约束**）。
   *   · 新的选择：从所有选择器**消失**（不置灰，直接不出现）
   *   · 已有引用：转 `依赖失败` 并**停止被载入**，**不静默改配**（I-16）
   *   · `interrupt` = 立即中断并返回「该能力已被管理员停用」；`drain` = 跑完当前一轮，新调用即拒
   *   · **绝不静默换模型**
   * ⚠ `LAST_SELF_HOSTED_MODEL`：二次确认框须逐字说明「含机密任务将确定性失败」；
   *   **是否直接阻断 [待定]** → `KNOWN_CONTRACT_GAPS.AR5`。
   */
  disableModel: {
    method: "POST",
    path: "/models/:modelId/disable",
    in: z
      .object({
        modelId: z.string(),
        referenceSnapshotId: z.string(),
        mode: DisableMode,
        reason: z.string().min(1),
        expectedVersion: z.string(),
      })
      .strict(),
    out: z
      .object({
        disabled: z.literal(true),
        affectedAgentIds: z.array(z.string()),
        affectedSkillIds: z.array(z.string()),
        affectedProjectIds: z.array(z.string()),
        interruptedCalls: z.number().int().nonnegative(),
      })
      .strict(),
    err: [
      "NOT_ORG_ADMIN",
      "LAST_SELF_HOSTED_MODEL",
      "VERSION_CHANGED",
      "DEPENDENCY_UNAVAILABLE",
    ] as const,
  },

  /**
   * 管理台的模型池列表（#1381 design-delta）。收口 `POOL_LISTING_GAP`——F48 的
   * `user_visible_behavior` 说管理台要展示 kind / vendor / 能力标签 / 上下文窗口 / 单价 /
   * 合规属性 / 状态，此前 57 条操作没有一条把这些字段读出来，这一条补上。
   * ⚠ 组织取自会话主体，不接受任何过滤参数——`listSelectableModels` 才是「可选范围」那条，
   *   两者不是同一份清单，别合并（domain/model/registry.ts 文件头）。
   * ⚠ 空池返回 `[]`，前端渲染真实空态（uc-0-5 R12 V1 的模型半边）。
   */
  listModelPool: {
    method: "GET",
    path: "/models",
    in: z.object({}).strict(),
    out: z.array(ModelPoolRow),
    err: ["NOT_ORG_ADMIN"] as const,
  },

  /**
   * **可选范围过滤器（唯一实现，三处复用）**。
   * ⚠ 候选集 = `已启用` 集合（I-2，**口径② 待裁决** → `KNOWN_CONTRACT_GAPS.AR6`）。
   * ⚠ **过滤在服务端**：即使前端被篡改也选不到未启用模型。
   * ⚠ `purpose = confidential` 时再收窄到 `self-hosted`（与 `routeModelCall` **同一判据**）。
   * ⚠ 候选为空 ⇒ 返回 `[]`，前端显示**真实空态**，**不预置默认值**。
   */
  listSelectableModels: {
    method: "GET",
    path: "/models/selectable",
    in: z.object({ consumer: ModelConsumer, purpose: ModelPurpose.nullable() }).strict(),
    out: z.array(ModelCandidate),
    err: ["ROLE_INSUFFICIENT"] as const,
  },

  /**
   * 🔴 **机密硬路由的唯一执行点**（UC-20.3，本束安全内核）。
   *
   * 判定顺序（**顺序本身是契约**）：
   *   1. 逐项判机密性 —— 读 Context Pack 各 item 的 `artifactVersionId` 机密标记，
   *      **不得自行另查一套库**（I-13 / X-7）；标记缺失或冲突 ⇒ **从严按含机密**（I-12）
   *   2. 含机密 ⇒ 候选集 = `已启用 ∩ self-hosted`（I-10，⚠ 口径① 待裁 → `AR6`）
   *   3. 不含机密 ⇒ 候选集 = `已启用`
   *   4. 无可用自托管 ⇒ **明确失败**，**绝不回落闭源、绝不静默丢弃机密内容后继续**（I-11）
   *   5. 含机密 ⇒ **禁止降级**（即使阈值已触发）
   *   6. 写 `RoutingDecision`（**含拒绝**），**不记机密原文**（I-13）
   *   7. 任何绕过尝试 ⇒ 拒绝 + **越权拦截计数 +1**
   *
   * ⚠ **两道防线缺一不可**：① 本用例 ② `assembleSystemPrompt` 的 `# 硬约束` 段。
   *   提示可被模型忽略，**不能只有 ②**。
   * ⚠ R5：**无角色豁免**——组织管理员亦不能为某次调用开绿灯（所以 err 里没有任何角色码）。
   * ⚠ E5：标记在调用发起后变更 ⇒ 以**发起时**判定为准并留痕；已完成的调用不追溯。
   * ⚠ R9：结果可在**同一次调用内**缓存，**不得跨调用缓存**。
   */
  routeModelCall: {
    method: "POST",
    path: "/model-calls/route",
    in: z
      .object({
        callId: z.string(),
        /** ⚠ **唯一取数入口**（I-50）：机密判据只能来自它 */
        contextPackId: z.string(),
        requestedModelId: z.string().nullable(),
        taskKind: TaskKind,
      })
      .strict(),
    out: z
      .object({
        selectedModelId: z.string(),
        decisionId: z.string(),
        /**
         * 降级**不是错误**（usecases.md 顶部逐字）：普通生成达阈值时自动降级并**在消息上标注**。
         * ⚠ null = 未降级。含机密时本字段**恒为 null**——含机密禁止降级。
         */
        degradedTo: z.string().nullable(),
      })
      .strict(),
    err: [
      "NO_LOCAL_MODEL_AVAILABLE",
      "CONFIDENTIAL_ROUTE_VIOLATION",
      "MODEL_NOT_SELECTABLE",
      "COMPOSITE_MEMBER_DISABLED",
      "MODEL_DEPENDENCY_FAILED",
      "PROVENANCE_WRITE_FAILED",
    ] as const,
  },

  /**
   * 提示层硬约束注入（**第二道防线**）。
   * ⚠ `# 硬约束` 段**必须逐字包含**「客户机密材料只能由本地模型处理」，
   *   且可在「AI 读到了什么」中被**只读审查**（14-brain 宿主，跨束）。
   */
  assembleSystemPrompt: {
    method: "POST",
    path: "/model-calls/system-prompt",
    in: z.object({ callId: z.string(), contextPackId: z.string() }).strict(),
    out: z
      .object({
        prompt: z.string(),
        /** ⚠ 五段**恒五段且有序**——少一段就是少一道可审查面 */
        sections: z.array(z.enum(["# 角色", "# 客户与项目上下文", "# 方法", "# 证据", "# 硬约束"])),
      })
      .strict(),
    err: ["DEPENDENCY_UNAVAILABLE"] as const,
  },

  /**
   * 路由决策检索。
   * ⚠ 落 `provenance_events`，与 UC-4.4 / 17-gov **共用同一份数据**（X-4），**不另建查询面**。
   */
  queryRoutingDecisions: {
    method: "GET",
    path: "/routing-decisions",
    in: z
      .object({
        projectId: z.string().nullable(),
        actorId: z.string().nullable(),
        since: z.string().nullable(),
        until: z.string().nullable(),
        outcome: RoutingOutcome.nullable(),
      })
      .strict(),
    out: z.array(RoutingDecision),
    err: ["ROLE_INSUFFICIENT"] as const,
  },
} as const;
