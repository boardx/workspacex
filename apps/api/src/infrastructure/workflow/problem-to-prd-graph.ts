import { W029ProposedTarget, w029FrontierTargets, w029ProposedTarget } from "./w029-proposed-target";
import { prdPublicationParts } from "../../application/work-content/prd-publication";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import { fingerprint } from "../../application/workflow/instance-commands";
import { PrdApprovalSnapshot } from "@repo/contracts/work-content";
import { createHash } from "node:crypto";
/**
 * CT06 —— W029 Problem-to-PRD 的执行图（05-content-lines.md R3 步骤 6；W029 实体文档 §5；契约束 work-content V4）。
 *
 * 节点与 CT05 的 W029 定义逐行一致（同一 `graphRef`，发布校验不变），区别在节点体真正接线：
 * - Skill 阶段（frame S064 / map·solutions_fill S065 / prioritize S068 / draft·revise S067 / kpi S162）
 *   按实例冻结的 pinnedSkills 版本经 `ContentSkillRunnerPort` 执行，输入带此前各 Skill 阶段的产出；
 * - 门阶段（G1–G4）只是回执节点，门本身由 Runtime 的 humanGate 挂起/恢复（WF05）；
 * - persist：从阶段产出装配 `PrdArtifact`（domain），经 effect-gateway（`artifact.write`，重查权限、
 *   receipt 恰好一次）发布；notify：经 effect-gateway `notify.inapp`。
 * 前序产出一律从 stage output 表读（崩溃恢复后仍一致），不靠进程内状态。
 */
import type { ContentSkillRunnerPort } from "../../application/work-content/content-skill-runner";
import type { EffectGateway } from "../../application/workflow/effect-gateway";
import type { StageExecution, StageWork } from "../../application/workflow/run-instance";
import type { WorkflowInstanceRepository } from "../../application/workflow/workflow-ports";
import type { WorkflowStageOutputStore } from "../../application/workflow/workflow-runtime-ports";
import { assemblePrdArtifact, prdStageOutputsFrom, selectPrdStage } from "../../domain/work-content/prd-artifact";
import { graphRefOf, PRODUCT_LINE_WORKFLOWS } from "../../domain/work-content/product-workflow-definitions";
import type { LinearWorkflowGraph } from "./workflow-graph-registry";
import { PrdFileReceipt } from "@repo/contracts/work-content";
import { z } from "zod";

export interface ProblemToPrdGraphDeps {
  skills: ContentSkillRunnerPort;
  outputs: WorkflowStageOutputStore;
  instances: WorkflowInstanceRepository;
  /** 惰性取：effect-gateway 与 Runtime 一同创建，晚于图注册。 */
  effects: () => EffectGateway;
  /** 平台内部 PRD 工件写入（artifact.write 的工具体）；返回工件引用。 */
  publishArtifact(args: { orgId: string; instanceId: string; initiatorUserId: string; prd: Record<string, unknown> }): Promise<{ artifactRef: string; file?: z.infer<typeof PrdFileReceipt> }>;
  notify(args: { orgId: string; instanceId: string; userId: string; artifactRef: string }): Promise<{ notificationId: string }>;
}

const W029 = PRODUCT_LINE_WORKFLOWS.find((w) => w.workflowId === "W029")!;

const earlyReviewStages = {
  frame_gate: { sources: ["frame"], summary: "审核当前保存的问题框定版本" },
  target_gate: { sources: ["map"], summary: "审核当前保存的机会映射版本" },
  solution_gate: { sources: ["solutions_fill", "prioritize"], summary: "审核当前保存的解法和优先级版本" },
} as const;
type EarlyReviewStage = keyof typeof earlyReviewStages;
const approvedStageSource = z.object({
  stageId: z.string(),
  outputId: z.string().min(1),
  outputDigest: z.string().regex(/^[a-f0-9]{64}$/u),
}).strict();
type ApprovedStageSource = z.infer<typeof approvedStageSource>;
const earlyReviewSnapshot = z.object({
  instanceId: z.string().min(1),
  gateStage: z.enum(["frame_gate", "target_gate", "solution_gate"]),
  sources: z.array(approvedStageSource).min(1).max(2),
  proposedTarget: W029ProposedTarget.optional(),
  frontierTargets: z.array(W029ProposedTarget).min(1).max(150).optional(),
}).strict();

