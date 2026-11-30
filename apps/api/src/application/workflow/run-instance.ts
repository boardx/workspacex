import { fingerprint } from "./instance-commands";
/**
 * WF03 —— 运行时 worker 推进实例（requirements 02 R3 第 3、4、9、10 步；R4 E2/E10/E11）。
 *
 * 顺序纪律（ADR-118 第 4 条）：每个阶段先把业务产出写进 workflow_stage_outputs、记事件，节点才返回；
 * 图驱动（LangGraph）在节点返回后才写 checkpoint，checkpoint 里只有 outputId 指针。
 * 所以崩溃发生在「产出已写、checkpoint 未推进」之间时，恢复会重进该阶段，命中既有产出行直接复用，
 * 业务工作不重做、事件不重记（按 stage/attempt 查已记事件）。
 *
 * 每个阶段开始前、写业务行前都 assertLease（E2：epoch 被接管后不产生任何写）；
 * 取消在阶段边界生效：cancelling → cancelled（reasonCode cancel_requested）。
 *
 * WF05 人工门（R3 第 6 步）：阶段定义了 humanGate 且该 (stage, attempt) 的门尚未批准时，worker 在阶段工作
 * **之前**写 `gate_opened`（含副作用预览）并把实例置 awaiting_gate_decision，然后停下、释放 lease——图在该
 * 节点处中断，checkpoint 停在前一阶段（LangGraph 语义上的 interrupt）。approve 后重新取 lease 从 checkpoint
 * 续跑，重进该阶段时看到已批准的门才执行工作；阶段内副作用照常走 effect-gateway 重查权限。
 * 被拒绝（前向 onDenyStageId）越过的阶段只记 skipped，不执行工作、不产生 effect receipt。
 */
import type { PinnedSkillVersion, WorkflowInstanceStatus, WorkflowStageFailureKind } from "@repo/contracts/workflow-runtime";
import { EffectInFlightError, EffectPermissionBlockedError, type EffectGateway } from "./effect-gateway";
import { defaultGatePreview, deriveGates, gateIdOf, skippedByDenial, type GateEffectPreview } from "./human-gate-state";
import { isTerminal } from "./instance-projection";
import { WorkflowLeaseLostError } from "./workflow-errors";
import type { PinnedWorkflowInstance, WorkflowDefinitionRepository, WorkflowInstanceRepository, WorkflowLease, WorkflowLeaseStore } from "./workflow-ports";
import type { WorkflowEventInput, WorkflowEventStore, WorkflowEventType, WorkflowStageOutputStore } from "./workflow-runtime-ports";

export interface StageExecution {
  instanceId: string;
  stageId: string;
  attempt: number;
  input: Record<string, unknown>;
  pinnedSkills: PinnedSkillVersion[];
  /** 本次执行持有的 lease：阶段内调用 effect-gateway 时原样传入（E2）。 */
  lease: WorkflowLease;
  /** WF05：经过人工门时的审批决定（写入副作用 provenance）；无门为 null。 */
  approval: { gateId: string; decidedBy: string; selectedOpportunityId?: string; effectPreview?: GateEffectPreview } | null;
}

/** 阶段可选的门预览（gate_opened 事件内容）；不得含密钥/凭证（I-15）。 */
export type StageGatePreview = (exec: Omit<StageExecution, "approval">) => GateEffectPreview | Promise<GateEffectPreview>;

export type StageWork = (exec: StageExecution) => Promise<{ label: string; content: Record<string, unknown> }>;
export type StageRunner = (stageId: string, work: StageWork, opts?: { gatePreview?: StageGatePreview; bindGatePreview?:boolean }) => Promise<{ outputId: string }>;

/** 图驱动端口：按实例冻结的 graphRef 执行；有 checkpoint 则从 checkpoint 续跑。 */
export interface WorkflowGraphDriver {
  run(args: {
    instance: PinnedWorkflowInstance;
    input: Record<string, unknown>;
    stage: StageRunner;
    /** false = 已有证据表明曾提交过 checkpoint；此时找不到 checkpoint 必须报 checkpoint_missing（E11）。 */
    allowFreshStart: boolean;
  }): Promise<"completed" | "checkpoint_missing">;
}

