/**
 * Project Brain v1.0 single-source contract bundle (Rounds R21 & R30).
 *
 * Defines collaboration boundaries, 7 roles, A1 physical canvas geometry and deterministic
 * coordinate transforms, 6 typed sticky notes, 3 edge types, comments/votes/blocking objections,
 * immutable evidence references, step state machine, 10-phase x 3-step composable DAG engine,
 * 4 method presets, 8 working actions, 6 derived client summary records, blank method template
 * sanitizer, and the HTTP operations catalog.
 */
import { z } from "zod";
import type { Locale } from "./locale";
import { ProjectEvidenceSourceKind } from "./project-evidence";

const NonEmptyId = z.string().trim().min(1).max(200);
const Sha256Hex = z.string().regex(/^[a-f0-9]{64}$/);
const IsoDateTime = z.string().datetime();

/* ── 1. Bilingual Text Primitive ──────────────────────────────────────────── */

export const BilingualText = z.object({ zh: z.string().min(1), en: z.string().min(1) }).strict();
export type BilingualText = z.infer<typeof BilingualText>;

export function resolveBilingualText(text: BilingualText, locale: Locale | "zh" | "en"): string {
  return locale === "en" ? text.en : text.zh;
}

/* ── 2. Collaboration Boundaries & 7 Roles (FR-12) ────────────────────────── */

export const CollaborationBoundary = z.enum(["consulting_internal", "joint_project_room", "client_operations"]);
export type CollaborationBoundary = z.infer<typeof CollaborationBoundary>;

export const COLLABORATION_BOUNDARY_SPECS: Readonly<
  Record<CollaborationBoundary, { readonly boundary: CollaborationBoundary; readonly label: BilingualText; readonly summary: BilingualText }>
> = {
  consulting_internal: { boundary: "consulting_internal", label: { zh: "咨询内部工作区", en: "Consulting Internal Workspace" }, summary: { zh: "仅供咨询顾问与 FDE 进行内部分析、预研草稿与反证推演，客户侧不可见。", en: "Restricted to consulting partners and FDEs for internal drafts and counter-evidence prep." } },
  joint_project_room: { boundary: "joint_project_room", label: { zh: "联合项目室", en: "Joint Project Room" }, summary: { zh: "咨询团队与客户项目成员共同评审证据、共创蓝图并处理分歧的共享空间。", en: "Shared engagement workspace where consultants and client stakeholders co-design and review." } },
  client_operations: { boundary: "client_operations", label: { zh: "客户运营区", en: "Client Operations Environment" }, summary: { zh: "面向客户一线值班、IT 与业务负责人的生产放行、移交接管与持续运营空间。", en: "Client-owned production release, operational takeover, and post-handover observation space." } },
};

export const ProjectBrainRole = z.enum([
  "partner_consultant", "fde", "sponsor_business_lead", "frontline_backup",
  "client_it_data_owner", "qa_training_finance", "ai_assistant",
]);
export type ProjectBrainRole = z.infer<typeof ProjectBrainRole>;

export const PROJECT_BRAIN_ROLE_SPECS: Readonly<
  Record<ProjectBrainRole, { readonly role: ProjectBrainRole; readonly label: BilingualText; readonly summary: BilingualText; readonly canOwnOrReview: boolean; readonly isNaturalPersonRole: boolean }>
> = {
  partner_consultant: { role: "partner_consultant", label: { zh: "合伙人 / 主责顾问", en: "Partner / Lead Consultant" }, summary: { zh: "主持委托澄清、问题界定、方案取舍与试点结论建议。", en: "Leads mandate framing, root-cause synthesis, option trade-offs, and pilot recommendations." }, canOwnOrReview: true, isNaturalPersonRole: true },
  fde: { role: "fde", label: { zh: "前线部署工程师 (FDE)", en: "Forward Deployed Engineer (FDE)" }, summary: { zh: "负责数据盘点、沙箱装配、离线评测、影子回放与灰度执行装配。", en: "Owns data auditing, sandbox assembly, offline benchmarks, shadow replay, and release packaging." }, canOwnOrReview: true, isNaturalPersonRole: true },
  sponsor_business_lead: { role: "sponsor_business_lead", label: { zh: "客户发起人 / 业务负责人", en: "Client Sponsor / Business Lead" }, summary: { zh: "对业务范围、试点准入、生产放行商业签认与独立接管承担最终业务责任。", en: "Holds business authority over scope, pilot entry, production release signoff, and takeover." }, canOwnOrReview: true, isNaturalPersonRole: true },
  frontline_backup: { role: "frontline_backup", label: { zh: "一线执行与后备负责人", en: "Frontline Operator & Backup Lead" }, summary: { zh: "参与一线走查、受控试运行、无顾问盲演与接管后日常值班。", en: "Executes frontline walkthroughs, controlled trial operations, blind drills, and daily handover ops." }, canOwnOrReview: true, isNaturalPersonRole: true },
  client_it_data_owner: { role: "client_it_data_owner", label: { zh: "客户 IT 与数据负责人", en: "Client IT & Data Owner" }, summary: { zh: "核定数据分级访问、接口安全、回滚窗口、IT 双签放行与顾问权限清退。", en: "Governs tiered data access, system security boundaries, rollback locks, IT signoff, and privilege revocation." }, canOwnOrReview: true, isNaturalPersonRole: true },
  qa_training_finance: { role: "qa_training_finance", label: { zh: "质检 / 培训 / 财务治理", en: "QA, Training & Finance Governance" }, summary: { zh: "独立核对指标基线、异常兜底质量、合规红线与经营价值实测对账。", en: "Audits metric baselines, exception quality gates, compliance controls, and realized value accounting." }, canOwnOrReview: true, isNaturalPersonRole: true },
  ai_assistant: { role: "ai_assistant", label: { zh: "AI 协作助手", en: "AI Collaboration Assistant" }, summary: { zh: "仅在授权范围内辅助检索、归纳与草拟，绝不担任任何步骤负责人、复核人或签署人。", en: "Assists within permitted scopes only; never acts as step owner, reviewer, or approver." }, canOwnOrReview: false, isNaturalPersonRole: false },
};

export function canRoleOwnOrReview(role: ProjectBrainRole): boolean {
  return role !== "ai_assistant";
}

/* ── 3. A1 Physical Canvas Constants & Coordinate Transforms (UX-02) ──────── */

export const A1_PAPER_WIDTH_MM = 841 as const;
export const A1_PAPER_HEIGHT_MM = 594 as const;
export const A1_PAPER_UNITS_WIDTH = 1682 as const;
export const A1_PAPER_UNITS_HEIGHT = 1188 as const;
export const A1_PAPER_CENTER_X = 841 as const;
export const A1_PAPER_CENTER_Y = 594 as const;
export const A1_ZOOM_MIN = 0.45 as const;
export const A1_ZOOM_MAX = 5 as const;
export const A1_NOTE_DEFAULT_WIDTH = 309 as const;
export const A1_NOTE_DEFAULT_HEIGHT = 231 as const;
export const A1_NOTE_ROTATION_MIN_DEG = -3 as const;
export const A1_NOTE_ROTATION_MAX_DEG = 3 as const;

export const CanvasPoint = z.object({ x: z.number().finite(), y: z.number().finite() }).strict();
export type CanvasPoint = z.infer<typeof CanvasPoint>;

export const A1ViewportTransform = z
  .object({
    viewportWidth: z.number().positive(),
    viewportHeight: z.number().positive(),
    zoom: z.number().min(A1_ZOOM_MIN).max(A1_ZOOM_MAX),
    panX: z.number().finite(),
    panY: z.number().finite(),
  })
  .strict();
export type A1ViewportTransform = z.infer<typeof A1ViewportTransform>;

export interface A1ViewportGeometry {
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly zoom: number;
  readonly panX?: number;
  readonly panY?: number;
  readonly pan?: { readonly x: number; readonly y: number };
}

export function clampA1Zoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(A1_ZOOM_MAX, Math.max(A1_ZOOM_MIN, zoom));
}

export function computeA1BaseScale(viewportWidth: number, viewportHeight: number): number {
  if (!Number.isFinite(viewportWidth) || !Number.isFinite(viewportHeight) || viewportWidth <= 0 || viewportHeight <= 0) {
    throw new RangeError("Viewport dimensions must be finite positive numbers");
  }
  return Math.min(viewportWidth / A1_PAPER_UNITS_WIDTH, viewportHeight / A1_PAPER_UNITS_HEIGHT);
}

function resolveViewportParams(viewport: A1ViewportGeometry) {
  if (!Number.isFinite(viewport.zoom) || viewport.zoom <= 0) {
    throw new RangeError("Zoom must be a finite positive number");
  }
  const s = computeA1BaseScale(viewport.viewportWidth, viewport.viewportHeight);
  const panX = viewport.pan?.x ?? viewport.panX ?? 0;
  const panY = viewport.pan?.y ?? viewport.panY ?? 0;
  if (!Number.isFinite(panX) || !Number.isFinite(panY)) {
    throw new RangeError("Pan offsets must be finite numbers");
  }
  return { centerX: viewport.viewportWidth / 2, centerY: viewport.viewportHeight / 2, panX, panY, effectiveScale: s * viewport.zoom };
}

/** s = min(viewportW/1682, viewportH/1188); screen = viewportCenter + pan + (paper - [841, 594]) * s * z */
export function paperToScreen(paper: CanvasPoint, viewport: A1ViewportGeometry): CanvasPoint {
  const { centerX, centerY, panX, panY, effectiveScale } = resolveViewportParams(viewport);
  return {
    x: centerX + panX + (paper.x - A1_PAPER_CENTER_X) * effectiveScale,
    y: centerY + panY + (paper.y - A1_PAPER_CENTER_Y) * effectiveScale,
  };
}

/** paper = [841, 594] + (screen - viewportCenter - pan) / (s * z) */
export function screenToPaper(screen: CanvasPoint, viewport: A1ViewportGeometry): CanvasPoint {
  const { centerX, centerY, panX, panY, effectiveScale } = resolveViewportParams(viewport);
  return {
    x: A1_PAPER_CENTER_X + (screen.x - centerX - panX) / effectiveScale,
    y: A1_PAPER_CENTER_Y + (screen.y - centerY - panY) / effectiveScale,
  };
}

/* ── 4. Immutable EvidenceRef (DATA-01) ───────────────────────────────────── */

export const ProjectBrainEvidenceSourceKind = z.enum([
  ...ProjectEvidenceSourceKind.options,
  "aidt_deliverable",
  "project_artifact",
]);
export type ProjectBrainEvidenceSourceKind = z.infer<typeof ProjectBrainEvidenceSourceKind>;

export const EvidenceRef = z
  .object({
    sourceKind: ProjectBrainEvidenceSourceKind,
    assetId: NonEmptyId,
    assetRev: z.number().int().positive(),
    spanLocator: z.string().min(1).max(500),
    sha256Checksum: Sha256Hex,
    excerptPreview: z.string().max(280),
    revokedAt: IsoDateTime.nullable(),
  })
  .strict();
export type EvidenceRef = z.infer<typeof EvidenceRef>;
export const ProjectBrainEvidenceRef = EvidenceRef;
export type ProjectBrainEvidenceRef = EvidenceRef;

/* ── 5. 6 Typed Sticky Note Kinds & BoardNote (UX-02, FR-01) ──────────────── */

export const BoardNoteKind = z.enum(["fact", "observation", "idea", "conflict", "action", "decision"]);
export type BoardNoteKind = z.infer<typeof BoardNoteKind>;

