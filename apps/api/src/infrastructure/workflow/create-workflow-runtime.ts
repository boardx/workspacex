import { resolveSyntheticTrialActor } from "../../application/skill/synthetic-trial-project";
import { toOrgId } from "../../domain/org-id";
import {prdQuestionRevisionDefinition} from '../../domain/work-content/prd-question-revision-definition';
import {controlledSprintDefinition} from '../../domain/work-content/controlled-sprint-definition';
import type { readW030CarryoverPressure } from "../../application/work-content/read-w030-carryover-pressure";
import {controlledSprintGraph} from './controlled-sprint-graph';
import {assertSprintProject} from '../work-content/pg-sprint-project-access';
import {prdRevisionDefinition} from "../../domain/work-content/prd-revision-definition";
import {prdRevisionGraph} from "./prd-revision-graph";
import { researchPublicationDefinition, researchInputDefinition } from "../../domain/work-content/research-publication-definition";
import { publishResearchBrief } from "../../application/work-content/research-brief-publication";
import type { MaterializeDeps } from "../../application/artifact/materialize-artifact";
/**
 * WF03 —— Workflow 运行时的生产合成：PG 端口 + 代码图注册表（含演示 Workflow）+ 唯一 checkpointer 工厂。
 * CT06：给了 `content`（Skill 执行器 + 通知中心）时，W029 的占位图换成真正接线的 Problem-to-PRD 图
 * （Skill 阶段执行、PRD 经 effect-gateway `artifact.write` 发布、`notify.inapp` 通知发起人）。
 */
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import type pg from "pg";
import type { DatabasePort } from "../../application/ports/database.port";
import { ComposedEffectPermissionRecheck } from "../../application/workflow/effect-permission-recheck";
import { EffectGateway, type EffectReconcilePort } from "../../application/workflow/effect-gateway";
import type { NotificationPublisher } from "../../application/notifications/notification-center";
import type { ContentSkillRunnerPort } from "../../application/work-content/content-skill-runner";
import { prdPublishedNotifier, publishPrdArtifact } from "../../application/work-content/prd-publication";
import {
  LeadWriteBackService,
  type InAppNotifyPort,
  type LeadApproverEligibilityPort,
  type TenantCrmPort,
} from "../../application/work-content/lead-write-back";
import type { RunHooks, RunInstanceDeps } from "../../application/workflow/run-instance";
import type { SkillVersionResolverPort } from "../../application/workflow/workflow-ports";
import { WorkflowRuntimeService } from "../../application/workflow/workflow-runtime-service";
import type { WorkflowDefinitionVersionInput } from "@repo/contracts/workflow-runtime";
import { PRODUCT_LINE_WORKFLOWS, toRuntimeDefinition, problemToPrdTriggerV2Definition } from "../../domain/work-content/product-workflow-definitions";
import { RESEARCH_WORKFLOW_DEFINITIONS } from "../../domain/work-content/definitions";
import { toResearchRuntimeDefinition } from "../../domain/work-content/workflow-definition";
import { toLinearGraph } from "./work-content-graphs";
import { DEMO_APPROVAL_WORKFLOW_DEFINITION, demoApprovalWorkflowGraph } from "./demo-approval-workflow-graph";
import { DEMO_WORKFLOW_DEFINITION, demoWorkflowGraph } from "./demo-workflow-graph";
import { PgEffectCapabilityAuthority } from "./pg-effect-capability-authority";
import { productWorkflowGraphs } from "./product-workflow-graphs";
import { discoveryExecutionDefinition } from "../../domain/work-content/discovery-execution-definition";
import { discoveryExecutionGraph, type DiscoveryExecutionDeps } from "./discovery-execution-graph";
import { publishDiscovery } from "../../application/work-content/discovery-publication";
import { researchToBriefGraph } from "./research-to-brief-graph";
import { problemToPrdGraph } from "./problem-to-prd-graph";
import { PgWorkflowAccess } from "./pg-workflow-access";
import { PgWorkflowDefinitionRepository } from "./pg-workflow-definition-repository";
import { PgWorkflowExpiredLeaseScanner } from "./pg-workflow-expired-lease-scanner";
import { PgWorkflowEventStore, PgWorkflowStageOutputStore } from "./pg-workflow-event-store";
import { PgWorkflowInstanceRepository } from "./pg-workflow-instance-repository";
import { PgWorkflowLeaseStore } from "./pg-workflow-lease-store";
import { PgWorkflowReceiptStore } from "./pg-workflow-receipt-store";
import { PgWorkflowTriggerStore } from "./pg-workflow-trigger-store";
import { createWorkflowCheckpointerFactory } from "./workflow-checkpointer-factory";
import {
  GUIDED_RESEARCH_GRAPH_NODE_IDS,
  GUIDED_RESEARCH_GRAPH_REF,
} from "../../application/research/guided-research-workflow-graph";
import {
  LangGraphWorkflowDriver,
  WorkflowGraphRegistry,
  type CommandWorkflowGraph,
  type LinearWorkflowGraph,
} from "./workflow-graph-registry";