/** 故障注入点（崩溃恢复测试用；生产不传）。 */
export interface RunHooks {
  beforeStageWork?(stageId: string): void | Promise<void>;
  afterStageOutput?(stageId: string): void | Promise<void>;
}

export interface RunInstanceDeps {
  definitions: WorkflowDefinitionRepository;
  instances: WorkflowInstanceRepository;
  events: WorkflowEventStore;
  outputs: WorkflowStageOutputStore;
  leases: WorkflowLeaseStore;
  driver: WorkflowGraphDriver;
  newId(): string;
  hooks?: RunHooks;
  /** lease TTL：每个 checkpoint 边界与后台心跳都按它续租（epoch 保持的 CAS），长阶段不会因固定 TTL 失去 lease。 */
  leaseTtlMs?: number;
  /**
   * WF04（review #2）：崩溃恢复的生产入口。某个阶段的 `work()` 内部调用 effect-gateway 时，若命中
   * 未 finalize 的 begin（`EffectInFlightError`），这里统一调用 `reconcile()`——不留给具体某个阶段
   * 的实现各自记得接，也不只在单测里被直接调用。未接（未传本字段）时按原样把 `EffectInFlightError`
   * 冒泡给 `onRunError`，lease 不释放，行为与其他未知错误一致（不是本次修复引入的新退化）。
   */
  effectGateway?: EffectGateway;
  /**
   * 阶段业务失败的观测出口（每次 stage_retried / stage_failed 各调一次）。只带错误的 name / code /
   * reason 等机读字段——不带 message（可能夹带模型原文 / 用户内容），见 observability.md。
   */
  onStageFailure?(info: StageFailureInfo): void;
}

export interface StageFailureInfo {
  instanceId: string;
  stageId: string;
  attempt: number;
  failureKind: StageFailureKind;
  /** true = 已记 stage_failed、实例落终态；false = 记了 stage_retried。 */
  final: boolean;
  error: StageErrorSummary;
}

export interface StageErrorSummary {
  name: string;
  code: string | null;
  reason: string | null;
}

/** 从错误对象里只摘机读字段（name / code / reason），不读 message。 */
export function stageErrorSummary(e: unknown): StageErrorSummary {
  if (!e || typeof e !== "object") return { name: typeof e, code: null, reason: null };
  const o = e as { name?: unknown; code?: unknown; reason?: unknown };
  const name = typeof o.name === "string" ? o.name : (e as object).constructor?.name ?? "object";
  return { name, code: typeof o.code === "string" ? o.code : null, reason: typeof o.reason === "string" ? o.reason : null };
}

/** 实例已被取消/进入终态：停止推进（不是错误）。 */
class StopRun extends Error {
  constructor(readonly status: WorkflowInstanceStatus) {
    super(`workflow run stopped: ${status}`);
  }
}

