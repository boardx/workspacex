/**
 * @repo/contracts — API 契约的**唯一事实源**（ADR-020）
 *
 * 每个契约束一个模块。前后端、mock、OpenAPI 全部从这里派生，
 * **任何一样都不许手写第二份**——本项目已五次因「同一事实声明在两处」而漂移。
 */
export * as identity from "./identity";
export * as auth from "./auth";
export * as artifact from "./artifact";
export * as project from "./project";
export * as projectEvidence from "./project-evidence";
export * as files from "./files";
export * as orgAdmin from "./org-admin";
export * as homeConfig from "./home-config";
export * as assetGovernance from "./asset-governance";
export * as contextPack from "./context-pack";
export * as omissionReason from "./omission-reason";
export * as consentItem from "./consent-item";
export * as filterAction from "./filter-action";
export * as provenance from "./provenance";
export * as thresholds from "./thresholds";
export * as agentDefaults from "./agent-defaults";

/* ── phase-01 契约束 ─────────────────────────────────────────────── */
export * as interview from "./interview";
export * as interviewMarkdown from "./interview-markdown";
export * as recording from "./recording";
export * as canvas from "./canvas";
export * as chat from "./chat";
export * as chatFileUpload from "./chat-file-upload";
export * as agentRuntime from "./agent-runtime";
export * as standardCapabilities from "./standard-capabilities";
export * as agentPrivateChat from "./agent-private-chat";
export * as skills from "./skills";
export * as wave2Runtime from "./wave2-runtime";
export * as templates from "./templates";
export * as research from "./research";
export * as survey from "./survey";
export * as surveySource from "./survey-source";
export * as personalRealtimeTranscription from "./personal-realtime-transcription";

/* ── phase-03 契约束 ───────────────────────────────────────────────── */
export * as feedbackLoop from "./feedback-loop";

/* ── phase-10 契约束 ───────────────────────────────────────────────── */
// viewer-role 束的真实实现（F02，有真实 controller）：viewer-role.ts。
// live-collab-viewer-role.ts 是 #1721 先行落地的草案文件，本轮起降级为「仅供
// live-collab-module-routing/stage-aggregation 复用 VIEWER_SCOPE_DENIED 常量的
// 内部工具文件」，不再是 viewer-role 束的契约来源（third-artifact-map.json 同步）。
export * as viewerRole from "./viewer-role";
export * as liveCollabViewerRole from "./live-collab-viewer-role";
export * as liveCollabCheckin from "./live-collab-checkin";
export * as liveCollabModuleRouting from "./live-collab-module-routing";
export * as liveCollabSegmentEngine from "./live-collab-segment-engine";
export * as liveCollabStageAggregation from "./live-collab-stage-aggregation";

/* ── UX-9 冲刺（AG-UI 桥扩展轴）──────────────────────────────────── */
export * as aguiStateEvents from "./agui-state-events";
export * as deepAgentHitl from "./deep-agent-hitl";
export * as agentInterrupts from "./agent-interrupts";
/* ── issue #3367：AG-UI `RUN_ERROR` 的三类处置（出口类型门的单一事实源）──── */
export * as aguiRunError from "./agui-run-error";

/* ── TW-P0-3 计划编辑与执行控制（F972）─────────────────────────────── */
export * as planControl from "./plan-control";
export * as knowledgeGraph from "./chat-knowledge-graph";

/* ── phase-02 看板（F01）任务对象统一五态 ─────────────────────────────── */
export * as board from "./board";

/* ── 系统异常自动捕获（平台超管只读 + 前端上报） ─────────────────────── */
export * as systemErrorLogs from "./system-error-logs";
export * as systemDebugTrace from "./system-debug-trace";

/* ── 异步子任务派发（issue #2664）+ 后台任务面板（issue #2666）────────── */
export * as subtaskRun from "./subtask-run";

/* ── UC-17.8 Sprint 2 · 统一收件箱（反馈 + 系统异常 [+ B4 设计方案] 的只读投影，D2 替换旧三 tab）── */
export * as inbox from "./inbox";

/* ── UC-17.8 Sprint 3 · PM 设计工作台（Project 实体 + 推送到收件箱 + 双向关联地基）───────── */
export * as designWorkbench from "./design-workbench";

/* ── UC-17.8 Sprint 4 · AI 协作（B5：两束共用的「模型/退路」词汇，不新增路由）───────────── */
export * as designAiCollab from "./design-ai-collab";
export * as designPrototype from "./design-prototype";
export * as designHtmlPage from "./design-html-page";

/* ── 两级成员管理：平台级名册与角色调整（组织级在 org-admin 束）────────── */
export * as platformMembers from "./platform-members";

/* ── 运营状态屏：服务中断时长与可用性可视化（issue #2645）───────────────── */
export * as systemUptime from "./system-uptime";