function sourceProof(stageId: string, row: NonNullable<Awaited<ReturnType<WorkflowStageOutputStore["find"]>>>): ApprovedStageSource {
  return { stageId, outputId: row.outputId, outputDigest: fingerprint(row.content.output) };
}

function isEarlyReviewStage(stageId: string): stageId is EarlyReviewStage {
  return Object.hasOwn(earlyReviewStages, stageId);
}

async function prepareEarlyReview(deps: ProblemToPrdGraphDeps, exec: Pick<StageExecution, "lease" | "instanceId">, stageId: EarlyReviewStage) {
  const sources = [];
  let frontierTargets: ReturnType<typeof w029FrontierTargets> = [];
  let proposedTarget: z.infer<typeof W029ProposedTarget> | undefined;
  for (const sourceStage of earlyReviewStages[stageId].sources) {
    const row = await deps.outputs.find(exec.lease.orgId, exec.instanceId, sourceStage, 1);
    if (!row || row.content.output == null) throw Error("W029_REVIEW_SOURCE_UNAVAILABLE");
    sources.push(sourceProof(sourceStage, row));
    if (stageId === "target_gate") {
      proposedTarget = w029ProposedTarget(row.content.output);
      frontierTargets = w029FrontierTargets(row.content.output);
    }
  }
  return earlyReviewSnapshot.parse({
    instanceId: exec.instanceId, gateStage: stageId, sources,
    ...(proposedTarget ? { proposedTarget } : {}),
    ...(frontierTargets.length ? { frontierTargets } : {}),
  });
}

function earlyReviewWork(deps: ProblemToPrdGraphDeps, stageId: EarlyReviewStage): StageWork {
  return async exec => {
    const approval = exec.approval;
    if (!approval?.gateId || !approval.decidedBy) throw Error("W029_STAGE_APPROVAL_UNAVAILABLE");
    const approved = earlyReviewSnapshot.parse(approval.effectPreview?.payloadPreview.reviewedStages);
    const current = await prepareEarlyReview(deps, exec, stageId);
    if (fingerprint(current) !== fingerprint(approved)) throw Error("W029_APPROVED_STAGE_CHANGED");
    const selectedOpportunityId = approval.selectedOpportunityId;
    const selected = approved.frontierTargets?.find(target => target.opportunityId === selectedOpportunityId);
    if (approved.frontierTargets ? !selected : selectedOpportunityId !== undefined) throw Error("W029_STAGE_APPROVAL_UNAVAILABLE");
    const acceptedTarget = approved.proposedTarget ?? selected;
    return { label: `W029/${stageId}`, content: {
      workflowId: "W029", stageId, approvedStageReview: approved,
      approval: { gateId: approval.gateId, decidedBy: approval.decidedBy,
        ...(selectedOpportunityId === undefined ? {} : { selectedOpportunityId }) },
      ...(stageId === "target_gate" && acceptedTarget ? { acceptedTarget } : {}),
    } };
  };
}

function validateReviewedTarget(approval: z.infer<typeof earlyReviewSnapshot>, receipt: Record<string, unknown>, map: unknown) {
  if (!approval.proposedTarget && !approval.frontierTargets) return undefined;
  const accepted = W029ProposedTarget.safeParse(receipt.acceptedTarget);
  const decision = z.object({
    gateId: z.string().min(1), decidedBy: z.string().min(1), selectedOpportunityId: z.string().optional(),
  }).safeParse(receipt.approval);
  if (!accepted.success || !decision.success) throw Error("W029_APPROVED_STAGE_CHANGED");
  const selected = decision.data.selectedOpportunityId;
  const approved = approval.proposedTarget ?? approval.frontierTargets?.find(target => target.opportunityId === selected);
  const current = approval.proposedTarget ? w029ProposedTarget(map)
    : w029FrontierTargets(map).find(target => target.opportunityId === selected);
  if (!current || !approved || fingerprint(accepted.data) !== fingerprint(current) ||
      fingerprint(accepted.data) !== fingerprint(approved)) throw Error("W029_APPROVED_STAGE_CHANGED");
  return accepted.data;
}