export async function runInstance(deps: RunInstanceDeps, lease: WorkflowLease): Promise<WorkflowInstanceStatus> {
  const { orgId, instanceId } = lease;
  const instance = await deps.instances.find(orgId, instanceId);
  if (!instance) throw new Error(`workflow instance ${instanceId} not found`);
  if (isTerminal(instance.status)) {
    await deps.leases.release(lease);
    return instance.status;
  }
  const definition = await deps.definitions.findVersion(orgId, instance.workflowKey, instance.definitionVersion);
  if (!definition) throw new Error(`pinned definition ${instance.graphRef} missing`);
  const log = await deps.events.listAfter(orgId, instanceId, 0, 100_000);
  const started = log.find((e) => e.type === "instance_started");
  const input = (started?.data.input ?? {}) as Record<string, unknown>;
  const firstStage = definition.stages[0]!.stageId;
  const allowFreshStart = !log.some((e) => e.type === "stage_started" && e.stageId !== firstStage);

  const logged = async (stageId: string, attempt: number, type: WorkflowEventType): Promise<boolean> =>
    deps.events.hasStageEvent(orgId, instanceId, type, stageId, attempt);
  const append = async (event: WorkflowEventInput, opts?: Parameters<WorkflowEventStore["append"]>[3]) => {
    const r = await deps.events.append(orgId, instanceId, event, opts);
    if (!r.ok) throw new StopRun((await deps.instances.find(orgId, instanceId))?.status ?? "cancelled");
    return r;
  };
  const ttlMs = deps.leaseTtlMs;
  /** 续租即断言：被接管/已过期 → WorkflowLeaseLostError。无 TTL 配置时退化为纯断言。 */
  const holdLease = () => (ttlMs ? deps.leases.renew(lease, ttlMs) : deps.leases.assertLease(lease));
  const checkpointBoundary = async () => {
    await holdLease();
    const current = await deps.instances.find(orgId, instanceId);
    if (!current || isTerminal(current.status)) throw new StopRun(current?.status ?? "cancelled");
    if (current.status === "cancelling") {
      await append(
        { type: "status_changed", stageId: null, reasonCode: "cancel_requested", data: { status: "cancelled" } },
        { status: "cancelled", reasonCode: "cancel_requested" },
      );
      throw new StopRun("cancelled");
    }
  };

  const gates = deriveGates(log);
  const skipped = skippedByDenial(definition, gates.values());

  /** WF05：返回审批决定（可继续）；门未开 → 开门并挂起；门未决 → 挂起。 */
  const passGate = async (stageId: string, attempt: number, gatePreview?: StageGatePreview, bindGatePreview=false) => {
    const stageDef = definition.stages.find((s) => s.stageId === stageId);
    if (!stageDef?.humanGate) return null;
    const history=[...deriveGates(await deps.events.listAfter(orgId, instanceId, 0, 100_000)).values()];
    if(!bindGatePreview){
      const legacy=history.find(g=>g.gateId===gateIdOf(stageId,attempt));
      if(legacy?.decision==='approved')return {gateId:legacy.gateId,decidedBy:legacy.decidedBy??'',effectPreview:legacy.effectPreview};
      if(legacy)throw new StopRun('awaiting_gate_decision');
    }
    const base = { instanceId, stageId, attempt, input, pinnedSkills: pinnedOf(stageId), lease };
    const effectPreview = gatePreview ? await gatePreview(base) : defaultGatePreview(stageDef);
    // Explicitly opted-in review: changed content is a new durable gate, never a reused decision.
    const stageHistory=history.filter(g=>g.stageId===stageId);
    const latest=stageHistory.at(-1);
    const samePreview=latest&&fingerprint(latest.effectPreview)===fingerprint(effectPreview);
    const gateId = !bindGatePreview?gateIdOf(stageId,attempt):samePreview?latest.gateId:`${gateIdOf(stageId,attempt)}-review-${fingerprint(effectPreview)}-r${stageHistory.length+1}`;
    const current = history.find(g=>g.gateId===gateId);
    if (current?.decision === "approved") return { gateId, decidedBy: current.decidedBy ?? "",effectPreview:current.effectPreview, selectedOpportunityId:current.selectedOpportunityId };
    if (!current) {
      const previous=history.filter(g=>g.stageId===stageId).at(-1);
      await append(
        { type: "gate_opened", stageId, reasonCode: null, data: { gateId, attempt, effectPreview,...(previous?{supersedesGateId:previous.gateId}: {}) } },
        { status: "awaiting_gate_decision", reasonCode: null },
      );
    }
    throw new StopRun("awaiting_gate_decision");
  };
  const pinnedOf = (stageId: string) => instance.pinnedSkills.filter((p) => p.stageId === stageId).map((p) => ({ ...p }));

  const stage: StageRunner = async (stageId, work, opts) => {
    const attempt = 1;
    await checkpointBoundary();
    if (skipped.has(stageId)) {
      // A4：被拒绝越过的阶段——不执行工作、不产生副作用，只留痕。
      if (!(await logged(stageId, attempt, "stage_succeeded"))) {
        await append({ type: "stage_succeeded", stageId, reasonCode: "gate_denied", data: { attempt, skipped: true } });
      }
      return { outputId: "" };
    }
    let approval:StageExecution["approval"];
    try { approval = await passGate(stageId, attempt, opts?.gatePreview,opts?.bindGatePreview); }
    catch(e){
      // Content assembly/validation for an opted-in review is stage work too.
      // Preserve StopRun/lease/permission control flow; malformed review data must
      // hit normal bounded retries rather than leave an endlessly running lease.
      if(opts?.bindGatePreview)await recordStageFailure(stageId,e);
      throw e;
    }
    if (!(await logged(stageId, attempt, "stage_started"))) {
      await append({ type: "stage_started", stageId, reasonCode: null, data: { attempt } });
    }
    let row = await deps.outputs.find(orgId, instanceId, stageId, attempt);
    if (!row) {
      await deps.hooks?.beforeStageWork?.(stageId);
      let result: Awaited<ReturnType<StageWork>>;
      try {
        result = await work({
          instanceId,
          stageId,
          attempt,
          input,
          pinnedSkills: pinnedOf(stageId),
          lease,
          approval,
        });
      } catch (e) {
        await recordStageFailure(stageId, e);
        throw e;
      }
      await holdLease(); // 写业务行前再判一次 epoch（并续租）
      row = (await deps.outputs.put(orgId, instanceId, { stageId, attempt, outputId: deps.newId(), ...result })).row;
    }
    if (!(await logged(stageId, attempt, "stage_output_written"))) {
      await append({ type: "stage_output_written", stageId, reasonCode: null, data: { attempt, outputId: row.outputId, label: row.label } });
    }
    await deps.hooks?.afterStageOutput?.(stageId);
    if (!(await logged(stageId, attempt, "stage_succeeded"))) {
      await append({ type: "stage_succeeded", stageId, reasonCode: null, data: { attempt, outputId: row.outputId } });
    }
    return { outputId: row.outputId };
  };

  /**
   * E9：阶段工作抛出的业务失败计入该阶段的失败次数（`stage_retried` / `stage_failed` 事件的 data.attempt）。
   * 未到 maxAttempts 且可重试 → 记 `stage_retried` 后原样冒泡（lease 不释放，过期后接管者重进该阶段）；
   * 到上限或不可重试（部署未配置模型供应商，重试不会变好）→ 记 `stage_failed` 并把实例落成终态
   * `failed`（reasonCode `stage_attempts_exhausted`），然后停止推进——不再无限接管、界面不再永远「运行中」。
   * 运行时控制流错误（取消/门/权限拦截/对账/lease 丢失）不是阶段失败，不计数。
   */
  const reportStageFailure = (stageId: string, attempt: number, failureKind: StageFailureKind, final: boolean, e: unknown): void => {
    try {
      deps.onStageFailure?.({ instanceId, stageId, attempt, failureKind, final, error: stageErrorSummary(e) });
    } catch {
      /* 观测出口不得影响阶段推进 */
    }
  };
  const recordStageFailure = async (stageId: string, e: unknown): Promise<void> => {
    if (isControlFlowError(e)) return;
    const maxAttempts = definition.stages.find((s) => s.stageId === stageId)?.maxAttempts ?? 1;
    const events = await deps.events.listAfter(orgId, instanceId, 0, 100_000);
    const failures = events.filter((ev) => ev.stageId === stageId && ev.type === "stage_retried").length + 1;
    const failureKind = failureKindOf(e);
    if (failures < maxAttempts && failureKind !== "provider_not_configured" && failureKind !== "content_not_configured") {
      await append({ type: "stage_retried", stageId, reasonCode: null, data: { attempt: failures + 1, failures, failureKind } });
      reportStageFailure(stageId, failures, failureKind, false, e);
      return;
    }
    await holdLease();
    await append({ type: "stage_failed", stageId, reasonCode: "stage_attempts_exhausted", data: { attempt: failures, failures, failureKind } });
    reportStageFailure(stageId, failures, failureKind, true, e);
    await append(
      { type: "status_changed", stageId: null, reasonCode: "stage_attempts_exhausted", data: { status: "failed" } },
      { status: "failed", reasonCode: "stage_attempts_exhausted" },
    );
    throw new StopRun("failed");
  };

  // 后台心跳：阶段内的长耗时工作（真实模型延迟）期间按 ttl/3 续租；续租失败即停，下一个边界的断言会抛出。
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  if (ttlMs) {
    heartbeat = setInterval(() => {
      deps.leases.renew(lease, ttlMs).catch(() => {
        if (heartbeat) clearInterval(heartbeat);
        heartbeat = null;
      });
    }, Math.max(1, Math.floor(ttlMs / 3)));
    heartbeat.unref?.();
  }
  try {
    await checkpointBoundary();
    const outcome = await deps.driver.run({ instance, input, stage, allowFreshStart });
    await holdLease();
    if (outcome === "completed") {
      await append({ type: "status_changed", stageId: null, reasonCode: null, data: { status: "succeeded" } }, { status: "succeeded", reasonCode: null });
    } else {
      await append(
        { type: "status_changed", stageId: null, reasonCode: "checkpoint_missing", data: { status: "needs_attention" } },
        { status: "needs_attention", reasonCode: "checkpoint_missing" },
      );
    }
  } catch (e) {
    if (e instanceof EffectInFlightError && deps.effectGateway) {
      // 生产恢复路径（review #2）：不重放调用，统一走 reconcile()（E1）。`reconciled` → receipt 迁
      // 终态，之后接管者重进该 stage 时 begin() 按 replay 处理（见 pg-workflow-receipt-store.ts），
      // 不会再撞同一个 EffectInFlightError；`unresolved`/无 reconciler → reconcile() 内部已经把实例
      // 落成 needs_attention（WORKFLOW_TERMINAL_STATUSES 之一），过期扫描器的查询条件天然不再挑中
      // 它，接管循环到此为止，不会无限重试（不是本次之前那种「每次都从头撞同一个错误」）。
      // lease 有意不释放：`needs_attention`/维持 `running` 都要交给下一次接管者（或人工「从该阶段
      // 重试」）续跑，而不是释放后连 `wf_expired_lease_instances` 都不会再挑到它。
      await deps.effectGateway.reconcile({
        orgId,
        instanceId,
        stageId: e.stageId,
        effectKey: e.effectKey,
        capabilityCategory: e.capabilityCategory,
      });
      return (await deps.instances.find(orgId, instanceId))?.status ?? "running";
    }
    // E4：阶段内副作用被权限重查拦下——effect-gateway 已把实例置 blocked_permission，本次推进到此为止。
    if (!(e instanceof StopRun) && !(e instanceof EffectPermissionBlockedError)) throw e; // 崩溃/意外错误：不释放 lease，由过期后的接管者恢复
  } finally {
    if (heartbeat) clearInterval(heartbeat);
  }
  await deps.leases.release(lease);
  return (await deps.instances.find(orgId, instanceId))?.status ?? "cancelled";
}

