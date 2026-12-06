/**
 * WF03 / UC-WR-4 —— 实例 projection 与可见性（R5；domain I-8）。
 *
 * projection 只由业务行重建：workflow_instances + workflow_events + workflow_stage_outputs + 冻结的
 * Definition 版本。不读 checkpoint 的 channel_values。
 * 可见性：发起人本人或组织管理员；其他人（含他组织）一律 workflow_not_found（404，不是 403）。
 */
import {
  WORKFLOW_TERMINAL_STATUSES,
  CONSULTING_VERIFICATION_KEY, CONSULTING_VERIFICATION_STAGE, ConsultingVerificationReceipt,
  CONSULTING_PILOT_KEY, CONSULTING_PILOT_STAGE, ConsultingPilotReceipt,
  WorkflowEffectProvenance,
  type WorkflowDefinitionVersionView,
  type WorkflowInstanceProjection,
  type WorkflowInstanceStatus,
} from "@repo/contracts/workflow-runtime";
import { deriveGates, gateView, isApproverOfAnyGate } from "./human-gate-state";
import { WorkflowUseCaseError } from "./workflow-errors";
import type { WorkflowActor, WorkflowDefinitionRepository } from "./workflow-ports";
import { goalFromTriggerInput } from "./trigger-goal";
import type {
  WorkflowAccessPort,
  WorkflowEventStore,
  WorkflowInstanceState,
  WorkflowStageOutputRow,
  WorkflowStoredEvent,
} from "./workflow-runtime-ports";

type StageView = WorkflowInstanceProjection["stages"][number];

export interface ProjectionDeps {
  definitions: WorkflowDefinitionRepository;
  events: WorkflowEventStore;
  access: WorkflowAccessPort;
}

export function isTerminal(status: WorkflowInstanceStatus): boolean {
  return WORKFLOW_TERMINAL_STATUSES.includes(status);
}

/** 阶段产出链接指向前端产出页（与 Board 运行卡 href 同一族）；API 没有 `/outputs/:id` 路由。 */
export function stageOutputHref(instanceId: string, outputId: string): string {
  return `/workflows/runs/${encodeURIComponent(instanceId)}/result?output=${encodeURIComponent(outputId)}`;
}