/* ── phase-14 契约束（agent-kernel-unification，五束，2026-09-04 建，
 *   design-signoff.md 全部 status: pending，待人类签核）───────────────── */
export * as kernelGateway from "./kernel-gateway";
export * as streamingTransport from "./streaming-transport";
export * as planPermissions from "./plan-permissions";
export * as artifactsSteering from "./artifacts-steering";
export * as errorObservability from "./error-observability";
export * as sandboxSession from "./sandbox-session";
export * as standardBrowserTools from "./standard-browser-tools";

/** Live atomic Skill package editing, user-approved five-hour test release (#3249). */
export * as skillFileEdit from "./skill-file-edit";

/** 客户实例运行信号上报契约（超级实例 S2；2026-09-24 人类签核 D27，周期每天一次 D28）。 */
export * as instanceTelemetry from "./instance-telemetry";

/** 第一个价值时刻事件目录（E1；2026-09-24 签核 D33，漏斗计数并入 S2 usage 分节）。 */
export * as firstValueEvents from "./first-value-events";

/** D12 组织大脑图节点 kind / 开发过程投影边（super-instance-design §2）。 */
export * as ontologyProjection from "./ontology-projection";

/** backlog E6: Skill 目录三入口（按场景）——唯一事实源。 */
export * as skillEntryPoints from "./skill-entry-points";

/** backlog D3：CRM 联系人个人信息只在境内源站（边缘只存不透明 leadId）。 */
export * as crmContacts from "./crm-contacts";

/** Board 资源生命周期、成员角色与租户边界契约（#3926）。 */
export * as whiteboard from "./whiteboard";
export * as whiteboardDocument from "./whiteboard-document";
export * as whiteboardSync from "./whiteboard-sync";
export * as whiteboardCollaboration from "./whiteboard-collaboration";
export * as whiteboardAsset from "./whiteboard-asset";
export * as whiteboardImport from "./whiteboard-import";
export * as whiteboardOperation from "./whiteboard-operation";
export * as whiteboardActor from "./whiteboard-actor";
export * as whiteboardStorage from "./whiteboard-storage";

export * as whiteboardOrganize from "./whiteboard-organize";

/* ── phase-20 契约束（work-stack-foundation，五束，2026-09-28 建，
 *   design-signoff.md 全部 status: pending，人类授权先开发后补签）──────── */
export * as agentRole from "./agent-role";
export * as workSkillMeta from "./work-skill-meta";
export * as workSkillEvidenceLedger from "./work-skill-evidence-ledger";
export * as workflowRuntime from "./workflow-runtime";
export * as workflowCapabilityGrants from "./workflow-capability-grants";
export * as workContent from "./work-content";
export * as workEval from "./work-eval";

/** #4787 通用项目邀请（邮箱 / 链接 → 组织成员 + 通用项目 collaborator）。 */
export * as projectInvitation from "./project-invitation";

/* ── phase-21 契约束（billing-payment，两束，2026-10-01 建，
 *   design-signoff.md 待人类签核）────────────────────────────────────── */
export * as billingCredits from "./billing-credits";
export * as billingSubscription from "./billing-subscription";

export { tagInputLimits, type TagInputLimits } from "./tag-input-limits";

export * as platformOrganizations from "./platform-organizations";
export * as aiUsage from "./ai-usage";

export * as platformModelTests from "./platform-model-test";
export * as organizationCoreModel from "./organization-core-model";

export * as chatShare from "./chat-share";

export * as billingConsumption from "./billing-consumption";

/** #6088 draft pricing delta; runtime adoption requires the delta signoff. */
export * as billingPricing from "./billing-pricing";

/** #6099 proposed Team design; no runtime operations are registered. */
export * as billingTeam from "./billing-team";

export * as billingCreditCalendar from "./billing-credit-calendar";

export * as organizationPlan from "./organization-plan";

export * as entityLocalization from "./entity-localization";
export * as packLocalization from "./pack-localization";

export * as portablePackage from "./portable-package";

export * as memberCreditQuota from "./member-credit-quota";

/** User-approved AIDT shared working drafts and optional pure-human project communication. */
export * as aidtStages from "./aidt-stages";
export * as aidtCourses from "./aidt-courses";
export * as projectMemberChat from "./project-member-chat";

export * as aidtRunContext from "./aidt-run-context";

export * as workspaceMessaging from "./workspace-messaging";
export * as workspaceMessagingAi from "./workspace-messaging-ai";
export * as workspaceSpatial3d from "./workspace-spatial-3d";
export * as steelcaseSpaces from "./steelcase-spaces";
export * as localSync from "./local-sync";
export * as localAiRuntime from "./local-ai-runtime";
export * as runtimeExecution from "./runtime-execution";