async function priorSkillOutputs(deps: ProblemToPrdGraphDeps, exec: StageExecution): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  const proofs = new Map<string, ApprovedStageSource>();
  for (const stage of W029.stages) {
    if (stage.stageId === exec.stageId) break;
    if (!stage.skills.length && !isEarlyReviewStage(stage.stageId)) continue;
    const row = await deps.outputs.find(exec.lease.orgId, exec.instanceId, stage.stageId, 1);
    if (!row) continue;
    if (stage.skills.length) {
      out[stage.stageId] = row.content.output;
      if (row.content.output != null) proofs.set(stage.stageId, sourceProof(stage.stageId, row));
      continue;
    }
    // Existing completed gates from before stage binding contain no snapshot.
    if (row.content.approvedStageReview === undefined) continue;
    const approval = earlyReviewSnapshot.parse(row.content.approvedStageReview);
    if (approval.instanceId !== exec.instanceId || approval.gateStage !== stage.stageId ||
        JSON.stringify(approval.sources.map(source => source.stageId)) !== JSON.stringify(earlyReviewStages[approval.gateStage].sources) ||
        approval.sources.some(source => {
          const found = proofs.get(source.stageId);
          return !found || fingerprint(source) !== fingerprint(found);
        })) throw Error("W029_APPROVED_STAGE_CHANGED");
    if (stage.stageId === "target_gate") {
      const target = validateReviewedTarget(approval, row.content, out.map);
      if (target) out.acceptedTarget = target;
    }
  }
  return out;
}

function skillWork(deps: ProblemToPrdGraphDeps, stageId: string): StageWork {
  return async (exec) => {
    const prior = await priorSkillOutputs(deps, exec);
    const instance = await deps.instances.find(exec.lease.orgId, exec.instanceId);
    if (!instance) throw new Error(`instance ${exec.instanceId} not found`);
    const pins = exec.pinnedSkills.filter((p) => p.stageId === stageId);
    let output: Record<string, unknown> = {};
    for (const pin of pins) {
      output = await deps.skills.run({
        orgId: exec.lease.orgId,
        instanceId: exec.instanceId,
        agentVersionId: instance.agentVersionId,
        workflowId: "W029",
        stageId,
        skillId: pin.stableId,
        skillVersion: pin.version,
        input: exec.input,
        prior,
      });
    }
    return { label: `W029/${stageId}`, content: { workflowId: "W029", stageId, pinnedSkills: pins.map((p) => `${p.stableId}@${p.version}`), output } };
  };
}

const reviewSourceStages = ["frame", "prioritize", "draft", "revise", "kpi"] as const;