export function buildProjection(
  input: { instance: WorkflowInstanceState; events: WorkflowStoredEvent[]; outputs: WorkflowStageOutputRow[] },
  definition: WorkflowDefinitionVersionView,
  viewer: WorkflowActor,
): WorkflowInstanceProjection {
  const { instance, events, outputs } = input;
  const stages: StageView[] = definition.stages.map((d) => ({
    stageId: d.stageId,
    title: d.title,
    status: "pending",
    attempt: 1,
    pinnedSkills: instance.pinnedSkills.filter((p) => p.stageId === d.stageId).map((p) => ({ ...p })),
    outputs: [],
    reasonCode: null,
    startedAt: null,
    finishedAt: null,
  }));
  const byId = new Map(stages.map((s) => [s.stageId, s]));
  for (const e of events) {
    const stage = e.stageId ? byId.get(e.stageId) : undefined;
    if (!stage) continue;
    const attempt = typeof e.data.attempt === "number" ? e.data.attempt : stage.attempt;
    stage.attempt = Math.max(stage.attempt, attempt);
    if (e.type === "stage_started") {
      stage.status = "running";
      stage.startedAt ??= e.createdAt;
    } else if (e.type === "stage_succeeded") {
      // WF05：拒绝后被 onDenyStageId 越过的阶段记 skipped（data.skipped），不是真的成功。
      stage.status = e.data.skipped === true ? "skipped" : "succeeded";
      stage.finishedAt = e.createdAt;
    } else if (e.type === "stage_retried") {
      // E9：失败后等待重试——阶段仍在进行，attempt 已由上面按 data.attempt 抬高。
      stage.status = "running";
    } else if (e.type === "stage_failed") {
      stage.status = "failed";
      stage.reasonCode = e.reasonCode;
      stage.finishedAt = e.createdAt;
    } else if (e.type === "effect_blocked") {
      // WF04：两种成因共用这一个事件类型，靠 reasonCode 区分——
      // 权限类（E4）阶段本身可标 blocked_permission；effect_unreconciled（E1）是崩溃恢复对账
      // 查不到结论，实例整体转 needs_attention（buildProjection 之外由 instance.status 体现），
      // 阶段没有对应的枚举值，只记 reasonCode 留痕，不误报成"被权限拦下"。
      stage.reasonCode = e.reasonCode;
      if (e.reasonCode !== "effect_unreconciled") stage.status = "blocked_permission";
    } else if (e.type === "gate_opened") {
      stage.status = "awaiting_gate_decision";
    } else if (e.type === "gate_decided") {
      if (e.data.decision === "denied") {
        stage.status = "rejected";
        stage.reasonCode = "gate_denied";
        stage.finishedAt = e.createdAt;
      } else {
        stage.status = "running";
      }
    }
  }
  // 产出链接只取「已记事件」的行：快照里 seq ≤ lastSeq 的一致视图。
  const written = new Set(events.filter((e) => e.type === "stage_output_written").map((e) => String(e.data.outputId)));
  const isConsultingVerification = instance.workflowKey === CONSULTING_VERIFICATION_KEY;
  const consultingOutput = isConsultingVerification && instance.status === "succeeded"
    ? outputs.find(output => output.stageId === CONSULTING_VERIFICATION_STAGE && written.has(output.outputId))
    : undefined;
  const receipt = ConsultingVerificationReceipt.safeParse(consultingOutput?.content);
  const isConsultingPilot = instance.workflowKey === CONSULTING_PILOT_KEY;
  const pilotOutput = isConsultingPilot && instance.status === "succeeded"
    ? outputs.find(output => output.stageId === CONSULTING_PILOT_STAGE && written.has(output.outputId))
    : undefined;
  const pilotReceipt = ConsultingPilotReceipt.safeParse(pilotOutput?.content);
  for (const o of outputs) {
    if ((isConsultingVerification && o.stageId === CONSULTING_VERIFICATION_STAGE) ||
        (isConsultingPilot && o.stageId === CONSULTING_PILOT_STAGE)) continue;
    if (!written.has(o.outputId)) continue;
    byId.get(o.stageId)?.outputs.push({ outputId: o.outputId, label: o.label, href: stageOutputHref(instance.instanceId, o.outputId) });
  }
  const terminal = isTerminal(instance.status);
  const lastSeq = events.length > 0 ? events[events.length - 1]!.seq : 0;
  const mayControl = viewer.userId === instance.initiatorUserId || viewer.orgRole === "admin";
  return {
    instanceId: instance.instanceId,
    orgId: instance.orgId,
    workflowKey: instance.workflowKey,
    definitionVersion: instance.definitionVersion,
    agentId: instance.agentId,
    agentVersionId: instance.agentVersionId,
    initiatorUserId: instance.initiatorUserId,
    triggerKind: instance.triggerKind,
    status: instance.status,
    stateVersion: instance.stateVersion,
    reasonCode: instance.reasonCode,
    goal: goalFromTriggerInput(events.find((e) => e.type === "instance_started")?.data.input, instance.workflowKey),
    stages,
    ...(receipt.success ? { consultingVerification: receipt.data } : {}),
    ...(pilotReceipt.success ? { consultingPilot: pilotReceipt.data } : {}),
    openGate: openGateView(events, definition, viewer, instance),
    effects: projectEffects(instance, events),
    lastSeq,
    viewerCapabilities: {
      canCancel: mayControl && !terminal && instance.status !== "cancelling",
      canRetryStage: false,
      canResume: mayControl && !terminal && instance.status !== "awaiting_gate_decision",
    },
    createdAt: instance.createdAt,
    updatedAt: instance.updatedAt,
  };
}

function openGateView(
  events: WorkflowStoredEvent[],
  definition: WorkflowDefinitionVersionView,
  viewer: WorkflowActor,
  instance: WorkflowInstanceState,
): WorkflowInstanceProjection["openGate"] {
  const open = [...deriveGates(events).values()].filter((g) => g.decision === null);
  const g = open[open.length - 1];
  return g ? gateView(g, definition, viewer, instance) : null;
}