/**
 * Skill 版本解析：按 stableId 发布的 Skill 目录属于 work-skill-meta 束（尚未落库）。在它落地前，
 * 任何引用 Skill 的 Definition 在 start 时都诚实地得到 skill_version_unresolved（E5），不编造版本。
 */
export const UNRESOLVED_SKILL_VERSIONS: SkillVersionResolverPort = { resolve: async () => null };

/**
 * 代码自带的 Definition 元数据（与 `defaultWorkflowGraphs()` 的图一一对应）：演示 `demo-brief:1` / `demo-approval:1`
 * 、产品线 W027–W032 / W002（CT05）与研究线 W001/W006/W009/W057/W060（CT02）。
 * 销售线 W011–W016/W018 的定义在代码里，但每条都要写 CRM / 发外部邮件，生产未接 CRM（CT09 产品决定），
 * 故不作内置发布——占位图会把「写回 CRM」伪装成成功（`crm-not-configured-unreachable.test.ts` 钉住）。由 `publishBuiltInWorkflowDefinitions` 经 UC-WR-1 发布校验导入组织。
 */
export function builtInWorkflowDefinitions(): WorkflowDefinitionVersionInput[] {
  return [
    structuredClone(DEMO_WORKFLOW_DEFINITION) as WorkflowDefinitionVersionInput,
    structuredClone(DEMO_APPROVAL_WORKFLOW_DEFINITION) as WorkflowDefinitionVersionInput,
    ...PRODUCT_LINE_WORKFLOWS.map(toRuntimeDefinition),
    problemToPrdTriggerV2Definition(),
    discoveryExecutionDefinition(),
    ...RESEARCH_WORKFLOW_DEFINITIONS.map(toResearchRuntimeDefinition),
    researchPublicationDefinition(),
    researchInputDefinition(),
  ];
}

export function defaultWorkflowGraphs(): LinearWorkflowGraph[] {
  return [
    demoWorkflowGraph(),
    demoApprovalWorkflowGraph(),
    ...productWorkflowGraphs(),
    {graphRef:"prd-to-sprint:2",stages:controlledSprintDefinition().stages.map(s=>({stageId:s.stageId,work:async()=>{throw Error("CONTROLLED_SPRINT_NOT_CONFIGURED");}}))},
    {graphRef:"problem-to-prd:4",stages:prdQuestionRevisionDefinition().stages.map(s=>({stageId:s.stageId,work:async()=>{throw Error("PRD_QUESTION_REVISION_NOT_CONFIGURED");}}))},
    {graphRef:"problem-to-prd:3",stages:prdRevisionDefinition().stages.map(s=>({stageId:s.stageId,work:async()=>{throw Error("PRD_REVISION_NOT_CONFIGURED");}}))},
    discoveryExecutionGraph(),
    { ...productWorkflowGraphs().find((graph) => graph.graphRef === "problem-to-prd:1")!, graphRef: "problem-to-prd:2" },
    ...RESEARCH_WORKFLOW_DEFINITIONS.map(toLinearGraph),
    { graphRef: "research-to-brief:2", stages: researchPublicationDefinition().stages.map(stage => ({ stageId: stage.stageId,
      work: async () => { throw new Error("W001_PUBLICATION_NOT_CONFIGURED"); } })) },
    { graphRef: "research-to-brief:3", stages: researchInputDefinition().stages.map(stage => ({ stageId: stage.stageId,
      work: async () => { throw new Error("W001_PUBLICATION_NOT_CONFIGURED"); } })) },
  ];
}

/** WF07：迁入通用运行时的命令驱动图（引导式研究 = `guided-research:1`）。 */
export function defaultCommandWorkflowGraphs(): CommandWorkflowGraph[] {
  return [{ graphRef: GUIDED_RESEARCH_GRAPH_REF, nodeIds: GUIDED_RESEARCH_GRAPH_NODE_IDS }];
}