export const BoardNoteVisibility = z.enum(["private_draft", "joint_room", "client_ops"]);
export type BoardNoteVisibility = z.infer<typeof BoardNoteVisibility>;

export const BoardNoteTypeSpec = z
  .object({
    kind: BoardNoteKind,
    hex: z.string().regex(/^#[0-9A-F]{6}$/i),
    label: BilingualText,
    summary: BilingualText,
  })
  .strict();
export type BoardNoteTypeSpec = z.infer<typeof BoardNoteTypeSpec>;

export const BOARD_NOTE_TYPE_SPECS: Readonly<Record<BoardNoteKind, BoardNoteTypeSpec>> = {
  fact: { kind: "fact", hex: "#A0F3E2", label: { zh: "事实", en: "Fact" }, summary: { zh: "可溯源至原始材料与校验摘要的客观事实记录。", en: "Verifiable factual claim anchored to immutable source evidence." } },
  observation: { kind: "observation", hex: "#FFE58D", label: { zh: "观察", en: "Observation" }, summary: { zh: "来自一线访谈、现场走查或运行日志的情境观察。", en: "Contextual finding from interviews, walkthroughs, or runtime logs." } },
  idea: { kind: "idea", hex: "#C4B4FF", label: { zh: "想法", en: "Idea" }, summary: { zh: "候选干预方案、假设或人机分工构想。", en: "Candidate hypothesis, option, or human-AI workflow concept." } },
  conflict: { kind: "conflict", hex: "#FFB9A4", label: { zh: "分歧", en: "Conflict" }, summary: { zh: "证据矛盾、口径不一或角色间尚未收敛的分歧点。", en: "Contradictory evidence, metric discrepancy, or unresolved trade-off." } },
  action: { kind: "action", hex: "#9ACEFF", label: { zh: "行动", en: "Action" }, summary: { zh: "明确责任人与核验条件的待执行工作项。", en: "Concrete next action with explicit owner and verification criteria." } },
  decision: { kind: "decision", hex: "#F6BBE0", label: { zh: "决定", en: "Decision" }, summary: { zh: "经授权自然人复核确认、无未解阻塞异议的正式决定。", en: "Human-verified decision cleared of open blocking objections." } },
};

export const SourceRevLink = z.object({ sourceNoteId: NonEmptyId, sourceRev: z.number().int().positive() }).strict();
export type SourceRevLink = z.infer<typeof SourceRevLink>;

export const BoardNote = z.object({
  id: NonEmptyId, boardId: NonEmptyId, projectId: NonEmptyId, kind: BoardNoteKind,
  title: z.string().min(1).max(200), preview: z.string().max(280), body: z.string().max(20000),
  x: z.number().finite(), y: z.number().finite(), width: z.number().positive(), height: z.number().positive(),
  rotationDeg: z.number().min(A1_NOTE_ROTATION_MIN_DEG).max(A1_NOTE_ROTATION_MAX_DEG),
  sheetIndex: z.number().int().nonnegative(), authorId: NonEmptyId, authorDisplayName: z.string().min(1).max(200),
  visibility: BoardNoteVisibility, rev: z.number().int().positive(), archivedAt: IsoDateTime.nullable(),
  evidenceRefs: z.array(EvidenceRef), sourceRevLinks: z.array(SourceRevLink), voteUserIds: z.array(NonEmptyId),
  commentCount: z.number().int().nonnegative(), openBlockingObjectionCount: z.number().int().nonnegative(),
  createdAt: IsoDateTime, updatedAt: IsoDateTime,
}).strict();
export type BoardNote = z.infer<typeof BoardNote>;

/* ── 6. 3 Edge Types & Validation (FR-02) ─────────────────────────────────── */

export const BoardEdgeKind = z.enum(["related", "conflict", "reference"]);
export type BoardEdgeKind = z.infer<typeof BoardEdgeKind>;

export const BOARD_EDGE_KIND_SPECS: Readonly<Record<BoardEdgeKind, { readonly kind: BoardEdgeKind; readonly label: BilingualText }>> = {
  related: { kind: "related", label: { zh: "关联", en: "Related" } },
  conflict: { kind: "conflict", label: { zh: "冲突", en: "Conflict" } },
  reference: { kind: "reference", label: { zh: "版本引用", en: "Pinned Reference" } },
};

const boardEdgeCommonShape = {
  id: NonEmptyId,
  boardId: NonEmptyId,
  projectId: NonEmptyId,
  fromNoteId: NonEmptyId,
  toNoteId: NonEmptyId,
  label: z.string().max(200).nullable(),
  createdBy: NonEmptyId,
  createdAt: IsoDateTime,
};

export const BoardEdge = z.discriminatedUnion("kind", [
  z.object({ ...boardEdgeCommonShape, kind: z.literal("related"), sourceRev: z.null().optional() }).strict(),
  z.object({ ...boardEdgeCommonShape, kind: z.literal("conflict"), sourceRev: z.null().optional() }).strict(),
  z.object({ ...boardEdgeCommonShape, kind: z.literal("reference"), sourceRev: z.number().int().positive() }).strict(),
]);
export type BoardEdge = z.infer<typeof BoardEdge>;

export interface BoardEdgeCandidate {
  readonly kind: BoardEdgeKind;
  readonly fromNoteId: string;
  readonly toNoteId: string;
  readonly sourceRev?: number | null;
}

export type BoardEdgeValidationResult =
  | { readonly valid: true }
  | { readonly valid: false; readonly reason: "SELF_LOOP" | "MISSING_SOURCE_REV" | "DUPLICATE_EDGE" };

export function validateBoardEdge(
  candidate: BoardEdgeCandidate,
  existingEdges: readonly BoardEdgeCandidate[] = [],
): BoardEdgeValidationResult {
  if (candidate.fromNoteId.trim() === candidate.toNoteId.trim()) {
    return { valid: false, reason: "SELF_LOOP" };
  }
  if (candidate.kind === "reference") {
    if (typeof candidate.sourceRev !== "number" || !Number.isInteger(candidate.sourceRev) || candidate.sourceRev <= 0) {
      return { valid: false, reason: "MISSING_SOURCE_REV" };
    }
  }
  const isDuplicate = existingEdges.some((edge) => {
    if (edge.kind !== candidate.kind || edge.fromNoteId !== candidate.fromNoteId || edge.toNoteId !== candidate.toNoteId) {
      return false;
    }
    return candidate.kind === "reference" ? edge.sourceRev === candidate.sourceRev : true;
  });
  return isDuplicate ? { valid: false, reason: "DUPLICATE_EDGE" } : { valid: true };
}

/* ── 7. Comments, Votes & Blocking Objections (FR-03, AT-14) ──────────────── */

export const NoteComment = z.object({
  id: NonEmptyId, noteId: NonEmptyId, boardId: NonEmptyId, projectId: NonEmptyId,
  authorId: NonEmptyId, authorDisplayName: z.string().min(1).max(200), body: z.string().min(1).max(4000),
  pinnedNoteRev: z.number().int().positive(), createdAt: IsoDateTime, resolvedAt: IsoDateTime.nullable(),
}).strict();
export type NoteComment = z.infer<typeof NoteComment>;

export const NoteVote = z.object({
  noteId: NonEmptyId, boardId: NonEmptyId, projectId: NonEmptyId, userId: NonEmptyId, createdAt: IsoDateTime,
}).strict();
export type NoteVote = z.infer<typeof NoteVote>;

/** Max 1 vote per user per note. Votes NEVER auto-promote any note to decision. */
export function recordNoteVote(
  existingVotes: readonly NoteVote[],
  candidateVote: NoteVote,
): { readonly votes: NoteVote[]; readonly added: boolean; readonly autoPromotesDecision: false } {
  const alreadyVoted = existingVotes.some((v) => v.noteId === candidateVote.noteId && v.userId === candidateVote.userId);
  if (alreadyVoted) return { votes: [...existingVotes], added: false, autoPromotesDecision: false };
  return { votes: [...existingVotes, candidateVote], added: true, autoPromotesDecision: false };
}

export const BlockingObjectionStatus = z.enum(["open", "owner_responded", "resolved"]);
export type BlockingObjectionStatus = z.infer<typeof BlockingObjectionStatus>;

export const BlockingObjection = z.object({
  id: NonEmptyId, projectId: NonEmptyId, boardId: NonEmptyId, targetKind: z.enum(["note", "brain_step"]), targetId: NonEmptyId,
  status: BlockingObjectionStatus, reason: z.string().min(1).max(4000), raisedByUserId: NonEmptyId,
  backupApproverUserId: NonEmptyId.nullable(), ownerUserId: NonEmptyId,
  ownerResponse: z.string().min(1).max(4000).nullable(), ownerRespondedAt: IsoDateTime.nullable(),
  resolvedByUserId: NonEmptyId.nullable(), resolutionSummary: z.string().min(1).max(4000).nullable(),
  createdAt: IsoDateTime, resolvedAt: IsoDateTime.nullable(),
}).strict();
export type BlockingObjection = z.infer<typeof BlockingObjection>;

export interface BlockingObjectionResolutionAttempt {
  readonly objection: Pick<BlockingObjection, "status" | "raisedByUserId" | "backupApproverUserId" | "ownerUserId" | "ownerResponse">;
  readonly actorUserId: string;
  readonly actorRole?: ProjectBrainRole;
  readonly unanimousVoteCount?: number;
}

export type BlockingObjectionResolutionDecision =
  | { readonly allowed: true }
  | {
      readonly allowed: false;
      readonly errorCode: "BLOCKING_OBJECTION_OPEN" | "HUMAN_ONLY_AI_FORBIDDEN";
      readonly reason:
        | "AI_CANNOT_RESOLVE"
        | "ALREADY_RESOLVED"
        | "MISSING_OWNER_RESPONSE"
        | "OWNER_SELF_DISMISS_FORBIDDEN"
        | "ACTOR_NOT_RAISER_OR_BACKUP";
    };

export function canResolveBlockingObjection(attempt: BlockingObjectionResolutionAttempt): BlockingObjectionResolutionDecision {
  if (attempt.actorRole === "ai_assistant") {
    return { allowed: false, errorCode: "HUMAN_ONLY_AI_FORBIDDEN", reason: "AI_CANNOT_RESOLVE" };
  }
  const { objection } = attempt;
  if (objection.status === "resolved") {
    return { allowed: false, errorCode: "BLOCKING_OBJECTION_OPEN", reason: "ALREADY_RESOLVED" };
  }
  if (objection.status !== "owner_responded" || !objection.ownerResponse || objection.ownerResponse.trim().length === 0) {
    return { allowed: false, errorCode: "BLOCKING_OBJECTION_OPEN", reason: "MISSING_OWNER_RESPONSE" };
  }
  const actor = attempt.actorUserId.trim();
  if (actor === objection.ownerUserId.trim()) {
    return { allowed: false, errorCode: "BLOCKING_OBJECTION_OPEN", reason: "OWNER_SELF_DISMISS_FORBIDDEN" };
  }
  const isRaiser = actor === objection.raisedByUserId.trim();
  const isBackup = objection.backupApproverUserId !== null && actor === objection.backupApproverUserId.trim();
  if (!isRaiser && !isBackup) {
    return { allowed: false, errorCode: "BLOCKING_OBJECTION_OPEN", reason: "ACTOR_NOT_RAISER_OR_BACKUP" };
  }
  return { allowed: true };
}

/* ── 8. Structured Error Catalog & Event Envelope (DATA-03, API-02) ───────── */

export const ProjectBrainErrorCode = z.enum([
  "SELF_REVIEW", "BLOCKING_OBJECTION_OPEN", "INVALID_DAG_DEPENDENCY", "HUMAN_ONLY_AI_FORBIDDEN",
  "SCOPE_WIDENING_FORBIDDEN", "DUAL_SIGNATURE_REQUIRED", "DIGEST_MISMATCH", "BLIND_DRILL_INCOMPLETE",
  "NOT_FOUND", "KEY_REUSED", "REV_CHANGED", "MISSING_EVIDENCE", "BUDGET_LIMIT", "TEMP_UNAVAILABLE",
]);
export type ProjectBrainErrorCode = z.infer<typeof ProjectBrainErrorCode>;

export const PROJECT_BRAIN_ERROR_MESSAGES: Readonly<Record<ProjectBrainErrorCode, BilingualText>> = {
  SELF_REVIEW: { zh: "提交人与复核人不得为同一自然人。", en: "Submitter and reviewer must be independent natural persons." },
  BLOCKING_OBJECTION_OPEN: { zh: "存在未解除的阻塞异议，须由负责人回应并由异议提出人或后备审批人确认解除。", en: "An open blocking objection prevents acceptance until owner response and raiser/backup resolution." },
  INVALID_DAG_DEPENDENCY: { zh: "方法计划违反前置依赖拓扑或角色指派约束。", en: "Method plan violates upstream DAG prerequisites or role assignment constraints." },
  HUMAN_ONLY_AI_FORBIDDEN: { zh: "该步骤或职责仅限自然人执行，严禁 AI 助手参与、负责或复核。", en: "This step or responsibility is strictly human-only; AI participation is forbidden." },
  SCOPE_WIDENING_FORBIDDEN: { zh: "严禁在未升级授权的情况下扩大数据访问或执行范围。", en: "Widening data or execution scope beyond the granted boundary is forbidden." },
  DUAL_SIGNATURE_REQUIRED: { zh: "生产放行或客户接管必须具备业务负责人与 IT 负责人的独立双签。", en: "Dual independent signatures from Business Lead and IT Owner are required." },
  DIGEST_MISMATCH: { zh: "证据或发布包校验摘要与当前快照不一致，请重新核对最新版本。", en: "Evidence or packet SHA-256 digest does not match the current snapshot." },
  BLIND_DRILL_INCOMPLETE: { zh: "客户团队尚未完成纯人工无辅助盲演与应急回滚演练（09.2），不可完成移交。", en: "Unassisted client blind drill and emergency rollback (09.2) must be accepted before handover." },
  NOT_FOUND: { zh: "目标项目大脑资源不存在或当前身份无权访问。", en: "Requested Project Brain resource was not found or is not accessible." },
  KEY_REUSED: { zh: "幂等键已被不同负载的请求占用。", en: "Idempotency key was already used with a different request payload." },
  REV_CHANGED: { zh: "目标实体版本已变更，请刷新最新修订后重试。", en: "Target entity revision has changed; refresh latest state and retry." },
  MISSING_EVIDENCE: { zh: "缺少必需的可溯源证据引用或被引用来源已撤回。", en: "Required traceable evidence references are missing or revoked." },
  BUDGET_LIMIT: { zh: "当前项目或组织的 AI 运行额度已达上限。", en: "AI execution budget limit has been reached for this project or organization." },
  TEMP_UNAVAILABLE: { zh: "依赖服务暂时不可用，系统未执行降级放行，请稍后重试。", en: "Downstream dependency is temporarily unavailable; fail-closed enforced." },
};

export const ProjectBrainErrorEnvelope = z.object({
  errorCode: ProjectBrainErrorCode, message: BilingualText, details: z.record(z.string(), z.unknown()).optional(),
}).strict();
export type ProjectBrainErrorEnvelope = z.infer<typeof ProjectBrainErrorEnvelope>;

export const EventVisibility = z.enum(["private_draft", "consulting_internal", "joint_project_room", "client_operations"]);
export type EventVisibility = z.infer<typeof EventVisibility>;

export const GrantPurpose = z.enum(["member_execution", "joint_delivery", "client_operation", "audit", "break_glass"]);
export type GrantPurpose = z.infer<typeof GrantPurpose>;

export const ProjectBrainEventKind = z.enum([
  "engagement.bootstrapped", "plan.published", "board.note_created", "board.note_updated",
  "board.note_moved", "board.note_archived", "board.edge_created", "board.edge_removed",
  "board.comment_added", "board.vote_recorded", "board.objection_raised", "board.objection_responded",
  "board.objection_resolved", "brain_step.state_changed", "brain_step.submitted", "brain_step.decided",
  "evidence.source_revoked", "ai_run.created", "artifact.created", "release.executed", "handover.completed",
]);
export type ProjectBrainEventKind = z.infer<typeof ProjectBrainEventKind>;

export const ProjectBrainEventEnvelope = z.object({
  id: NonEmptyId, projectId: NonEmptyId, boardId: NonEmptyId.nullable(), seq: z.number().int().positive(),
  kind: ProjectBrainEventKind, actorId: NonEmptyId, at: IsoDateTime, entityId: NonEmptyId,
  rev: z.number().int().positive(), payload: z.record(z.string(), z.unknown()),
  causationId: NonEmptyId.nullable(), visibility: EventVisibility, requiredGrantPurpose: GrantPurpose.nullable(),
}).strict();
export type ProjectBrainEventEnvelope = z.infer<typeof ProjectBrainEventEnvelope>;

/* ── 9. 10-Phase x 3-Step DAG Engine & Presets (FR-10..11, AT-11, AT-16) ──── */

export const BRAIN_PHASE_CODES = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10"] as const;
export const BrainPhaseCode = z.enum(BRAIN_PHASE_CODES);
export type BrainPhaseCode = z.infer<typeof BrainPhaseCode>;

export const BRAIN_STEP_CODES = [
  "01.1", "01.2", "01.3",
  "02.1", "02.2", "02.3",
  "03.1", "03.2", "03.3",
  "04.1", "04.2", "04.3",
  "05.1", "05.2", "05.3",
  "06.1", "06.2", "06.3",
  "07.1", "07.2", "07.3",
  "08.1", "08.2", "08.3",
  "09.1", "09.2", "09.3",
  "10.1", "10.2", "10.3",
] as const;
export const BrainStepCode = z.enum(BRAIN_STEP_CODES);
export type BrainStepCode = z.infer<typeof BrainStepCode>;

const STEP_INDEX_BY_CODE: Readonly<Record<BrainStepCode, number>> = Object.fromEntries(
  BRAIN_STEP_CODES.map((code, idx) => [code, idx]),
) as Record<BrainStepCode, number>;

export const PHASE_UPSTREAM_DAG: Readonly<Record<BrainPhaseCode, readonly BrainPhaseCode[]>> = {
  "01": [],
  "02": ["01"],
  "03": ["01"],
  "04": ["02"],
  "05": ["03", "04"],
  "06": ["05"],
  "07": ["02", "06"],
  "08": ["07"],
  "09": ["08"],
  "10": ["09"],
};

export const BRAIN_PHASE_SPECS: Readonly<
  Record<
    BrainPhaseCode,
    {
      readonly phaseCode: BrainPhaseCode;
      readonly title: BilingualText;
      readonly upstreamPhases: readonly BrainPhaseCode[];
      readonly brainStepCodes: readonly [BrainStepCode, BrainStepCode, BrainStepCode];
    }
  >
> = {
  "01": { phaseCode: "01", title: { zh: "明确委托", en: "Clarify Mandate & Scope" }, upstreamPhases: PHASE_UPSTREAM_DAG["01"], brainStepCodes: ["01.1", "01.2", "01.3"] },
  "02": { phaseCode: "02", title: { zh: "诊断现状与基线", en: "Diagnose Current State & Baseline" }, upstreamPhases: PHASE_UPSTREAM_DAG["02"], brainStepCodes: ["02.1", "02.2", "02.3"] },
  "03": { phaseCode: "03", title: { zh: "盘点数据与系统边界", en: "Inventory Data & System Boundaries" }, upstreamPhases: PHASE_UPSTREAM_DAG["03"], brainStepCodes: ["03.1", "03.2", "03.3"] },
  "04": { phaseCode: "04", title: { zh: "界定问题与价值假设", en: "Define Problem & Value Hypotheses" }, upstreamPhases: PHASE_UPSTREAM_DAG["04"], brainStepCodes: ["04.1", "04.2", "04.3"] },
  "05": { phaseCode: "05", title: { zh: "设计人机服务蓝图", en: "Design Human-AI Service Blueprint" }, upstreamPhases: PHASE_UPSTREAM_DAG["05"], brainStepCodes: ["05.1", "05.2", "05.3"] },
  "06": { phaseCode: "06", title: { zh: "验证原型与沙箱评测", en: "Validate Prototype & Sandbox Evaluation" }, upstreamPhases: PHASE_UPSTREAM_DAG["06"], brainStepCodes: ["06.1", "06.2", "06.3"] },
  "07": { phaseCode: "07", title: { zh: "运行受控试点", en: "Run Controlled Pilot" }, upstreamPhases: PHASE_UPSTREAM_DAG["07"], brainStepCodes: ["07.1", "07.2", "07.3"] },
  "08": { phaseCode: "08", title: { zh: "生产放行与灰度执行", en: "Authorize & Execute Production Release" }, upstreamPhases: PHASE_UPSTREAM_DAG["08"], brainStepCodes: ["08.1", "08.2", "08.3"] },
  "09": { phaseCode: "09", title: { zh: "客户移交与独立接管", en: "Client Handover & Operational Takeover" }, upstreamPhases: PHASE_UPSTREAM_DAG["09"], brainStepCodes: ["09.1", "09.2", "09.3"] },
  "10": { phaseCode: "10", title: { zh: "复盘价值", en: "Review Value & Expansion" }, upstreamPhases: PHASE_UPSTREAM_DAG["10"], brainStepCodes: ["10.1", "10.2", "10.3"] },
};

export function sortBrainStepCodesTopologically(codes: Iterable<BrainStepCode>): BrainStepCode[] {
  return [...new Set(codes)].sort((a, b) => STEP_INDEX_BY_CODE[a] - STEP_INDEX_BY_CODE[b]);
}

export function getDirectUpstreamStepCodes(brainStepCode: BrainStepCode): BrainStepCode[] {
  const [phaseRaw, subRaw] = brainStepCode.split(".") as [BrainPhaseCode, "1" | "2" | "3"];
  if (subRaw === "2") return [`${phaseRaw}.1` as BrainStepCode];
  if (subRaw === "3") return [`${phaseRaw}.2` as BrainStepCode];
  return PHASE_UPSTREAM_DAG[phaseRaw].map((up) => `${up}.3` as BrainStepCode);
}

export function getTransitiveUpstreamStepCodes(brainStepCode: BrainStepCode): BrainStepCode[] {
  const visited = new Set<BrainStepCode>();
  const stack = [...getDirectUpstreamStepCodes(brainStepCode)];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const parent of getDirectUpstreamStepCodes(current)) {
      if (!visited.has(parent)) stack.push(parent);
    }
  }
  return sortBrainStepCodesTopologically(visited);
}