/** 解析调用者的组织角色；非成员 → workflow_not_found。 */
export async function resolveActor(access: WorkflowAccessPort, orgId: string, userId: string): Promise<WorkflowActor> {
  const role = await access.orgRoleOf(orgId, userId);
  if (!role) throw new WorkflowUseCaseError("workflow_not_found", "workflow not found");
  return { userId, orgRole: role };
}

export function canView(instance: Pick<WorkflowInstanceState, "initiatorUserId">, actor: WorkflowActor): boolean {
  return actor.orgRole === "admin" || actor.userId === instance.initiatorUserId;
}

export async function getInstanceProjection(
  deps: ProjectionDeps,
  cmd: { orgId: string; userId: string; instanceId: string },
): Promise<WorkflowInstanceProjection> {
  const actor = await resolveActor(deps.access, cmd.orgId, cmd.userId);
  return loadVisibleProjection(deps, cmd.orgId, cmd.instanceId, actor);
}

export async function loadVisibleProjection(
  deps: Pick<ProjectionDeps, "definitions" | "events">,
  orgId: string,
  instanceId: string,
  actor: WorkflowActor,
): Promise<WorkflowInstanceProjection> {
  const snap = await deps.events.loadSnapshot(orgId, instanceId);
  if (!snap) throw new WorkflowUseCaseError("workflow_not_found", "workflow not found");
  const definition = await deps.definitions.findVersion(orgId, snap.instance.workflowKey, snap.instance.definitionVersion);
  if (!definition) throw new WorkflowUseCaseError("workflow_not_found", "pinned definition version missing");
  // WF05（契约 Q1）：人工门的指定审批人对实例有只读可见性（viewerCapabilities 仍全 false）。
  if (!canView(snap.instance, actor) && !isApproverOfAnyGate(definition, snap.events, actor)) {
    throw new WorkflowUseCaseError("workflow_not_found", "workflow not found");
  }
  return buildProjection(snap, definition, actor);
}

/** Effects are observed only within this snapshot's event prefix, never from a later receipt read. */
function projectEffects(instance: WorkflowInstanceState, events: WorkflowStoredEvent[]): WorkflowInstanceProjection["effects"] {
  const effects = new Map<string, WorkflowInstanceProjection["effects"][number]>();
  for (const event of events) {
    if (!event.stageId || typeof event.data.effectKey !== "string" || typeof event.data.capabilityCategory !== "string") continue;
    const key = JSON.stringify([event.stageId, event.data.effectKey]);
    const previous = effects.get(key);
    const status = event.type === "effect_begun" ? "begun"
      : event.type === "effect_finalized" ? (event.data.reconciled === true ? "reconciled" : "finalized")
      : event.type === "effect_blocked" && event.reasonCode === "effect_unreconciled" && previous ? "unresolved" : null;
    if (!status) continue;
    // A duplicate begin cannot erase an already observed finalization.
    if (status === "begun" && previous) continue;
    const provenance = event.data.provenance;
    const recorded = typeof provenance === "object" && provenance !== null ? provenance as Record<string, unknown> : {};
    const hasProvenance = typeof recorded.initiatorUserId === "string" && typeof recorded.agentId === "string"
      && typeof recorded.agentVersionId === "string" && (recorded.approvalRequestId === null || typeof recorded.approvalRequestId === "string");
    const parsed = WorkflowEffectProvenance.safeParse({
      effectKey: event.data.effectKey, stageId: event.stageId, capabilityCategory: event.data.capabilityCategory, status,
      initiatorUserId: hasProvenance ? recorded.initiatorUserId : previous?.initiatorUserId ?? instance.initiatorUserId,
      agentId: hasProvenance ? recorded.agentId : previous?.agentId ?? instance.agentId,
      agentVersionId: hasProvenance ? recorded.agentVersionId : previous?.agentVersionId ?? instance.agentVersionId,
      gateId: hasProvenance ? recorded.approvalRequestId : previous?.gateId ?? null,
      // Receipts currently do not record a skill pin or expose their finalized timestamp in events.
      // Legacy events likewise cannot identify the actual approving gate: never infer one from proximity.
      skillVersion: null, finalizedAt: null,
    });
    if (parsed.success) effects.set(key, parsed.data);
  }
  return [...effects.values()];
}