/** One read per stage for the review body, byte digest and source provenance. */
async function prepareReviewMaterial(
  deps: ProblemToPrdGraphDeps,
  exec: Pick<StageExecution, "lease" | "instanceId">,
) {
  const { orgId } = exec.lease;
  const instance = await deps.instances.find(orgId, exec.instanceId);
  if (!instance) throw Error("W029_INSTANCE_MISSING");
  const prior: Record<string, unknown> = {};
  const materialSources = [];
  for (const stageId of reviewSourceStages) {
    const row = await deps.outputs.find(orgId, exec.instanceId, stageId, 1);
    if (!row) continue; // Historical contract allows a missing revise stage.
    prior[stageId] = row.content.output;
    materialSources.push({
      stageId,
      row,
      material: row.content.output,
      pinnedSkills: instance.pinnedSkills.filter(pin => pin.stageId === stageId)
        .map(({ stableId, version }) => ({ stableId, version })),
    });
  }
  const targetGate = await deps.outputs.find(orgId, exec.instanceId, "target_gate", 1);
  const targetReview = targetGate?.content.approvedStageReview;
  let acceptedTarget: ReturnType<typeof validateReviewedTarget>;
  if (targetGate && targetReview !== undefined) {
    const approval = earlyReviewSnapshot.parse(targetReview);
    if (approval.proposedTarget || approval.frontierTargets) {
      const map = await deps.outputs.find(orgId, exec.instanceId, "map", 1);
      if (!map || map.content.output == null || approval.instanceId !== exec.instanceId ||
          approval.gateStage !== "target_gate" || approval.sources.length !== 1 ||
          fingerprint(approval.sources[0]) !== fingerprint(sourceProof("map", map))) {
        throw Error("W029_APPROVED_STAGE_CHANGED");
      }
      acceptedTarget = validateReviewedTarget(approval, targetGate.content, map.content.output);
      materialSources.push({
        stageId: "map", row: map, material: map.content.output,
        pinnedSkills: instance.pinnedSkills.filter(pin => pin.stageId === "map")
          .map(({ stableId, version }) => ({ stableId, version })),
      }, { stageId: "target_gate", row: targetGate, material: targetGate.content, pinnedSkills: [] });
    }
  }
  const selection = selectPrdStage(prior);
  const prd = assemblePrdArtifact(prdStageOutputsFrom(prior));
  const parts = prdPublicationParts({ instanceId: exec.instanceId, initiatorUserId: instance.initiatorUserId, prd });
  const sources = materialSources.map(({ stageId, row, material, pinnedSkills }) => ({
    stageId, outputId: row.outputId, outputDigest: fingerprint(material), pinnedSkills,
  }));
  const snapshot = PrdApprovalSnapshot.parse({
    kind: "w029-prd-review", documentId: exec.instanceId, reviewVersion: fingerprint({ prd, sources }),
    prdDigest: prd.digest, contentHash: versionContentHash(Object.values(parts).map(computeContentHash)), sources,
  });
  return { snapshot, selection, prd, parts, materialSources, acceptedTarget };
}

function prdReviewWork(deps: ProblemToPrdGraphDeps): StageWork {
  return async exec => {
    const { snapshot } = await prepareReviewMaterial(deps, exec);
    const approved = PrdApprovalSnapshot.parse(exec.approval?.effectPreview?.payloadPreview.contentApproval);
    if (fingerprint(snapshot) !== fingerprint(approved)) throw Error("W029_APPROVED_CONTENT_CHANGED");
    return { label: "W029/prd_gate", content: {
      workflowId: "W029", stageId: "prd_gate", approvedContent: approved, approval: exec.approval,
    } };
  };
}

function plainWork(stageId: string): StageWork {
  return async () => ({ label: `W029/${stageId}`, content: { workflowId: "W029", stageId } });
}