export function getDirectDownstreamStepCodes(brainStepCode: BrainStepCode): BrainStepCode[] {
  return BRAIN_STEP_CODES.filter((candidate) => getDirectUpstreamStepCodes(candidate).includes(brainStepCode));
}

export function getTransitiveDownstreamStepCodes(brainStepCode: BrainStepCode): BrainStepCode[] {
  const visited = new Set<BrainStepCode>();
  const stack = [...getDirectDownstreamStepCodes(brainStepCode)];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const child of getDirectDownstreamStepCodes(current)) {
      if (!visited.has(child)) stack.push(child);
    }
  }
  return sortBrainStepCodesTopologically(visited);
}

export function expandPhasesToBrainStepCodes(phases: readonly BrainPhaseCode[]): BrainStepCode[] {
  return sortBrainStepCodesTopologically(phases.flatMap((phase) => BRAIN_PHASE_SPECS[phase].brainStepCodes));
}

export const HUMAN_ONLY_BRAIN_STEP_CODES = ["09.2", "09.3"] as const satisfies readonly BrainStepCode[];
export type HumanOnlyBrainStepCode = (typeof HUMAN_ONLY_BRAIN_STEP_CODES)[number];

export function isAiAllowedForBrainStep(brainStepCode: BrainStepCode): boolean {
  return !(HUMAN_ONLY_BRAIN_STEP_CODES as readonly string[]).includes(brainStepCode);
}

