/**
 * @repo/contracts — **Single source of truth** for API contracts (ADR-020).
 *
 * One module per contract bundle. Frontend, backend, mocks, and OpenAPI all derive from here —
 * never hand-write a second copy (this repo previously drifted five times from duplicate facts).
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

/* ── phase-01 contract bundles ──────────────────────────────────────── */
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

/* ── phase-03 contract bundles ──────────────────────────────────────── */
export * as feedbackLoop from "./feedback-loop";

/* ── phase-10 contract bundles ──────────────────────────────────────── */
// Real implementation for the viewer-role bundle (F02, backed by a real controller): viewer-role.ts.
// live-collab-viewer-role.ts was an early draft from #1721, now demoted to an internal utility
// file solely for live-collab-module-routing/stage-aggregation to reuse VIEWER_SCOPE_DENIED;
// it is no longer the contract source for viewer-role (in sync with third-artifact-map.json).
export * as viewerRole from "./viewer-role";
export * as liveCollabViewerRole from "./live-collab-viewer-role";
export * as liveCollabCheckin from "./live-collab-checkin";
export * as liveCollabModuleRouting from "./live-collab-module-routing";
export * as liveCollabSegmentEngine from "./live-collab-segment-engine";
export * as liveCollabStageAggregation from "./live-collab-stage-aggregation";

/* ── UX-9 sprint (AG-UI bridge extension axis) ──────────────────────── */
export * as aguiStateEvents from "./agui-state-events";
export * as deepAgentHitl from "./deep-agent-hitl";
export * as agentInterrupts from "./agent-interrupts";
/* ── issue #3367: three dispositions for AG-UI `RUN_ERROR` (single source of truth) ── */
export * as aguiRunError from "./agui-run-error";

/* ── TW-P0-3 plan editing & execution control (F972) ────────────────── */
export * as planControl from "./plan-control";
export * as knowledgeGraph from "./chat-knowledge-graph";

/* ── phase-02 board (F01) unified five-state task enum ──────────────── */
export * as board from "./board";

/* ── Automatic system exception capture (platform superuser read + frontend report) ── */
export * as systemErrorLogs from "./system-error-logs";
export * as systemDebugTrace from "./system-debug-trace";

/* ── Async subtask dispatch (issue #2664) + background task panel (issue #2666) ────── */
export * as subtaskRun from "./subtask-run";

/* ── UC-17.8 Sprint 2: unified inbox (read-only projection of feedback + errors + B4 proposals) ── */
export * as inbox from "./inbox";

/* ── UC-17.8 Sprint 3: PM design workbench (Project entity + push to inbox + bidirectional links) ── */
export * as designWorkbench from "./design-workbench";

/* ── UC-17.8 Sprint 4: AI collaboration (B5 shared model/fallback vocabulary, no new routes) ───── */
export * as designAiCollab from "./design-ai-collab";
export * as designPrototype from "./design-prototype";
export * as designHtmlPage from "./design-html-page";

/* ── Two-tier member management: platform roster & role changes (org tier in org-admin) ── */
export * as platformMembers from "./platform-members";

/* ── Ops status screen: service outage duration & availability visualization (issue #2645) ── */
export * as systemUptime from "./system-uptime";

/* ── phase-14 contract bundles (agent-kernel-unification, five bundles, 2026-09-04,
 *   design-signoff.md all status: pending human signoff) ─────────────────────────────── */
export * as kernelGateway from "./kernel-gateway";
export * as streamingTransport from "./streaming-transport";
export * as planPermissions from "./plan-permissions";
export * as artifactsSteering from "./artifacts-steering";
export * as errorObservability from "./error-observability";
export * as sandboxSession from "./sandbox-session";
export * as standardBrowserTools from "./standard-browser-tools";

/** Live atomic Skill package editing, user-approved five-hour test release (#3249). */
export * as skillFileEdit from "./skill-file-edit";

/** Customer instance runtime telemetry reporting contract (Super-Instance S2; human signoff D27 on 2026-09-24, daily cadence D28). */
export * as instanceTelemetry from "./instance-telemetry";

/** First-value-moment event catalog (E1; signed off D33 on 2026-09-24, funnel counts merged into S2 usage section). */
export * as firstValueEvents from "./first-value-events";

/** D12 org-brain graph node kinds and dev-process projection edges (super-instance-design §2). */
export * as ontologyProjection from "./ontology-projection";

/** backlog E6: three scenario-based Skill catalog entry points — single source of truth. */
export * as skillEntryPoints from "./skill-entry-points";

/** backlog D3: CRM contact PII stays at the domestic origin (edge stores only opaque `leadId`). */
export * as crmContacts from "./crm-contacts";

/** Board resource lifecycle, member roles, and tenant boundary contracts (#3926). */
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

/* ── phase-20 contract bundles (work-stack-foundation, five bundles, 2026-09-28,
 *   design-signoff.md all status: pending, build-first signoff authorized) ── */
export * as agentRole from "./agent-role";
export * as workSkillMeta from "./work-skill-meta";
export * as workSkillEvidenceLedger from "./work-skill-evidence-ledger";
export * as workflowRuntime from "./workflow-runtime";
export * as workflowCapabilityGrants from "./workflow-capability-grants";
export * as workContent from "./work-content";
export * as workEval from "./work-eval";

/** #4787 general project invitations (email / link -> org member + project collaborator). */
export * as projectInvitation from "./project-invitation";

/* ── phase-21 contract bundles (billing-payment, two bundles, 2026-10-01,
 *   design-signoff.md pending human signoff) ─────────────────────────────── */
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
export * as aidtCloudPolicy from "./aidt-cloud-policy";
export * as dualEntryCapabilityGate from "./dual-entry-capability-gate";
export * as crossPlatformCapabilityMatrix from "./cross-platform-capability-matrix";

/* ── Project Brain v1.0 (S00 & industry packs exposed via subpath exports) ── */
export * as projectBrain from "./project-brain";
export * as consultingIoBoard from "./consulting-io-board";