function effectWork(deps: ProblemToPrdGraphDeps, stageId: "persist" | "notify"): StageWork {
  return async (exec) => {
    const orgId = exec.lease.orgId;
    const instance = await deps.instances.find(orgId, exec.instanceId);
    if (!instance) throw new Error(`instance ${exec.instanceId} not found`);
    const base = {
      orgId,
      instanceId: exec.instanceId,
      stageId,
      workflowKey: W029.key,
      sideEffect: "write" as const,
      initiatorUserId: instance.initiatorUserId,
      agentId: instance.agentId,
      agentVersionId: instance.agentVersionId,
      approvalRequestId: exec.approval?.gateId ?? null,
    };
    if (stageId === "persist") {
      const reviewed = await deps.outputs.find(orgId, exec.instanceId, "prd_gate", 1);
      const approved = PrdApprovalSnapshot.parse(reviewed?.content.approvedContent);
      const material = await prepareReviewMaterial(deps, exec);
      if (fingerprint(material.snapshot) !== fingerprint(approved)) throw Error("W029_APPROVED_CONTENT_CHANGED");
      const { selection, prd } = material;
      const sources = material.materialSources.map(({ stageId, row, material, pinnedSkills }) => ({
        stageId, attempt: row.attempt, outputId: row.outputId,
        serializedOutputDigest: createHash("sha256").update(JSON.stringify(material)).digest("hex"),
        pinnedSkills,
      }));
      const prdSelection = {
        sourceStage: selection.sourceStage,
        draftFallback: selection.draftFallback,
        pinnedSkills: instance.pinnedSkills.filter(p => p.stageId === selection.sourceStage)
          .map(p => ({ stableId: p.stableId, version: p.version })),
        sources,
        semanticSupportVerified: false,
      };
      const out = await deps.effects().execute(
        exec.lease,
        { ...base, approvalRequestId: (reviewed?.content.approval as {gateId?:string}|undefined)?.gateId ?? null, effectKey: `prd-${prd.digest}`, capabilityCategory: "artifact.write", fingerprint: prd.digest, args: { prd } },
        async (args) => deps.publishArtifact({ orgId, instanceId: exec.instanceId, initiatorUserId: instance.initiatorUserId, prd: args.prd as Record<string, unknown> }),
      );
      if(out.result.file && PrdFileReceipt.parse(out.result.file).contentHash!==approved.contentHash)throw Error("W029_MATERIALIZED_CONTENT_MISMATCH");
      return { label: "W029/persist", content: { workflowId: "W029", stageId, prd, prdSelection, approvedContent:approved, approval:reviewed?.content.approval, artifactRef: out.result.artifactRef,
        ...(out.result.file ? { file: out.result.file } : {}) } };
    }
    const persisted = await deps.outputs.find(orgId, exec.instanceId, "persist", 1);
    const artifactRef = persisted?.content.artifactRef;
    // persist 已成功才会到 notify；读不到工件引用是不变量被破坏，失败而不是发一条空引用的通知。
    if (typeof artifactRef !== "string" || artifactRef === "") {
      throw new Error(`W029 notify: persist output of instance ${exec.instanceId} has no artifactRef`);
    }
    const out = await deps.effects().execute(
      exec.lease,
      { ...base, effectKey: `notify-${artifactRef}`, capabilityCategory: "notify.inapp", fingerprint: artifactRef, args: { artifactRef } },
      async () => deps.notify({ orgId, instanceId: exec.instanceId, userId: instance.initiatorUserId, artifactRef }),
    );
    return { label: "W029/notify", content: { workflowId: "W029", stageId, notificationId: out.result.notificationId } };
  };
}

export function problemToPrdGraph(deps: ProblemToPrdGraphDeps): LinearWorkflowGraph {
  return {
    graphRef: graphRefOf(W029),
    stages: W029.stages.map((s) => ({
      stageId: s.stageId,
      ...(isEarlyReviewStage(s.stageId) ? {
        bindGatePreview: true,
        gatePreview: async (exec: Omit<StageExecution, "approval">) => {
          const stageId = s.stageId as EarlyReviewStage;
          const reviewedStages = await prepareEarlyReview(deps, exec, stageId);
          const summary = reviewedStages.proposedTarget
            ? `接受此机会：${reviewedStages.proposedTarget.statement}`
            : reviewedStages.frontierTargets ? "从候选机会中选择一个目标" : earlyReviewStages[stageId].summary;
          return {
            capabilityCategory: "workflow.gate", targetSystem: "workflow", summary,
            payloadPreview: { stageId, reviewedStages,
              ...(reviewedStages.frontierTargets ? { frontierChoices: reviewedStages.frontierTargets.map(
                ({ opportunityId, statement }) => ({ opportunityId, statement }),
              ) } : {}),
            },
          };
        },
      } : {}),
      ...(s.stageId === "prd_gate" ? {
        bindGatePreview: true,
        gatePreview: async (exec: Omit<StageExecution, "approval">) => {
          const { snapshot, parts, acceptedTarget } = await prepareReviewMaterial(deps, exec);
          return {
            capabilityCategory: "artifact.write", targetSystem: "artifact", summary: "批准此修订PRD的冻结内容；变更需重新审批",
            payloadPreview: { stageId: "prd_gate", contentApproval: snapshot, body: parts["content.md"]!.toString(),
              ...(acceptedTarget ? { acceptedTarget } : {}), },
          };
        },
      } : {}),
      work:
        s.stageId === "persist" || s.stageId === "notify"
          ? effectWork(deps, s.stageId)
          : s.stageId === "prd_gate" ? prdReviewWork(deps) : isEarlyReviewStage(s.stageId) ? earlyReviewWork(deps, s.stageId) : s.skills.length > 0
            ? skillWork(deps, s.stageId)
            : plainWork(s.stageId),
    })),
  };
}