/** 不是阶段业务失败的运行时控制流错误：不计入重试次数。 */
function isControlFlowError(e: unknown): boolean {
  return (
    e instanceof StopRun ||
    e instanceof EffectPermissionBlockedError ||
    e instanceof EffectInFlightError ||
    e instanceof WorkflowLeaseLostError
  );
}

/** 失败分类（写进事件 data，给界面挑友好文案）；只看错误码，不读 message。 */
export type StageFailureKind = WorkflowStageFailureKind;

export function failureKindOf(e: unknown): StageFailureKind {
  let cur: unknown = e;
  for (let depth = 0; depth < 5 && cur && typeof cur === "object"; depth++) {
    const code = (cur as { code?: unknown }).code;
    if (code === "APPROVED_PRD_STALE") return "stale_prd";
    if (code === "APPROVED_PRD_NOT_READY") return "prd_not_ready";
    if (code === "WORKFLOW_CONTENT_EXECUTOR_NOT_CONFIGURED") return "content_not_configured";
    if (code === "MODEL_PROVIDER_NOT_CONFIGURED") return "provider_not_configured";
    // 内容线 Skill 阶段：模型回了东西，但不是约定的单个 JSON 对象（ContentSkillRunError）。
    if (code === "CONTENT_SKILL_OUTPUT_NOT_JSON_OBJECT") return "skill_output_invalid";
    if (typeof code === "string" && code.startsWith("MODEL_")) return "model_call_failed";
    cur = (cur as { cause?: unknown }).cause;
  }
  return "unknown";
}