export function assertAiPermittedForBrainStep(brainStepCode: BrainStepCode):
  | { readonly ok: true }
  | { readonly ok: false; readonly errorCode: "HUMAN_ONLY_AI_FORBIDDEN"; readonly brainStepCode: BrainStepCode; readonly message: BilingualText } {
  if (isAiAllowedForBrainStep(brainStepCode)) return { ok: true };
  return {
    ok: false,
    errorCode: "HUMAN_ONLY_AI_FORBIDDEN",
    brainStepCode,
    message: PROJECT_BRAIN_ERROR_MESSAGES.HUMAN_ONLY_AI_FORBIDDEN,
  };
}

export const MethodPlanPresetKey = z.enum([
  "diagnostic_selection",
  "controlled_pilot",
  "client_handover",
  "full_transformation",
]);
export type MethodPlanPresetKey = z.infer<typeof MethodPlanPresetKey>;

export interface MethodPlanPresetSpec {
  readonly presetKey: MethodPlanPresetKey;
  readonly title: BilingualText;
  readonly summary: BilingualText;
  readonly phases: readonly BrainPhaseCode[];
  readonly brainStepCodes: readonly BrainStepCode[];
}

export const METHOD_PLAN_PRESETS: Readonly<Record<MethodPlanPresetKey, MethodPlanPresetSpec>> = {
  diagnostic_selection: {
    presetKey: "diagnostic_selection",
    title: { zh: "诊断与方案选型 (9 步)", en: "Diagnostic & Option Selection (9 Steps)" },
    summary: { zh: "覆盖明确委托、现状基线诊断与核心问题界定（01, 02, 04 共 9 步）。", en: "Covers mandate framing, baseline diagnosis, and problem definition (Phases 01, 02, 04 = 9 steps)." },
    phases: ["01", "02", "04"],
    brainStepCodes: expandPhasesToBrainStepCodes(["01", "02", "04"]),
  },
  controlled_pilot: {
    presetKey: "controlled_pilot",
    title: { zh: "受控试点验证 (21 步)", en: "Controlled Pilot Validation (21 Steps)" },
    summary: { zh: "从委托诊断、数据盘点、人机蓝图到沙箱评测与小批量受控试点（01..07 共 21 步）。", en: "End-to-end from mandate and data audit through service blueprint and live pilot (Phases 01..07 = 21 steps)." },
    phases: ["01", "02", "03", "04", "05", "06", "07"],
    brainStepCodes: expandPhasesToBrainStepCodes(["01", "02", "03", "04", "05", "06", "07"]),
  },
  client_handover: {
    presetKey: "client_handover",
    title: { zh: "生产放行与客户移交 (27 步)", en: "Production Release & Client Handover (27 Steps)" },
    summary: { zh: "在受控试点基础上完成双签灰度上线、纯人工盲演与客户独立接管（01..09 共 27 步）。", en: "Extends pilot through dual-signed release, unassisted blind drill, and client takeover (Phases 01..09 = 27 steps)." },
    phases: ["01", "02", "03", "04", "05", "06", "07", "08", "09"],
    brainStepCodes: expandPhasesToBrainStepCodes(["01", "02", "03", "04", "05", "06", "07", "08", "09"]),
  },
  full_transformation: {
    presetKey: "full_transformation",
    title: { zh: "全周期转型与价值复盘 (30 步)", en: "Full Transformation & Value Review (30 Steps)" },
    summary: { zh: "完整覆盖委托、诊断、蓝图、试点、上线、移交与接管后价值复盘（01..10 共 30 步）。", en: "Complete 10-phase engagement lifecycle including post-handover observation and value review (30 steps)." },
    phases: ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10"],
    brainStepCodes: expandPhasesToBrainStepCodes(["01", "02", "03", "04", "05", "06", "07", "08", "09", "10"]),
  },
};

export const StepRoleAssignment = z
  .object({
    brainStepCode: BrainStepCode,
    ownerUserId: NonEmptyId,
    ownerNaturalPersonId: NonEmptyId,
    ownerRole: ProjectBrainRole,
    reviewerUserId: NonEmptyId,
    reviewerNaturalPersonId: NonEmptyId,
    reviewerRole: ProjectBrainRole,
    backupOwnerUserId: NonEmptyId.nullable(),
    backupRole: ProjectBrainRole.nullable(),
  })
  .strict();
export type StepRoleAssignment = z.infer<typeof StepRoleAssignment>;

export interface MethodPlanAssignmentInput {
  readonly brainStepCode: BrainStepCode;
  readonly ownerUserId: string;
  readonly ownerNaturalPersonId?: string;
  readonly ownerRole: ProjectBrainRole;
  readonly reviewerUserId: string;
  readonly reviewerNaturalPersonId?: string;
  readonly reviewerRole: ProjectBrainRole;
  readonly backupOwnerUserId?: string | null;
  readonly backupRole?: ProjectBrainRole | null;
}

export type MethodPlanDagIssueKind =
  | "EMPTY_PLAN"
  | "DUPLICATE_STEP_CODE"
  | "TOPOLOGICAL_ORDER_VIOLATION"
  | "MISSING_UPSTREAM_PREREQUISITE"
  | "MISSING_STEP_ASSIGNMENT"
  | "SELF_REVIEW_ASSIGNMENT"
  | "MISSING_BACKUP"
  | "BACKUP_EQUALS_OWNER"
  | "AI_ROLE_FORBIDDEN";

export interface MethodPlanDagIssue {
  readonly kind: MethodPlanDagIssueKind;
  readonly errorCode: "INVALID_DAG_DEPENDENCY" | "SELF_REVIEW" | "HUMAN_ONLY_AI_FORBIDDEN";
  readonly brainStepCode?: BrainStepCode;
  readonly missingDirectStepCodes?: BrainStepCode[];
  readonly missingClosureStepCodes?: BrainStepCode[];
  readonly message: string;
}

export interface MethodPlanDagValidationResult {
  readonly valid: boolean;
  readonly primaryErrorCode: "INVALID_DAG_DEPENDENCY" | "SELF_REVIEW" | "HUMAN_ONLY_AI_FORBIDDEN" | null;
  readonly errorCodes: ("INVALID_DAG_DEPENDENCY" | "SELF_REVIEW" | "HUMAN_ONLY_AI_FORBIDDEN")[];
  readonly topologicalOrder: BrainStepCode[];
  readonly missingUpstreamStepCodes: BrainStepCode[];
  readonly missingPrerequisitesByStep: Readonly<Record<string, BrainStepCode[]>>;
  readonly issues: MethodPlanDagIssue[];
}

export function validateMethodPlanDag(
  selectedStepCodes: readonly BrainStepCode[],
  assignments?: readonly MethodPlanAssignmentInput[],
): MethodPlanDagValidationResult {
  const issues: MethodPlanDagIssue[] = [];
  if (selectedStepCodes.length === 0) {
    issues.push({ kind: "EMPTY_PLAN", errorCode: "INVALID_DAG_DEPENDENCY", message: "Method plan must select at least one brainStepCode." });
  }

  const selectedSet = new Set<BrainStepCode>();
  const indexInInput = new Map<BrainStepCode, number>();
  selectedStepCodes.forEach((code, idx) => {
    if (selectedSet.has(code)) {
      issues.push({ kind: "DUPLICATE_STEP_CODE", errorCode: "INVALID_DAG_DEPENDENCY", brainStepCode: code, message: `Duplicate brainStepCode ${code} in selected plan.` });
    } else {
      selectedSet.add(code);
      indexInInput.set(code, idx);
    }
  });

  const missingSet = new Set<BrainStepCode>();
  const missingPrerequisitesByStep: Record<string, BrainStepCode[]> = {};

  for (const code of selectedStepCodes) {
    const directMissing = getDirectUpstreamStepCodes(code).filter((up) => !selectedSet.has(up));
    const closureUpstream = getTransitiveUpstreamStepCodes(code);
    const closureMissing = closureUpstream.filter((up) => !selectedSet.has(up));

    if (closureMissing.length > 0) {
      for (const m of closureMissing) missingSet.add(m);
      missingPrerequisitesByStep[code] = closureMissing;
      issues.push({
        kind: "MISSING_UPSTREAM_PREREQUISITE",
        errorCode: "INVALID_DAG_DEPENDENCY",
        brainStepCode: code,
        missingDirectStepCodes: directMissing,
        missingClosureStepCodes: closureMissing,
        message: `Step ${code} is missing required upstream prerequisites: ${closureMissing.join(", ")}.`,
      });
    }

    const currentIdx = indexInInput.get(code)!;
    for (const ancestor of closureUpstream) {
      const ancestorIdx = indexInInput.get(ancestor);
      if (ancestorIdx !== undefined && ancestorIdx > currentIdx) {
        issues.push({
          kind: "TOPOLOGICAL_ORDER_VIOLATION",
          errorCode: "INVALID_DAG_DEPENDENCY",
          brainStepCode: code,
          message: `Step ${code} appears before its upstream prerequisite ${ancestor}.`,
        });
        break;
      }
    }
  }

  if (assignments !== undefined) {
    const assignedByCode = new Map<BrainStepCode, MethodPlanAssignmentInput>();
    for (const assignment of assignments) {
      assignedByCode.set(assignment.brainStepCode, assignment);

      if (
        !canRoleOwnOrReview(assignment.ownerRole) ||
        !canRoleOwnOrReview(assignment.reviewerRole) ||
        (assignment.backupRole != null && !canRoleOwnOrReview(assignment.backupRole))
      ) {
        issues.push({
          kind: "AI_ROLE_FORBIDDEN",
          errorCode: "HUMAN_ONLY_AI_FORBIDDEN",
          brainStepCode: assignment.brainStepCode,
          message: `Step ${assignment.brainStepCode} cannot assign ai_assistant as owner, reviewer, or backup.`,
        });
      }

      const ownerPerson = (assignment.ownerNaturalPersonId ?? assignment.ownerUserId).trim();
      const reviewerPerson = (assignment.reviewerNaturalPersonId ?? assignment.reviewerUserId).trim();
      if (!assertNaturalPersonIndependentReview(ownerPerson, reviewerPerson).ok) {
        issues.push({
          kind: "SELF_REVIEW_ASSIGNMENT",
          errorCode: "SELF_REVIEW",
          brainStepCode: assignment.brainStepCode,
          message: `Step ${assignment.brainStepCode} assigns the same natural person (${ownerPerson}) as both owner and reviewer.`,
        });
      }

      const backupId = assignment.backupOwnerUserId?.trim() ?? "";
      if (backupId.length === 0) {
        issues.push({
          kind: "MISSING_BACKUP",
          errorCode: "INVALID_DAG_DEPENDENCY",
          brainStepCode: assignment.brainStepCode,
          message: `Step ${assignment.brainStepCode} must designate a backup owner.`,
        });
      } else if (backupId === assignment.ownerUserId.trim()) {
        issues.push({
          kind: "BACKUP_EQUALS_OWNER",
          errorCode: "INVALID_DAG_DEPENDENCY",
          brainStepCode: assignment.brainStepCode,
          message: `Step ${assignment.brainStepCode} backup owner must be distinct from primary owner.`,
        });
      }
    }

    for (const code of selectedSet) {
      if (!assignedByCode.has(code)) {
        issues.push({
          kind: "MISSING_STEP_ASSIGNMENT",
          errorCode: "INVALID_DAG_DEPENDENCY",
          brainStepCode: code,
          message: `Selected step ${code} is missing an owner/reviewer role assignment.`,
        });
      }
    }
  }

  const errorCodes = [...new Set(issues.map((i) => i.errorCode))];
  const primaryErrorCode =
    errorCodes.find((c) => c === "HUMAN_ONLY_AI_FORBIDDEN") ??
    errorCodes.find((c) => c === "SELF_REVIEW") ??
    errorCodes[0] ??
    null;

  return {
    valid: issues.length === 0,
    primaryErrorCode,
    errorCodes,
    topologicalOrder: sortBrainStepCodesTopologically(selectedSet),
    missingUpstreamStepCodes: sortBrainStepCodesTopologically(missingSet),
    missingPrerequisitesByStep,
    issues,
  };
}