export interface WorkflowRuntimeOptions {
  graphs?: LinearWorkflowGraph[];
  skills?: SkillVersionResolverPort;
  holder?: string;
  leaseTtlMs?: number;
  replayWindow?: number;
  hooks?: RunHooks;
  onRunError?(instanceId: string, error: unknown): void;
  onStageFailure?: RunInstanceDeps["onStageFailure"];
  /** 生产入口的过期 lease 扫描间隔；默认 leaseTtlMs/2；0 关闭。 */
  takeoverIntervalMs?: number;
  /** WF04：按能力分类注册的只读对账实现（E1）；未注册的分类崩溃恢复时一律 unresolved。 */
  effectReconcilers?: Record<string, EffectReconcilePort>;
  /** CT06：内容线执行接线（缺省 = 只注册 CT05 的占位图，Skill 不执行、不发布）。 */
  content?: { skills: ContentSkillRunnerPort; notifications: NotificationPublisher; materialization?: MaterializeDeps };
  /** Internal controlled Sprint evidence is available only when the host supplies its synthetic policy and ports. */
  carryoverPressure?: Parameters<typeof readW030CarryoverPressure>[0];
  discoveryAdapters?: DiscoveryExecutionDeps["adapters"];
  /**
   * CT09：W011「线索到合格」写回段的租户侧端口（租户 CRM / 站内通知 / 审批人资格）。给了才合成
   * `leadWriteBack`，并把 `crm.write` 的只读对账注册进网关（runInstance 通用恢复路径同样可用）。
   */
  leadWriteBack?: { crm: TenantCrmPort; notify: InAppNotifyPort; eligibility: LeadApproverEligibilityPort };
}

/** CT09：W011 写回的只读对账（writeKey = `instanceId/effectKey`，与 LeadWriteBackService 同一约定）。 */
function leadWriteBackReconcilers(p: NonNullable<WorkflowRuntimeOptions["leadWriteBack"]>): Record<string, EffectReconcilePort> {
  return {
    "crm.write": { reconcile: (i) => p.crm.hasWrite(i.orgId, `${i.instanceId}/${i.effectKey}`) },
    "notify.inapp": { reconcile: (i) => p.notify.hasSent(i.orgId, i.instanceId) },
  };
}

/** 按能力分类分派对账实现；未注册的分类视为「查不到结论」（E1 → unresolved）。 */
class DispatchingEffectReconciler implements EffectReconcilePort {
  constructor(private readonly byCategory: Record<string, EffectReconcilePort>) {}
  reconcile(input: Parameters<EffectReconcilePort["reconcile"]>[0]): ReturnType<EffectReconcilePort["reconcile"]> {
    const impl = this.byCategory[input.capabilityCategory];
    return impl ? impl.reconcile(input) : Promise.resolve(null);
  }
}