/* ── 10. Step State Machine & Revocation Cascade (DATA-02, AT-13, AT-15) ──── */

export const BrainStepState = z.enum([
  "blocked", "ready", "drafting", "submitted", "accepted", "returned", "needs_review", "active", "stopped",
]);
export type BrainStepState = z.infer<typeof BrainStepState>;

export const VALID_BRAIN_STEP_TRANSITIONS: Readonly<Record<BrainStepState, readonly BrainStepState[]>> = {
  blocked: ["ready", "stopped"],
  ready: ["drafting", "blocked", "stopped"],
  drafting: ["submitted", "blocked", "stopped"],
  submitted: ["accepted", "returned", "stopped"],
  returned: ["drafting", "stopped"],
  accepted: ["needs_review", "active", "stopped"],
  needs_review: ["drafting", "stopped"],
  active: ["accepted", "needs_review", "stopped"],
  stopped: [],
};

export const BrainStepRun = z.object({
  brainStepCode: BrainStepCode, state: BrainStepState, attempt: z.number().int().nonnegative(),
  ownerUserId: NonEmptyId, ownerNaturalPersonId: NonEmptyId, ownerRole: ProjectBrainRole,
  reviewerUserId: NonEmptyId, reviewerNaturalPersonId: NonEmptyId, reviewerRole: ProjectBrainRole,
  backupOwnerUserId: NonEmptyId.nullable(), submitterNaturalPersonId: NonEmptyId.nullable(),
  acceptedByNaturalPersonId: NonEmptyId.nullable(), latestSubmissionId: NonEmptyId.nullable(),
  deliverableArtifactId: NonEmptyId.nullable(), deliverableArtifactRev: z.number().int().positive().nullable(),
  openBlockingObjectionCount: z.number().int().nonnegative(), evidenceRefs: z.array(EvidenceRef), updatedAt: IsoDateTime,
}).strict();
export type BrainStepRun = z.infer<typeof BrainStepRun>;

export type IndependentReviewCheckResult =
  | { readonly ok: true; readonly submitterNaturalPersonId: string; readonly reviewerNaturalPersonId: string }
  | { readonly ok: false; readonly errorCode: "SELF_REVIEW"; readonly message: BilingualText; readonly submitterNaturalPersonId: string; readonly reviewerNaturalPersonId: string };

export function assertNaturalPersonIndependentReview(
  submitterNaturalPersonId: string,
  reviewerNaturalPersonId: string,
): IndependentReviewCheckResult {
  const submitter = submitterNaturalPersonId.trim();
  const reviewer = reviewerNaturalPersonId.trim();
  if (!submitter || !reviewer || submitter === reviewer) {
    return {
      ok: false,
      errorCode: "SELF_REVIEW",
      message: PROJECT_BRAIN_ERROR_MESSAGES.SELF_REVIEW,
      submitterNaturalPersonId: submitter,
      reviewerNaturalPersonId: reviewer,
    };
  }
  return { ok: true, submitterNaturalPersonId: submitter, reviewerNaturalPersonId: reviewer };
}

export interface BrainStepTransitionSnapshot {
  readonly brainStepCode: BrainStepCode;
  readonly state: BrainStepState;
  readonly attempt: number;
  readonly openBlockingObjectionCount?: number;
  readonly submitterNaturalPersonId?: string | null;
  readonly evidenceCount?: number;
}

export interface BrainStepTransitionRequest {
  readonly current: BrainStepTransitionSnapshot;
  readonly to: BrainStepState;
  readonly actorNaturalPersonId?: string | null;
  readonly actorRole?: ProjectBrainRole;
  readonly upstreamAccepted?: boolean;
  readonly requireEvidenceOnSubmit?: boolean;
}

export type BrainStepTransitionResult =
  | {
      readonly ok: true;
      readonly brainStepCode: BrainStepCode;
      readonly from: BrainStepState;
      readonly state: BrainStepState;
      readonly attempt: number;
      readonly submitterNaturalPersonId: string | null;
      readonly acceptedByNaturalPersonId: string | null;
    }
  | {
      readonly ok: false;
      readonly errorCode: "INVALID_DAG_DEPENDENCY" | "SELF_REVIEW" | "BLOCKING_OBJECTION_OPEN" | "HUMAN_ONLY_AI_FORBIDDEN" | "MISSING_EVIDENCE";
      readonly message: BilingualText;
    };

export function transitionBrainStepState(request: BrainStepTransitionRequest): BrainStepTransitionResult {
  const { current, to } = request;
  if (
    request.actorRole === "ai_assistant" &&
    (to === "submitted" || to === "accepted" || to === "returned" || to === "active" || to === "stopped" || !isAiAllowedForBrainStep(current.brainStepCode))
  ) {
    return { ok: false, errorCode: "HUMAN_ONLY_AI_FORBIDDEN", message: PROJECT_BRAIN_ERROR_MESSAGES.HUMAN_ONLY_AI_FORBIDDEN };
  }
  if (!VALID_BRAIN_STEP_TRANSITIONS[current.state].includes(to)) {
    return { ok: false, errorCode: "INVALID_DAG_DEPENDENCY", message: PROJECT_BRAIN_ERROR_MESSAGES.INVALID_DAG_DEPENDENCY };
  }
  if (current.state === "blocked" && to === "ready" && request.upstreamAccepted === false) {
    return { ok: false, errorCode: "INVALID_DAG_DEPENDENCY", message: PROJECT_BRAIN_ERROR_MESSAGES.INVALID_DAG_DEPENDENCY };
  }
  if (to === "submitted" && request.requireEvidenceOnSubmit && (current.evidenceCount ?? 0) <= 0) {
    return { ok: false, errorCode: "MISSING_EVIDENCE", message: PROJECT_BRAIN_ERROR_MESSAGES.MISSING_EVIDENCE };
  }
  if (to === "accepted") {
    if ((current.openBlockingObjectionCount ?? 0) > 0) {
      return { ok: false, errorCode: "BLOCKING_OBJECTION_OPEN", message: PROJECT_BRAIN_ERROR_MESSAGES.BLOCKING_OBJECTION_OPEN };
    }
    if (current.submitterNaturalPersonId || request.actorNaturalPersonId) {
      const reviewCheck = assertNaturalPersonIndependentReview(current.submitterNaturalPersonId ?? "", request.actorNaturalPersonId ?? "");
      if (!reviewCheck.ok) return { ok: false, errorCode: "SELF_REVIEW", message: reviewCheck.message };
    }
  }

  let nextAttempt = current.attempt;
  if (to === "drafting") {
    if (current.state === "returned" || current.state === "needs_review") nextAttempt = Math.max(1, current.attempt) + 1;
    else if (current.attempt === 0) nextAttempt = 1;
  } else if (to === "submitted" && nextAttempt === 0) {
    nextAttempt = 1;
  }

  return {
    ok: true,
    brainStepCode: current.brainStepCode,
    from: current.state,
    state: to,
    attempt: nextAttempt,
    submitterNaturalPersonId: to === "submitted" ? (request.actorNaturalPersonId ?? current.submitterNaturalPersonId ?? null) : (current.submitterNaturalPersonId ?? null),
    acceptedByNaturalPersonId: to === "accepted" ? (request.actorNaturalPersonId ?? null) : null,
  };
}

export interface StepCitationRecord {
  readonly brainStepCode: BrainStepCode;
  readonly assetId: string;
}

export interface RevocableStepRecord {
  readonly brainStepCode: BrainStepCode;
  readonly state: BrainStepState;
  readonly evidenceRefs?: readonly Pick<EvidenceRef, "assetId">[];
}

export interface SourceRevocationCascadeResult<TStep extends RevocableStepRecord> {
  readonly revokedAssetId: string;
  readonly directlyCitedStepCodes: BrainStepCode[];
  readonly transitionedStepCodes: BrainStepCode[];
  readonly steps: TStep[];
}

/** Cascades source revocation (AT-15) across citing steps and downstream accepted dependents. */
export function propagateSourceRevocation<TStep extends RevocableStepRecord>(
  steps: readonly TStep[],
  citations: readonly StepCitationRecord[],
  revokedAssetId: string,
): SourceRevocationCascadeResult<TStep> {
  const targetAsset = revokedAssetId.trim();
  const directSet = new Set<BrainStepCode>();
  for (const citation of citations) {
    if (citation.assetId.trim() === targetAsset) directSet.add(citation.brainStepCode);
  }
  for (const step of steps) {
    if (step.evidenceRefs?.some((ref) => ref.assetId.trim() === targetAsset)) directSet.add(step.brainStepCode);
  }

  const affectedClosure = new Set<BrainStepCode>(directSet);
  for (const directCode of directSet) {
    for (const downstream of getTransitiveDownstreamStepCodes(directCode)) affectedClosure.add(downstream);
  }

  const transitioned: BrainStepCode[] = [];
  const nextSteps = steps.map((step) => {
    if (affectedClosure.has(step.brainStepCode) && step.state === "accepted") {
      transitioned.push(step.brainStepCode);
      return { ...step, state: "needs_review" as BrainStepState };
    }
    return { ...step };
  });

  return {
    revokedAssetId: targetAsset,
    directlyCitedStepCodes: sortBrainStepCodesTopologically(directSet),
    transitionedStepCodes: sortBrainStepCodesTopologically(transitioned),
    steps: nextSteps,
  };
}

/* ── 11. 8 Working Actions & 6 Client Summary Records (FR-10..11) ─────────── */

export const WorkingActionKey = z.enum([
  "clarify_mandate",
  "collect_baseline_evidence",
  "frame_problem_and_options",
  "co_design_human_ai_blueprint",
  "verify_sandbox_and_guardrails",
  "run_controlled_pilot",
  "authorize_and_execute_release",
  "handover_and_review_value",
]);
export type WorkingActionKey = z.infer<typeof WorkingActionKey>;

export interface WorkingActionSpec {
  readonly actionKey: WorkingActionKey;
  readonly title: BilingualText;
  readonly summary: BilingualText;
  readonly sourceStepCodes: readonly BrainStepCode[];
}

export const EIGHT_WORKING_ACTION_SPECS: readonly WorkingActionSpec[] = [
  { actionKey: "clarify_mandate", title: { zh: "明确委托与授权边界", en: "Clarify Mandate & Governance Boundaries" }, summary: { zh: "对齐发起人目标、数据分级授权与联合推进节奏。", en: "Align sponsor mandate, tiered data authorization, and joint cadence." }, sourceStepCodes: ["01.1", "01.2", "01.3"] },
  { actionKey: "collect_baseline_evidence", title: { zh: "采集现状基线与数据盘点", en: "Collect Baseline Evidence & Data Inventory" }, summary: { zh: "还原端到端现状、锁定经营基线并核验数据与系统边界。", en: "Capture frontline evidence, lock metric baselines, and audit system/data boundaries." }, sourceStepCodes: ["02.1", "02.2", "02.3", "03.1", "03.2", "03.3"] },
  { actionKey: "frame_problem_and_options", title: { zh: "界定核心问题与方案取舍", en: "Frame Core Problem & Option Trade-Offs" }, summary: { zh: "交叉核验根因反证，对比候选方案并拍板可证伪假设。", en: "Triangulate root causes, compare candidate options, and sign off falsifiable hypotheses." }, sourceStepCodes: ["04.1", "04.2", "04.3"] },
  { actionKey: "co_design_human_ai_blueprint", title: { zh: "共创人机分工与服务蓝图", en: "Co-Design Human-AI Service Blueprint" }, summary: { zh: "明确未来态流程、异常升级阈值、人工接管契约与操作手册。", en: "Design target workflow, exception escalation thresholds, and human takeover protocols." }, sourceStepCodes: ["05.1", "05.2", "05.3"] },
  { actionKey: "verify_sandbox_and_guardrails", title: { zh: "沙箱验证与试点准入核验", en: "Verify Sandbox Benchmarks & Pilot Guardrails" }, summary: { zh: "签署试点准入、完成离线评测与一线影子回放对账。", en: "Authorize bounded sandbox, run offline failure benchmarks, and reconcile shadow replay." }, sourceStepCodes: ["06.1", "06.2", "06.3"] },
  { actionKey: "run_controlled_pilot", title: { zh: "运行受控试点与成效核算", en: "Run Controlled Pilot & Outcome Assessment" }, summary: { zh: "小批量真实样本试运行、异常复核兜底并对账基线给出建议。", en: "Execute small-batch live trial, audit manual fallbacks, and reconcile outcomes vs. baseline." }, sourceStepCodes: ["07.1", "07.2", "07.3"] },
  { actionKey: "authorize_and_execute_release", title: { zh: "双签放行与生产灰度上线", en: "Dual-Sign & Execute Staged Production Release" }, summary: { zh: "锁定回滚预案、业务与 IT 双重签署并验证首波灰度稳态。", en: "Lock rollback window, obtain dual business/IT signoff, and verify staged rollout stability." }, sourceStepCodes: ["08.1", "08.2", "08.3"] },
  { actionKey: "handover_and_review_value", title: { zh: "客户独立接管与价值复盘", en: "Complete Client Handover & Value Review" }, summary: { zh: "完成值班移交、纯人工无辅助盲演、双签接管与接管后价值复盘。", en: "Deliver runbooks, pass unassisted blind drill, dual-sign takeover, and review realized value." }, sourceStepCodes: ["09.1", "09.2", "09.3", "10.1", "10.2", "10.3"] },
];

export const DerivedWorkingActionStatus = z.enum(["not_in_plan", "blocked", "ready", "in_progress", "needs_review", "complete"]);
export type DerivedWorkingActionStatus = z.infer<typeof DerivedWorkingActionStatus>;

export const DerivedWorkingAction = z
  .object({
    actionKey: WorkingActionKey,
    title: BilingualText,
    summary: BilingualText,
    sourceStepCodes: z.array(BrainStepCode),
    receivedStepCodes: z.array(BrainStepCode),
    activeStepCodes: z.array(BrainStepCode),
    missingStepCodes: z.array(BrainStepCode),
    status: DerivedWorkingActionStatus,
  })
  .strict();
export type DerivedWorkingAction = z.infer<typeof DerivedWorkingAction>;

export interface StepRunStateProjectionInput {
  readonly brainStepCode: BrainStepCode;
  readonly state: BrainStepState;
}

export function deriveEightWorkingActions(
  stepRuns: readonly StepRunStateProjectionInput[],
  options?: { readonly selectedStepCodes?: readonly BrainStepCode[] },
): DerivedWorkingAction[] {
  const byCode = new Map<BrainStepCode, BrainStepState>();
  for (const run of stepRuns) byCode.set(run.brainStepCode, run.state);
  const selectedFilter = options?.selectedStepCodes ? new Set(options.selectedStepCodes) : null;

  return EIGHT_WORKING_ACTION_SPECS.map((spec) => {
    const scopedCodes = selectedFilter ? spec.sourceStepCodes.filter((c) => selectedFilter.has(c)) : [...spec.sourceStepCodes];
    if (scopedCodes.length === 0) {
      return { actionKey: spec.actionKey, title: spec.title, summary: spec.summary, sourceStepCodes: [], receivedStepCodes: [], activeStepCodes: [], missingStepCodes: [], status: "not_in_plan" };
    }

    const receivedStepCodes: BrainStepCode[] = [];
    const activeStepCodes: BrainStepCode[] = [];
    const missingStepCodes: BrainStepCode[] = [];
    let hasNeedsReview = false;
    let hasReady = false;
    let hasInProgress = false;

    for (const code of scopedCodes) {
      const state = byCode.get(code);
      if (state === "accepted") {
        receivedStepCodes.push(code);
      } else {
        missingStepCodes.push(code);
        if (state === "needs_review") {
          hasNeedsReview = true;
          activeStepCodes.push(code);
        } else if (state === "drafting" || state === "submitted" || state === "returned" || state === "active") {
          hasInProgress = true;
          activeStepCodes.push(code);
        } else if (state === "ready") {
          hasReady = true;
          activeStepCodes.push(code);
        }
      }
    }

    let status: DerivedWorkingActionStatus = "blocked";
    if (missingStepCodes.length === 0) status = "complete";
    else if (hasNeedsReview) status = "needs_review";
    else if (hasInProgress || receivedStepCodes.length > 0) status = "in_progress";
    else if (hasReady) status = "ready";

    return { actionKey: spec.actionKey, title: spec.title, summary: spec.summary, sourceStepCodes: scopedCodes, receivedStepCodes, activeStepCodes, missingStepCodes, status };
  });
}

export const ClientSummaryRecordKey = z.enum([
  "problem_statement",
  "human_ai_service_blueprint",
  "authorization_record",
  "controlled_trial_record",
  "pilot_conclusion",
  "client_handover_sheet",
]);
export type ClientSummaryRecordKey = z.infer<typeof ClientSummaryRecordKey>;

export interface ClientSummaryRecordSpec {
  readonly recordKey: ClientSummaryRecordKey;
  readonly title: BilingualText;
  readonly summary: BilingualText;
  readonly sourceStepCodes: readonly BrainStepCode[];
  readonly postHandoverObservationStepCodes: readonly BrainStepCode[];
}

export const SIX_CLIENT_SUMMARY_RECORD_SPECS: readonly ClientSummaryRecordSpec[] = [
  { recordKey: "problem_statement", title: { zh: "问题陈述与诊断摘要", en: "Problem Statement" }, summary: { zh: "汇总委托边界、现状基线诊断、数据系统盘点与核心问题界定（阶段 01-04）。", en: "Synthesizes mandate scope, baseline diagnosis, system boundaries, and problem framing (01-04)." }, sourceStepCodes: ["01.1", "01.2", "01.3", "02.1", "02.2", "02.3", "03.1", "03.2", "03.3", "04.1", "04.2", "04.3"], postHandoverObservationStepCodes: [] },
  { recordKey: "human_ai_service_blueprint", title: { zh: "人机协作服务蓝图", en: "Human-AI Service Blueprint" }, summary: { zh: "记录未来态流程、异常分级升级与人工接管操作契约（阶段 05）。", en: "Documents target human-AI workflow, exception guardrails, and human takeover contract (05)." }, sourceStepCodes: ["05.1", "05.2", "05.3"], postHandoverObservationStepCodes: [] },
  { recordKey: "authorization_record", title: { zh: "分级授权与放行记录", en: "Authorization Record" }, summary: { zh: "汇总数据访问授权、限定沙箱准入授权与生产放行双签记录（01.2, 06.1, 08.1-08.2）。", en: "Tracks data access charter, pilot entry authorization, and dual release signoffs (01.2, 06.1, 08.1-08.2)." }, sourceStepCodes: ["01.2", "06.1", "08.1", "08.2"], postHandoverObservationStepCodes: [] },
  { recordKey: "controlled_trial_record", title: { zh: "受控试运行与评测记录", en: "Controlled Trial Record" }, summary: { zh: "汇总离线基准评测、影子回放对账、真实样本试运行与异常闭环处置（06.2-06.3, 07.1-07.2）。", en: "Captures offline benchmarks, shadow replay reconciliation, live trial receipts, and fallback audits (06.2-06.3, 07.1-07.2)." }, sourceStepCodes: ["06.2", "06.3", "07.1", "07.2"], postHandoverObservationStepCodes: [] },
  { recordKey: "pilot_conclusion", title: { zh: "试点结论与生产稳态裁定", en: "Pilot Conclusion" }, summary: { zh: "对照基线核算试点成效、去留建议与首波灰度稳态运行结论（07.3, 08.3）。", en: "Records baseline-reconciled pilot outcome ruling and first-wave rollout stability verdict (07.3, 08.3)." }, sourceStepCodes: ["07.3", "08.3"], postHandoverObservationStepCodes: [] },
  { recordKey: "client_handover_sheet", title: { zh: "客户移交单与接管后观察", en: "Client Handover Sheet" }, summary: { zh: "记录值班手册移交、纯人工盲演、独立接管双签及接管后价值复盘观察（阶段 09 + 10）。", en: "Records runbook transfer, unassisted blind drill, dual takeover signoff, and post-handover observation (09 + 10)." }, sourceStepCodes: ["09.1", "09.2", "09.3", "10.1", "10.2", "10.3"], postHandoverObservationStepCodes: ["10.1", "10.2", "10.3"] },
];

export const DerivedSummaryRecordStatus = z.enum(["not_in_plan", "not_started", "partial", "needs_review", "complete"]);
export type DerivedSummaryRecordStatus = z.infer<typeof DerivedSummaryRecordStatus>;

/** Factual summary record projection: exact received/missing step codes, ZERO fake readiness percentages. */
export const DerivedClientSummaryRecord = z
  .object({
    recordKey: ClientSummaryRecordKey,
    title: BilingualText,
    summary: BilingualText,
    sourceStepCodes: z.array(BrainStepCode),
    receivedStepCodes: z.array(BrainStepCode),
    missingStepCodes: z.array(BrainStepCode),
    needsReviewStepCodes: z.array(BrainStepCode),
    postHandoverObservationReceivedStepCodes: z.array(BrainStepCode),
    postHandoverObservationMissingStepCodes: z.array(BrainStepCode),
    status: DerivedSummaryRecordStatus,
  })
  .strict();
export type DerivedClientSummaryRecord = z.infer<typeof DerivedClientSummaryRecord>;