export function createWorkflowRuntime(db: DatabasePort, pool: pg.Pool, opts: WorkflowRuntimeOptions = {}) {
  const access = new PgWorkflowAccess(db);
  const receipts = new PgWorkflowReceiptStore(db);
  const leases = new PgWorkflowLeaseStore(db);
  const events = new PgWorkflowEventStore(db);
  const instances = new PgWorkflowInstanceRepository(db);
  const outputs = new PgWorkflowStageOutputStore(db);
  let graphs = opts.graphs ?? defaultWorkflowGraphs();
  if (opts.content) {
    const discovery = discoveryExecutionGraph({ skills: opts.content.skills, outputs, instances,
      effects: () => effectGateway, adapters: {
        ...(opts.content.materialization ? { publish: args => publishDiscovery(opts.content!.materialization!, args) } : {}),
        ...opts.discoveryAdapters,
      } });
    graphs = [...graphs.filter(g => g.graphRef !== discovery.graphRef), discovery];
    const prd = problemToPrdGraph({
      skills: opts.content.skills,
      outputs,
      instances,
      effects: () => effectGateway,
      publishArtifact: args => {
        if (!opts.content?.materialization) throw new Error("W029_FILE_STORAGE_NOT_CONFIGURED");
        return publishPrdArtifact(opts.content.materialization, args);
      },
      notify: prdPublishedNotifier(opts.content.notifications),
    });
    graphs = [...graphs.filter((g) => g.graphRef !== prd.graphRef && g.graphRef !== "problem-to-prd:2"), prd, { ...prd, graphRef: "problem-to-prd:2" }];
    if(opts.content.materialization){const sprint=controlledSprintGraph({instances,outputs,files:opts.content.materialization,effects:()=>effectGateway,get:(org,user,id)=>service.get(org,user,id),assertProject:(org,user,project,write)=>assertSprintProject(db,org,user,project,write),carryoverPressure:opts.carryoverPressure});graphs=[...graphs.filter(g=>g.graphRef!==sprint.graphRef),sprint];}
    if(opts.content.materialization){const revision=prdRevisionGraph({instances,outputs,files:opts.content.materialization,effects:()=>effectGateway,get:(org,user,id)=>service.get(org,user,id)},true);graphs=[...graphs.filter(g=>g.graphRef!==revision.graphRef),revision];}
    if(opts.content.materialization){const revision=prdRevisionGraph({instances,outputs,files:opts.content.materialization,effects:()=>effectGateway,get:(org,user,id)=>service.get(org,user,id)});graphs=[...graphs.filter(g=>g.graphRef!==revision.graphRef),revision];}
    const research = researchToBriefGraph({ skills: opts.content.skills, outputs, instances });
    graphs = [...graphs.filter((g) => g.graphRef !== research.graphRef), research];
    const publication = researchToBriefGraph({ skills: opts.content.skills, outputs, instances,
      ...(opts.content.materialization ? { effects: () => effectGateway,
        publishArtifact: async (args) => ({ ...await publishResearchBrief(opts.content!.materialization!, args) }) } : {}),
    }, 2);
    graphs = [...graphs.filter((g) => g.graphRef !== publication.graphRef), publication];
    const withInput = researchToBriefGraph({ skills: opts.content.skills, outputs, instances,
      ...(opts.content.materialization ? { effects: () => effectGateway,
        publishArtifact: async (args) => ({ ...await publishResearchBrief(opts.content!.materialization!, args) }) } : {}),
    }, 3);
    graphs = [...graphs.filter((g) => g.graphRef !== withInput.graphRef), withInput];
  }
  const registry = new WorkflowGraphRegistry(graphs, defaultCommandWorkflowGraphs());
  const capability = new PgEffectCapabilityAuthority(db);
  const reconcilers: Record<string, EffectReconcilePort> = {
    ...(opts.leadWriteBack ? leadWriteBackReconcilers(opts.leadWriteBack) : {}),
    ...(opts.effectReconcilers ?? {}),
  };
  const effectGateway = new EffectGateway({
    leases,
    receipts,
    events,
    instances,
    permission: new ComposedEffectPermissionRecheck(access, capability),
    reconcile: Object.keys(reconcilers).length > 0 ? new DispatchingEffectReconciler(reconcilers) : undefined,
  });
  const leadWriteBack = opts.leadWriteBack
    ? new LeadWriteBackService({ gateway: effectGateway, capability, events, leases, instances, ...opts.leadWriteBack })
    : null;
  const definitions = new PgWorkflowDefinitionRepository(db);
  const service = new WorkflowRuntimeService({
    definitions,
    catalog: definitions,
    queries: events,
    graphs: registry,
    instances,
    skills: opts.skills ?? UNRESOLVED_SKILL_VERSIONS,
    receipts,
    leases,
    events,
    outputs,
    access,
    contentFiles: opts.content?.materialization,
    ...(opts.carryoverPressure?.policy ? { syntheticCarryoverProject: async (orgId: string, userId: string) =>
      (await resolveSyntheticTrialActor(opts.carryoverPressure?.policy, { orgId: toOrgId(orgId), userId }))?.projectId ?? null } : {}),
    assertSprintProject:(org,user,project,write)=>assertSprintProject(db,org,user,project,write),
    expiredLeases: new PgWorkflowExpiredLeaseScanner(db),
    driver: new LangGraphWorkflowDriver(registry, createWorkflowCheckpointerFactory(pool)),
    triggers: new PgWorkflowTriggerStore(db),
    newId: () => randomUUID(),
    holder: opts.holder ?? `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`,
    leaseTtlMs: opts.leaseTtlMs ?? 60_000,
    replayWindow: opts.replayWindow ?? 1000,
    hooks: opts.hooks,
    onRunError: opts.onRunError,
    onStageFailure: opts.onStageFailure,
    // WF04（review #2）：runInstance 崩溃恢复路径靠这个字段接住 EffectInFlightError 并 reconcile()——
    // 不再是只有单测直接 `new EffectGateway(...)` 才会调用到的孤立代码。
    effectGateway,
  });
  return { service, registry, effectGateway, leadWriteBack, leases };
}

/**
 * 生产入口：独立的 checkpoint 连接池（全部 graphRef 共用，I-9「共享连接池」），关停时先等后台推进结束再关池。
 * 返回的 service 带 `onModuleDestroy`，由 Nest 生命周期调用。
 */
export function createProductionWorkflowRuntime(db: DatabasePort, poolFactory: () => pg.Pool, opts: WorkflowRuntimeOptions = {}) {
  const pool = poolFactory();
  const { service } = createWorkflowRuntime(db, pool, opts);
  const every = opts.takeoverIntervalMs ?? Math.floor((opts.leaseTtlMs ?? 60_000) / 2);
  let scanning = false;
  const timer = every > 0
    ? setInterval(() => {
        if (scanning) return;
        scanning = true;
        service.takeOverExpired()
          .catch((e: unknown) => opts.onRunError?.("(expired-lease-scan)", e))
          .finally(() => { scanning = false; });
      }, every)
    : null;
  timer?.unref();
  return Object.assign(service, {
    async onModuleDestroy() {
      if (timer) clearInterval(timer);
      await service.drain();
      await pool.end();
    },
  });
}