export function deriveSixClientSummaryRecords(
  stepRuns: readonly StepRunStateProjectionInput[],
  options?: { readonly selectedStepCodes?: readonly BrainStepCode[] },
): DerivedClientSummaryRecord[] {
  const byCode = new Map<BrainStepCode, BrainStepState>();
  for (const run of stepRuns) byCode.set(run.brainStepCode, run.state);
  const selectedFilter = options?.selectedStepCodes ? new Set(options.selectedStepCodes) : null;

  return SIX_CLIENT_SUMMARY_RECORD_SPECS.map((spec) => {
    const scopedCodes = selectedFilter ? spec.sourceStepCodes.filter((c) => selectedFilter.has(c)) : [...spec.sourceStepCodes];
    const scopedObservationCodes = selectedFilter
      ? spec.postHandoverObservationStepCodes.filter((c) => selectedFilter.has(c))
      : [...spec.postHandoverObservationStepCodes];

    if (scopedCodes.length === 0) {
      return {
        recordKey: spec.recordKey,
        title: spec.title,
        summary: spec.summary,
        sourceStepCodes: [],
        receivedStepCodes: [],
        missingStepCodes: [],
        needsReviewStepCodes: [],
        postHandoverObservationReceivedStepCodes: [],
        postHandoverObservationMissingStepCodes: [],
        status: "not_in_plan",
      };
    }

    const receivedStepCodes: BrainStepCode[] = [];
    const missingStepCodes: BrainStepCode[] = [];
    const needsReviewStepCodes: BrainStepCode[] = [];

    for (const code of scopedCodes) {
      const state = byCode.get(code);
      if (state === "accepted") receivedStepCodes.push(code);
      else {
        missingStepCodes.push(code);
        if (state === "needs_review") needsReviewStepCodes.push(code);
      }
    }

    const postHandoverObservationReceivedStepCodes = scopedObservationCodes.filter((code) => byCode.get(code) === "accepted");
    const postHandoverObservationMissingStepCodes = scopedObservationCodes.filter((code) => byCode.get(code) !== "accepted");

    let status: DerivedSummaryRecordStatus = "not_started";
    if (missingStepCodes.length === 0) status = "complete";
    else if (needsReviewStepCodes.length > 0) status = "needs_review";
    else if (receivedStepCodes.length > 0) status = "partial";

    return {
      recordKey: spec.recordKey,
      title: spec.title,
      summary: spec.summary,
      sourceStepCodes: scopedCodes,
      receivedStepCodes,
      missingStepCodes,
      needsReviewStepCodes,
      postHandoverObservationReceivedStepCodes,
      postHandoverObservationMissingStepCodes,
      status,
    };
  });
}

/* ── 12. Blank Method Template Sanitizer (AT-20) ──────────────────────────── */

export const TemplateRoleSlot = z
  .object({
    brainStepCode: BrainStepCode,
    ownerRole: ProjectBrainRole,
    reviewerRole: ProjectBrainRole,
    backupRole: ProjectBrainRole,
  })
  .strict();
export type TemplateRoleSlot = z.infer<typeof TemplateRoleSlot>;

export const BlankMethodTemplate = z
  .object({
    schemaVersion: z.literal(1),
    industryPackCode: z.string().regex(/^S[0-9]{2}$/),
    presetKey: MethodPlanPresetKey.nullable(),
    title: BilingualText,
    defaultBoundary: CollaborationBoundary,
    selectedStepCodes: z.array(BrainStepCode),
    roleSlots: z.array(TemplateRoleSlot),
    boardSheetCount: z.number().int().positive(),
  })
  .strict();
export type BlankMethodTemplate = z.infer<typeof BlankMethodTemplate>;

export interface ExportableProjectBrainSource {
  readonly projectId?: string;
  readonly orgId?: string;
  readonly clientAccountId?: string;
  readonly industryPackCode: string;
  readonly presetKey: MethodPlanPresetKey | null;
  readonly title: BilingualText;
  readonly defaultBoundary: CollaborationBoundary;
  readonly selectedStepCodes: readonly BrainStepCode[];
  readonly boardSheetCount?: number;
  readonly assignments?: readonly {
    readonly brainStepCode: BrainStepCode;
    readonly ownerRole: ProjectBrainRole;
    readonly reviewerRole: ProjectBrainRole;
    readonly backupRole?: ProjectBrainRole | null;
    readonly ownerUserId?: string;
    readonly reviewerUserId?: string;
    readonly backupOwnerUserId?: string | null;
  }[];
  readonly members?: readonly unknown[];
  readonly notes?: readonly BoardNote[];
  readonly edges?: readonly BoardEdge[];
  readonly comments?: readonly NoteComment[];
  readonly votes?: readonly NoteVote[];
  readonly objections?: readonly BlockingObjection[];
  readonly evidenceRefs?: readonly EvidenceRef[];
  readonly stepRuns?: readonly BrainStepRun[];
  readonly approvals?: readonly unknown[];
  readonly accounts?: readonly unknown[];
  readonly events?: readonly ProjectBrainEventEnvelope[];
}

/** Zero-leakage template export (AT-20): strips members, accounts, evidence, drafts, approvals, and progress. */
export function exportBlankMethodTemplate(source: ExportableProjectBrainSource): BlankMethodTemplate {
  const orderedCodes = sortBrainStepCodesTopologically(source.selectedStepCodes);
  const selectedSet = new Set<BrainStepCode>(orderedCodes);
  const assignmentByCode = new Map(
    (source.assignments ?? []).filter((a) => selectedSet.has(a.brainStepCode)).map((a) => [a.brainStepCode, a]),
  );

  const roleSlots: TemplateRoleSlot[] = orderedCodes.map((brainStepCode) => {
    const existing = assignmentByCode.get(brainStepCode);
    const ownerRole = existing && canRoleOwnOrReview(existing.ownerRole) ? existing.ownerRole : "partner_consultant";
    const reviewerRole =
      existing && canRoleOwnOrReview(existing.reviewerRole) && existing.reviewerRole !== ownerRole
        ? existing.reviewerRole
        : ownerRole === "sponsor_business_lead"
          ? "client_it_data_owner"
          : "sponsor_business_lead";
    const backupRole = existing?.backupRole && canRoleOwnOrReview(existing.backupRole) ? existing.backupRole : "frontline_backup";
    return { brainStepCode, ownerRole, reviewerRole, backupRole };
  });

  return BlankMethodTemplate.parse({
    schemaVersion: 1,
    industryPackCode: source.industryPackCode,
    presetKey: source.presetKey,
    title: { zh: source.title.zh, en: source.title.en },
    defaultBoundary: source.defaultBoundary,
    selectedStepCodes: orderedCodes,
    roleSlots,
    boardSheetCount: Math.max(1, source.boardSheetCount ?? 1),
  });
}

/* ── 13. Board Commands, AI Runs, Submissions, Releases, Handovers & HTTP ── */

export const BoardCommand = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("create_note"), noteId: NonEmptyId, kind: BoardNoteKind, title: z.string().min(1).max(200),
    preview: z.string().max(280), body: z.string().max(20000), x: z.number().finite(), y: z.number().finite(),
    width: z.number().positive().default(A1_NOTE_DEFAULT_WIDTH), height: z.number().positive().default(A1_NOTE_DEFAULT_HEIGHT),
    rotationDeg: z.number().min(A1_NOTE_ROTATION_MIN_DEG).max(A1_NOTE_ROTATION_MAX_DEG).default(0),
    sheetIndex: z.number().int().nonnegative().default(0), visibility: BoardNoteVisibility,
    evidenceRefs: z.array(EvidenceRef).default([]), sourceRevLinks: z.array(SourceRevLink).default([]),
  }).strict(),
  z.object({
    op: z.literal("update_note"), noteId: NonEmptyId, expectedRev: z.number().int().positive(), kind: BoardNoteKind.optional(),
    title: z.string().min(1).max(200).optional(), preview: z.string().max(280).optional(), body: z.string().max(20000).optional(),
    visibility: BoardNoteVisibility.optional(), evidenceRefs: z.array(EvidenceRef).optional(), sourceRevLinks: z.array(SourceRevLink).optional(),
  }).strict(),
  z.object({
    op: z.literal("move_note"), noteId: NonEmptyId, expectedRev: z.number().int().positive(), x: z.number().finite(), y: z.number().finite(),
    width: z.number().positive().optional(), height: z.number().positive().optional(),
    rotationDeg: z.number().min(A1_NOTE_ROTATION_MIN_DEG).max(A1_NOTE_ROTATION_MAX_DEG).optional(), sheetIndex: z.number().int().nonnegative().optional(),
  }).strict(),
  z.object({ op: z.literal("archive_note"), noteId: NonEmptyId, expectedRev: z.number().int().positive() }).strict(),
  z.object({
    op: z.literal("create_edge"), edgeId: NonEmptyId, kind: BoardEdgeKind, fromNoteId: NonEmptyId, toNoteId: NonEmptyId,
    sourceRev: z.number().int().positive().nullable().optional(), label: z.string().max(200).nullable().optional(),
  }).strict(),
  z.object({ op: z.literal("remove_edge"), edgeId: NonEmptyId }).strict(),
  z.object({ op: z.literal("add_comment"), commentId: NonEmptyId, noteId: NonEmptyId, pinnedNoteRev: z.number().int().positive(), body: z.string().min(1).max(4000) }).strict(),
  z.object({ op: z.literal("record_vote"), noteId: NonEmptyId }).strict(),
  z.object({
    op: z.literal("raise_blocking_objection"), objectionId: NonEmptyId, targetKind: z.enum(["note", "brain_step"]),
    targetId: NonEmptyId, ownerUserId: NonEmptyId, backupApproverUserId: NonEmptyId.nullable(), reason: z.string().min(1).max(4000),
  }).strict(),
  z.object({ op: z.literal("respond_blocking_objection"), objectionId: NonEmptyId, ownerResponse: z.string().min(1).max(4000) }).strict(),
  z.object({ op: z.literal("resolve_blocking_objection"), objectionId: NonEmptyId, resolutionSummary: z.string().min(1).max(4000) }).strict(),
]);
export type BoardCommand = z.infer<typeof BoardCommand>;

export const AiRunMode = z.enum(["research_assistant", "workshop_assistant", "project_qa", "deliverable_draft", "verification_assistant"]);
export type AiRunMode = z.infer<typeof AiRunMode>;

export const AiRunScope = z.enum(["full_canvas", "picked_only"]);
export type AiRunScope = z.infer<typeof AiRunScope>;

export const BrainFocusTarget = z.enum(["overview", "canvas", "method_plan", "working_actions", "client_summaries", "releases", "handover"]);
export type BrainFocusTarget = z.infer<typeof BrainFocusTarget>;

export const ProjectBrainReadModel = z.object({
  projectId: NonEmptyId, boardId: NonEmptyId, industryPackCode: z.string().regex(/^S[0-9]{2}$/),
  presetKey: MethodPlanPresetKey.nullable(), planRev: z.number().int().positive(), latestSeq: z.number().int().nonnegative(),
  title: BilingualText, activeBoundary: CollaborationBoundary, selectedStepCodes: z.array(BrainStepCode),
  assignments: z.array(StepRoleAssignment), stepRuns: z.array(BrainStepRun),
  workingActions: z.array(DerivedWorkingAction), clientSummaryRecords: z.array(DerivedClientSummaryRecord),
  notes: z.array(BoardNote), edges: z.array(BoardEdge), comments: z.array(NoteComment),
  votes: z.array(NoteVote), blockingObjections: z.array(BlockingObjection), nextCursor: z.string().nullable(),
}).strict();
export type ProjectBrainReadModel = z.infer<typeof ProjectBrainReadModel>;

export const operations = {
  bootstrapEngagement: {
    method: "POST", path: "/projects/:projectId/brain/bootstrap",
    params: z.object({ projectId: NonEmptyId }).strict(),
    in: z.object({
      idempotencyKey: NonEmptyId, industryPackCode: z.string().regex(/^S[0-9]{2}$/).default("S00"),
      presetKey: MethodPlanPresetKey, title: BilingualText, defaultBoundary: CollaborationBoundary,
      initialAssignments: z.array(StepRoleAssignment).optional(),
    }).strict(),
    out: z.object({
      projectId: NonEmptyId, boardId: NonEmptyId, planRev: z.number().int().positive(), presetKey: MethodPlanPresetKey,
      selectedStepCodes: z.array(BrainStepCode), latestSeq: z.number().int().nonnegative(), bootstrappedAt: IsoDateTime,
    }).strict(),
    err: ["NOT_FOUND", "KEY_REUSED", "INVALID_DAG_DEPENDENCY", "SELF_REVIEW", "HUMAN_ONLY_AI_FORBIDDEN", "TEMP_UNAVAILABLE"] as const,
  },
  publishPlanRevision: {
    method: "POST", path: "/projects/:projectId/plans/:planRev/publish",
    params: z.object({ projectId: NonEmptyId, planRev: z.coerce.number().int().positive() }).strict(),
    in: z.object({
      idempotencyKey: NonEmptyId, expectedPrevPlanRev: z.number().int().nonnegative(), presetKey: MethodPlanPresetKey.nullable(),
      selectedStepCodes: z.array(BrainStepCode).min(1), assignments: z.array(StepRoleAssignment).min(1),
      changeReason: z.string().trim().min(1).max(2000),
    }).strict(),
    out: z.object({
      projectId: NonEmptyId, planRev: z.number().int().positive(), selectedStepCodes: z.array(BrainStepCode),
      latestSeq: z.number().int().positive(), publishedBy: NonEmptyId, publishedAt: IsoDateTime,
    }).strict(),
    err: ["NOT_FOUND", "KEY_REUSED", "REV_CHANGED", "INVALID_DAG_DEPENDENCY", "SELF_REVIEW", "HUMAN_ONLY_AI_FORBIDDEN", "SCOPE_WIDENING_FORBIDDEN", "TEMP_UNAVAILABLE"] as const,
  },
  getBrain: {
    method: "GET", path: "/projects/:projectId/brain",
    params: z.object({ projectId: NonEmptyId }).strict(),
    in: z.object({ atSeq: z.number().int().nonnegative().optional(), focus: BrainFocusTarget.optional(), cursor: z.string().min(1).max(200).optional() }).strict(),
    out: ProjectBrainReadModel,
    err: ["NOT_FOUND", "SCOPE_WIDENING_FORBIDDEN", "TEMP_UNAVAILABLE"] as const,
  },
  listEvents: {
    method: "GET", path: "/projects/:projectId/events",
    params: z.object({ projectId: NonEmptyId }).strict(),
    in: z.object({ afterSeq: z.number().int().nonnegative().optional(), limit: z.number().int().min(1).max(500).optional() }).strict(),
    out: z.object({ items: z.array(ProjectBrainEventEnvelope), latestSeq: z.number().int().nonnegative(), hasMore: z.boolean() }).strict(),
    err: ["NOT_FOUND", "SCOPE_WIDENING_FORBIDDEN", "TEMP_UNAVAILABLE"] as const,
  },
  executeBoardCommands: {
    method: "POST", path: "/projects/:projectId/boards/:boardId/commands",
    params: z.object({ projectId: NonEmptyId, boardId: NonEmptyId }).strict(),
    in: z.object({ idempotencyKey: NonEmptyId, baseSeq: z.number().int().nonnegative(), commands: z.array(BoardCommand).min(1).max(100) }).strict(),
    out: z.object({ boardId: NonEmptyId, appliedSeq: z.number().int().positive(), events: z.array(ProjectBrainEventEnvelope) }).strict(),
    err: ["NOT_FOUND", "KEY_REUSED", "REV_CHANGED", "BLOCKING_OBJECTION_OPEN", "HUMAN_ONLY_AI_FORBIDDEN", "SCOPE_WIDENING_FORBIDDEN", "MISSING_EVIDENCE", "TEMP_UNAVAILABLE"] as const,
  },
  createAiRun: {
    method: "POST", path: "/projects/:projectId/ai-runs",
    params: z.object({ projectId: NonEmptyId }).strict(),
    in: z.object({
      idempotencyKey: NonEmptyId, brainStepCode: BrainStepCode, boardId: NonEmptyId, mode: AiRunMode, scope: AiRunScope,
      pickedNoteIds: z.array(NonEmptyId).default([]), pickedEvidenceRefs: z.array(EvidenceRef).default([]),
      instruction: z.string().trim().min(1).max(8000), boundary: CollaborationBoundary,
    }).strict(),
    out: z.object({
      aiRunId: NonEmptyId, projectId: NonEmptyId, brainStepCode: BrainStepCode, mode: AiRunMode, scope: AiRunScope,
      draftVisibility: z.literal("private_draft"), latestSeq: z.number().int().positive(), createdAt: IsoDateTime,
    }).strict(),
    err: ["NOT_FOUND", "KEY_REUSED", "HUMAN_ONLY_AI_FORBIDDEN", "SCOPE_WIDENING_FORBIDDEN", "MISSING_EVIDENCE", "BUDGET_LIMIT", "TEMP_UNAVAILABLE"] as const,
  },
  createArtifact: {
    method: "POST", path: "/projects/:projectId/artifacts",
    params: z.object({ projectId: NonEmptyId }).strict(),
    in: z.object({
      idempotencyKey: NonEmptyId, brainStepCode: BrainStepCode, title: BilingualText,
      format: z.enum(["markdown", "canvas_snapshot", "structured_sheet", "packet"]),
      contentMarkdown: z.string().min(1).max(200000), contentDigest: Sha256Hex,
      evidenceRefs: z.array(EvidenceRef).min(1), sourceNoteIds: z.array(NonEmptyId), visibility: CollaborationBoundary,
    }).strict(),
    out: z.object({
      artifactId: NonEmptyId, artifactRev: z.number().int().positive(), brainStepCode: BrainStepCode,
      contentDigest: Sha256Hex, latestSeq: z.number().int().positive(), createdAt: IsoDateTime,
    }).strict(),
    err: ["NOT_FOUND", "KEY_REUSED", "DIGEST_MISMATCH", "MISSING_EVIDENCE", "SCOPE_WIDENING_FORBIDDEN", "HUMAN_ONLY_AI_FORBIDDEN", "TEMP_UNAVAILABLE"] as const,
  },
  submitBrainStep: {
    method: "POST", path: "/projects/:projectId/steps/:brainStepCode/submit",
    params: z.object({ projectId: NonEmptyId, brainStepCode: BrainStepCode }).strict(),
    in: z.object({
      idempotencyKey: NonEmptyId, expectedAttempt: z.number().int().nonnegative(),
      deliverableArtifactId: NonEmptyId, deliverableArtifactRev: z.number().int().positive(),
      deliverableDigest: Sha256Hex, evidenceRefs: z.array(EvidenceRef).min(1), submissionNote: z.string().trim().min(1).max(4000),
    }).strict(),
    out: z.object({
      submissionId: NonEmptyId, projectId: NonEmptyId, brainStepCode: BrainStepCode, state: z.literal("submitted"),
      attempt: z.number().int().positive(), submitterNaturalPersonId: NonEmptyId, latestSeq: z.number().int().positive(), submittedAt: IsoDateTime,
    }).strict(),
    err: ["NOT_FOUND", "KEY_REUSED", "REV_CHANGED", "INVALID_DAG_DEPENDENCY", "BLOCKING_OBJECTION_OPEN", "HUMAN_ONLY_AI_FORBIDDEN", "DIGEST_MISMATCH", "MISSING_EVIDENCE", "TEMP_UNAVAILABLE"] as const,
  },
  decideSubmission: {
    method: "POST", path: "/projects/:projectId/submissions/:submissionId/decisions",
    params: z.object({ projectId: NonEmptyId, submissionId: NonEmptyId }).strict(),
    in: z.object({ idempotencyKey: NonEmptyId, decision: z.enum(["accept", "return"]), deliverableDigest: Sha256Hex, rationale: z.string().trim().min(1).max(4000) }).strict(),
    out: z.object({
      submissionId: NonEmptyId, projectId: NonEmptyId, brainStepCode: BrainStepCode, decision: z.enum(["accept", "return"]),
      resultingState: z.enum(["accepted", "returned"]), attempt: z.number().int().positive(),
      reviewerNaturalPersonId: NonEmptyId, latestSeq: z.number().int().positive(), decidedAt: IsoDateTime,
    }).strict(),
    err: ["NOT_FOUND", "KEY_REUSED", "REV_CHANGED", "SELF_REVIEW", "BLOCKING_OBJECTION_OPEN", "HUMAN_ONLY_AI_FORBIDDEN", "DIGEST_MISMATCH", "MISSING_EVIDENCE", "TEMP_UNAVAILABLE"] as const,
  },
  executeRelease: {
    method: "POST", path: "/projects/:projectId/releases/:releaseId/execute",
    params: z.object({ projectId: NonEmptyId, releaseId: NonEmptyId }).strict(),
    in: z.object({
      idempotencyKey: NonEmptyId, packetDigest: Sha256Hex, businessSignoffUserId: NonEmptyId,
      itSignoffUserId: NonEmptyId, rollbackPlanRef: NonEmptyId, firstWaveSampleLimit: z.number().int().min(1).max(1000),
    }).strict(),
    out: z.object({
      releaseId: NonEmptyId, projectId: NonEmptyId, brainStepCode: z.literal("08.3"), packetDigest: Sha256Hex,
      businessSignoffUserId: NonEmptyId, itSignoffUserId: NonEmptyId, state: z.enum(["active", "accepted"]),
      latestSeq: z.number().int().positive(), executedAt: IsoDateTime,
    }).strict(),
    err: ["NOT_FOUND", "KEY_REUSED", "REV_CHANGED", "INVALID_DAG_DEPENDENCY", "SELF_REVIEW", "BLOCKING_OBJECTION_OPEN", "DUAL_SIGNATURE_REQUIRED", "DIGEST_MISMATCH", "HUMAN_ONLY_AI_FORBIDDEN", "SCOPE_WIDENING_FORBIDDEN", "TEMP_UNAVAILABLE"] as const,
  },
  completeHandover: {
    method: "POST", path: "/projects/:projectId/handovers/:handoverId/complete",
    params: z.object({ projectId: NonEmptyId, handoverId: NonEmptyId }).strict(),
    in: z.object({
      idempotencyKey: NonEmptyId, handoverDigest: Sha256Hex, blindDrillArtifactId: NonEmptyId, blindDrillDigest: Sha256Hex,
      clientBusinessSignerUserId: NonEmptyId, clientItSignerUserId: NonEmptyId, revokeConsultantPrivileges: z.literal(true),
    }).strict(),
    out: z.object({
      handoverId: NonEmptyId, projectId: NonEmptyId, brainStepCode: z.literal("09.3"), handoverDigest: Sha256Hex,
      clientBusinessSignerUserId: NonEmptyId, clientItSignerUserId: NonEmptyId, consultantPrivilegesRevoked: z.literal(true),
      resultingBoundary: z.literal("client_operations"), latestSeq: z.number().int().positive(), completedAt: IsoDateTime,
    }).strict(),
    err: ["NOT_FOUND", "KEY_REUSED", "REV_CHANGED", "INVALID_DAG_DEPENDENCY", "SELF_REVIEW", "BLOCKING_OBJECTION_OPEN", "BLIND_DRILL_INCOMPLETE", "DUAL_SIGNATURE_REQUIRED", "HUMAN_ONLY_AI_FORBIDDEN", "DIGEST_MISMATCH", "TEMP_UNAVAILABLE"] as const,
  },
} as const;
