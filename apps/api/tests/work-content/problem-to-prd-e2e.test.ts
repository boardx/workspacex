/**
 * problem-to-prd-e2e.test.ts —— Phase 20 CT06（`05-content-lines.md` R3 步骤 6 / R4 E3；契约束 `work-content`
 * coverage V4、usecases「白名单外发起」、UC-WC-3、UC-WC-I5）。
 *
 * 全程走生产合成：`createApp()`（kernel.module）+ 真实 HTTP 路由 + 真实 PostgreSQL + LangGraph PostgresSaver。
 * 唯一的替身是模型：`KERNEL_MODEL_BASE_URL` 指向本文件起的 OpenAI 兼容回环服务（UC-WC-I5「回环模型」）。
 * - Skill 目录经真实 starter-pack 导入（`POST /admin/skills/starter-pack-imports`，work-product 1.0.0），
 *   start 时由生产 `PgSkillCatalogVersionResolver` 解析固定版本；
 * - D003 经 `POST /workflows/:key/instances` 发起 W029：S064 → S065 → S068 → S067 → S162 → S067（修订），
 *   G1–G4 经 approve 路由逐个批准后 persist 经 effect-gateway（artifact.write）发布 PRD 工件（恰好一次），
 *   notify.inapp 给发起人发站内通知；`GET /workflow-instances/:id/output` 返回过契约校验的 PrdArtifact。
 * - D011 经同一 start 路由发起 W030：HTTP 403 `workflow_not_allowed` + `allowlistHint{handoffCandidates:["D003"]}`，
 *   不创建实例、不改走其它 Workflow；D011 发起其白名单内的 W029 照常 201。
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrdArtifact, WorkflowNotAllowedErrorBody, operations as wc } from "@repo/contracts/work-content";
import { WorkflowInstanceProjection, workflowRuntime as C } from "@repo/contracts/workflow-runtime";
import { publishDefinitionVersion } from "../../src/application/workflow/publish-definition-version";
import { officialRoleWorkflowAllowlists } from "../../src/domain/agent/official-role-packs";
import { PRODUCT_LINE_WORKFLOWS, toRuntimeDefinition, problemToPrdTriggerV2Definition } from "../../src/domain/work-content/product-workflow-definitions";
import { defaultWorkflowGraphs } from "../../src/infrastructure/workflow/create-workflow-runtime";
import { PgSkillCatalogVersionResolver } from "../../src/infrastructure/workflow/pg-skill-catalog-version-resolver";
import { PgWorkflowDefinitionRepository } from "../../src/infrastructure/workflow/pg-workflow-definition-repository";
import { WorkflowGraphRegistry } from "../../src/infrastructure/workflow/workflow-graph-registry";
import { closeAppDeterministically } from "../support/close-app";
import { addProjectMember, asApp, asOwner, resetOrgs } from "../support/db";
import { WF03_ADMIN, seedWorkflowOrg, waitFor } from "../workflow/wf03-fixtures";
import { as, startWorkflowApp, type Wf03App } from "../workflow/wf03-http";
import { setCapabilityGrant } from "../workflow/wf04-fixtures";

const ORG = "org-ct06-prd";
const PM = "u-ct06-pm";
const PEER = "u-ct06-peer";
const D003_AGENT = "agent-ct06-d003";
const D011_AGENT = "agent-ct06-d011";
const LOOPBACK_PROVIDER = "ct06-loopback";

let seq = 0;
const rid = () => `req-ct06-${Date.now()}-${++seq}`;
const W029 = PRODUCT_LINE_WORKFLOWS.find((w) => w.workflowId === "W029")!;
const W030 = PRODUCT_LINE_WORKFLOWS.find((w) => w.workflowId === "W030")!;
const ROLES = officialRoleWorkflowAllowlists();
const startPath = (key: string) => C.startInstance.path.replace(":key", key);
const instancePath = (id: string) => C.getInstance.path.replace(":instanceId", id);
const outputPath = (id: string) => wc.getInstanceOutput.path.replace(":instanceId", id);

/** 回环模型：按请求里点名的 Skill 给出确定性的结构化产出，并记录每次调用（含所见的前序产出）。 */
interface LoopbackCall { stageId: string; skill: string; input: Record<string, any>; prior: Record<string, any> }
const modelCalls: LoopbackCall[] = [];
function loopbackOutput(call: LoopbackCall): Record<string, unknown> {
  const problem = String(call.input.rawInput ?? call.input.problem ?? "");
  switch (call.skill.split("@")[0]) {
    case "S064":
      return { problemStatement: `新用户在首次导入时流失：${problem}`, evidenceRefs: ["kb:survey-2026-q3#12", "ticket:4411"], confidence: "medium" };
    case "S065":
      return { opportunities: [{ id: "OPP-1", text: "一键导入模板" }], solutionIds: ["SOL-1", "SOL-2"] };
    case "S068":
      return { ranking: [{ id: "REQ-1", priority: "must" }, { id: "REQ-2", priority: "should" }] };
    case "S067": {
      const frame = call.prior.frame as { problemStatement: string };
      const revised = call.stageId === "revise";
      return {
        title: `PRD：${frame.problemStatement.slice(0, 12)}${revised ? "（修订）" : ""}`,
        requirements: [
          { id: "REQ-1", text: "提供三种导入模板" },
          { id: "REQ-2", text: revised ? "导入失败时给出可操作的修复提示（绑定 KPI-1）" : "导入失败时给出修复提示" },
        ],
      };
    }
    case "S162":
      return { kpis: [{ name: "KPI-1 首次导入成功率", definition: "7 天内完成首次导入的新用户 / 新注册用户" }] };
    default:
      throw new Error(`unexpected skill ${call.skill}`);
  }
}

/**
 * 非本文件 Workflow 阶段的请求（例如同进程 `KgExtractionWorker` 的抽取/过滤调用：它按生产合成读同一组
 * `KERNEL_MODEL_*`，会从共享库的抽取队列里取到别的测试文件留下的消息）不是 Skill 回环输入。
 * 它们合法但与本文件断言无关：记下来、回 400 明确标注，绝不在 handler 里抛（抛在 'end' 回调里会变成
 * 进程级未捕获异常，打挂整个 vitest 分片）。
 */
const strayRequests: { reason: string; lastUserContent: string }[] = [];
const STRAY_MARKER = "ct06-loopback: not a workflow stage request";

function parseStageCall(raw: string): { model: string; call: LoopbackCall } | { stray: string; lastUserContent: string } {
  let body: { model?: unknown; messages?: { role: string; content: unknown }[] };
  try { body = JSON.parse(raw); } catch { return { stray: "body is not JSON", lastUserContent: raw.slice(0, 200) }; }
  const last = Array.isArray(body.messages) ? body.messages.at(-1) : undefined;
  const content = typeof last?.content === "string" ? last.content : "";
  let user: Partial<LoopbackCall>;
  try { user = JSON.parse(content); } catch { return { stray: "last message is not loopback JSON", lastUserContent: content.slice(0, 200) }; }
  if (typeof user?.stageId !== "string" || typeof user.skill !== "string") return { stray: "missing stageId/skill", lastUserContent: content.slice(0, 200) };
  return { model: String(body.model ?? ""), call: { stageId: user.stageId, skill: user.skill, input: user.input ?? {}, prior: user.prior ?? {} } };
}

function startLoopbackModel(): Promise<Server> {
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      try {
        const parsed = parseStageCall(raw);
        if ("stray" in parsed) {
          strayRequests.push({ reason: parsed.stray, lastUserContent: parsed.lastUserContent });
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: { type: "invalid_request_error", message: `${STRAY_MARKER} (${parsed.stray})` } }));
          return;
        }
        modelCalls.push(parsed.call);
        const content = "```json\n" + JSON.stringify(loopbackOutput(parsed.call)) + "\n```";
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: randomUUID(), object: "chat.completion", model: parsed.model, choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }] }));
      } catch (err) {
        // loopbackOutput 遇到未知 Skill 等：以 500 回给调用方（阶段会失败、断言会红），不打挂进程。
        strayRequests.push({ reason: `handler error: ${(err as Error).message}`, lastUserContent: raw.slice(0, 200) });
        if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { type: "server_error", message: `${STRAY_MARKER} (${(err as Error).message})` } }));
      }
    });
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(server)));
}

describe("CT06 · 产品线端到端（生产合成 + HTTP）：问题到 PRD（W029）与白名单外发起（W030）", () => {
  let e: Wf03App;
  let model: Server;
  const pm = () => as(e, PM, ORG);

  beforeAll(async () => {
    model = await startLoopbackModel();
    e = await startWorkflowApp({
      KERNEL_MODEL_PROVIDER: LOOPBACK_PROVIDER,
      KERNEL_MODEL_BASE_URL: `http://127.0.0.1:${(model.address() as AddressInfo).port}`,
      KERNEL_MODEL_API_KEY: "ct06-loopback-key",
      SKILL_STARTER_PACK_ROOT: resolve(__dirname, "../../../../skills/starter-packs"),
    });
    await resetOrgs(ORG);
    await seedWorkflowOrg(ORG, [{ userId: PM }, { userId: PEER }], "agent-ct06-plain");
    // @global-scope-fixture table:credit_wallets: funds the isolated workflow initiator.
    await asOwner(client => client.query(
      "INSERT INTO credit_wallets(owner_type, owner_id, balance) VALUES ('user', $1, 20000) ON CONFLICT (owner_type, owner_id) DO UPDATE SET balance = EXCLUDED.balance",
      [PM],
    ));
    // D003 / D011：已发布版本冻结各自官方角色的 workflowAllowlist（官方角色包同一份种子），模型指向回环 provider。
    for (const [agentId, role] of [[D003_AGENT, "D003"], [D011_AGENT, "D011"]] as const) {
      await asApp(ORG, async (c) => {
        await c.query(
          `INSERT INTO agents (id,org_id,stable_name,name,status,creator_id,created_at,updated_at)
           VALUES ($1,$2,$1,$1,'enabled',$3,now(),now())`,
          [agentId, ORG, WF03_ADMIN],
        );
        await c.query(
          `INSERT INTO agent_versions
            (id,org_id,agent_id,semantic_label,instruction_digest,instructions,skill_version_ids,
             model_provider,model_id,tool_policy,creator_id,created_at,published_at,catalog_source,workflow_allowlist)
           VALUES ($1,$2,$3,'v1',$4,'角色','{}'::text[],$5,'loopback-1','[]'::jsonb,$6,now(),now(),'official',$7)`,
          [`${agentId}-v1`, ORG, agentId, "d".repeat(64), LOOPBACK_PROVIDER, WF03_ADMIN, [...ROLES[role]!]],
        );
        await c.query("UPDATE agents SET published_version_id=$1 WHERE id=$2 AND org_id=$3", [`${agentId}-v1`, agentId, ORG]);
      });
    }
    for (const cat of ["artifact.write", "notify.inapp"]) await setCapabilityGrant(ORG, cat, { sideEffectCap: "write" });

    // Skill 目录：真实 starter-pack 导入（UC-WC-I2），不手写目录行。
    const imported = await as(e, WF03_ADMIN, ORG).post("/admin/skills/starter-pack-imports", { packId: "work-product", packVersion: "1.0.0", idempotencyKey: randomUUID() });
    expect(imported.status).toBe(201);

    const deps = {
      definitions: new PgWorkflowDefinitionRepository(e.db),
      graphs: new WorkflowGraphRegistry(defaultWorkflowGraphs()),
      skills: new PgSkillCatalogVersionResolver(e.db),
      clock: { nowIso: () => new Date().toISOString() },
    };
    for (const def of [W029, W030]) {
      await asOwner((c) => c.query("INSERT INTO workflow_definitions (org_id, key) VALUES ($1, $2) ON CONFLICT DO NOTHING", [ORG, def.key]));
      await publishDefinitionVersion(deps, { orgId: ORG, actor: { userId: WF03_ADMIN, orgRole: "admin" }, pathKey: def.key, body: toRuntimeDefinition(def) });
    }
    await publishDefinitionVersion(deps, { orgId: ORG, actor: { userId: WF03_ADMIN, orgRole: "admin" }, pathKey: W029.key, body: problemToPrdTriggerV2Definition() });
  }, 180_000);

  afterAll(async () => {
    await resetOrgs(ORG);
    await closeAppDeterministically(e?.app);
    await new Promise((ok) => model?.close(ok));
  });

  const settled = (id: string) =>
    waitFor(
      () => pm().get<WorkflowInstanceProjection>(instancePath(id)),
      (r) => r.status === 200 && r.body.status !== "running" && r.body.status !== "cancelling",
      60_000,
    );

  it("V4：D003 经 HTTP 发起 W029 → S064→S065→S068→S067→S162→S067 → G1–G4 批准 → PRD 工件恰好发布一次 + 通知发起人", async () => {
    modelCalls.length = 0;
    const r = await pm().post(startPath(W029.key), { agentId: D003_AGENT, requestId: rid(), version: 2, input: { rawInput: "客户反馈导入太难" } });
    expect(r.status).toBe(201);
    const started = C.startInstance.out.parse(r.body);
    expect(started.definitionVersion).toBe(2);
    const frozen = await asApp(ORG, (c) => c.query<{ data: { definitionVersion: number; input: Record<string, unknown> } }>(
      "SELECT data FROM workflow_events WHERE instance_id=$1 AND type='instance_started' AND seq=1", [started.instanceId],
    ));
    expect(frozen.rows[0]!.data).toMatchObject({ definitionVersion: 2, input: { rawInput: "客户反馈导入太难" } });
    expect(started.pinnedSkills.map((p) => `${p.stableId}@${p.version}`)).toContain("S064@1.0.0");

    const approvedGates: string[] = [];
    let p = WorkflowInstanceProjection.parse((await settled(started.instanceId)).body);
    for (let i = 0; i < 10 && p.status === "awaiting_gate_decision"; i++) {
      expect(p.openGate?.viewerCanDecide).toBe(true);
      // 门之前不得发布：persist 还没跑，UC-WC-3 不返回半成品。
      const early = await pm().get(outputPath(started.instanceId));
      expect(early.status).toBe(200);
      expect(early.body).toMatchObject({ output: null, outcome: "with_holds" });
      approvedGates.push(p.openGate!.stageId);
      const a = await pm().post(
        C.approveGate.path.replace(":instanceId", started.instanceId).replace(":gateId", p.openGate!.gateId),
        { expectedStateVersion: p.stateVersion, requestId: rid() },
      );
      expect(a.status).toBe(200);
      p = WorkflowInstanceProjection.parse((await settled(started.instanceId)).body);
    }
    expect(p.status, JSON.stringify({ stages: p.stages.map(s => ({ stageId: s.stageId, status: s.status, reasonCode: s.reasonCode })), effects: p.effects })).toBe("succeeded");
    expect(approvedGates).toEqual(["frame_gate", "target_gate", "solution_gate", "prd_gate"]);
    expect(p.stages.every((s) => s.status === "succeeded")).toBe(true);

    // Skill 调用顺序与版本固定（ADR-118 #9：来自实例冻结的 pinnedSkills），经生产 ModelCallPort 到回环模型。
    expect(modelCalls.map((c) => `${c.stageId}:${c.skill}`)).toEqual([
      "frame:S064@1.0.0",
      "map:S065@1.0.0",
      "solutions_fill:S065@1.0.0",
      "prioritize:S068@1.0.0",
      "draft:S067@1.0.0",
      "kpi:S162@1.0.0",
      "revise:S067@1.0.0",
    ]);
    expect(modelCalls.every((call) => call.input.rawInput === "客户反馈导入太难")).toBe(true);
    expect(Object.keys(modelCalls.at(-1)!.prior)).toEqual(["frame", "map", "solutions_fill", "prioritize", "draft", "kpi"]);
    // 回环 handler 自身出错（未知 Skill 等）必须为零；其余非阶段请求（KG 抽取等）只记录不计入 modelCalls。
    expect(strayRequests.filter((r) => r.reason.startsWith("handler error"))).toEqual([]);

    // 恰好一次发布 + 一次通知，均经 effect-gateway（receipt finalized，provenance 为发起人/Agent）。
    const receipts = await asApp(ORG, (c) =>
      c.query<{ status: string; stable_response: any }>("SELECT status, stable_response FROM workflow_receipts WHERE scope = 'effect' AND instance_id = $1", [
        started.instanceId,
      ]),
    );
    expect(receipts.rows.map((x) => x.status)).toEqual(["finalized", "finalized"]);
    for (const x of receipts.rows) expect(x.stable_response.provenance).toMatchObject({ initiatorUserId: PM, agentId: D003_AGENT });
    const notes = await asApp(ORG, (c) =>
      c.query<{ user_id: string; body: string }>("SELECT user_id, body FROM user_notifications WHERE source_key = $1", [
        `workflow:${started.instanceId}:prd-published`,
      ]),
    );
    expect(notes.rows).toHaveLength(1);
    expect(notes.rows[0]!.user_id).toBe(PM);
    expect(notes.rows[0]!.body).toContain(outputPath(started.instanceId));

    // UC-WC-3（HTTP）：产出是过契约校验的 PrdArtifact；问题节逐字来自 S064 并带证据，优先级来自 S068，指标来自 S162。
    const out = await pm().get(outputPath(started.instanceId));
    expect(out.status).toBe(200);
    const body = wc.getInstanceOutput.out.parse(out.body);
    expect(body.outcome).toBe("complete");
    const prd = PrdArtifact.parse(body.output);
    expect(prd.problem.text).toBe("新用户在首次导入时流失：客户反馈导入太难");
    expect(prd.problem.evidenceRefs).toEqual(["kb:survey-2026-q3#12", "ticket:4411"]);
    expect(prd.title).toContain("（修订）");
    const selected = await asApp(ORG, c => c.query<{ content: { prdSelection: { sources: unknown[] } } }>(
      "SELECT content FROM workflow_stage_outputs WHERE instance_id=$1 AND stage_id='persist'", [started.instanceId]));
    expect(selected.rows[0]!.content.prdSelection).toMatchObject({ sourceStage: "revise", draftFallback: false,
      pinnedSkills: [{ stableId: "S067", version: "1.0.0" }], semanticSupportVerified: false });
    const stageRows = await asApp(ORG, c => c.query<{ stage_id: string; attempt: number; output_id: string; content: { output: unknown } }>(
      "SELECT stage_id,attempt,output_id,content FROM workflow_stage_outputs WHERE instance_id=$1 AND stage_id=ANY($2)",
      [started.instanceId, ["frame", "prioritize", "draft", "revise", "kpi"]]));
    const expectedSkill: Record<string,string> = { frame: "S064", prioritize: "S068", draft: "S067", revise: "S067", kpi: "S162" };
    expect(selected.rows[0]!.content.prdSelection.sources).toHaveLength(5);
    expect(selected.rows[0]!.content.prdSelection.sources).toEqual(expect.arrayContaining(stageRows.rows.map(row => ({
      stageId: row.stage_id, attempt: row.attempt, outputId: row.output_id,
      serializedOutputDigest: createHash("sha256").update(JSON.stringify(row.content.output)).digest("hex"),
      pinnedSkills: [{ stableId: expectedSkill[row.stage_id], version: "1.0.0" }],
    }))));
    expect(prd.requirements).toEqual([
      { id: "REQ-1", text: "提供三种导入模板", priority: "must" },
      { id: "REQ-2", text: "导入失败时给出可操作的修复提示（绑定 KPI-1）", priority: "should" },
    ]);
    expect(prd.metrics.map((m) => m.name)).toEqual(["KPI-1 首次导入成功率"]);
    expect(body.file?.markdown).toContain(prd.problem.text);
    expect(body.file?.markdown).toContain("REQ-2 [should]");
    expect(body.file?.markdown).toContain("可操作的修复提示（绑定 KPI-1）");
    const version = await asApp(ORG, c => c.query<{ content_hash: string; source: string; synthesized: boolean; creator_kind: string; agent_run_id: string | null }>(
      "SELECT v.content_hash, a.source, a.synthesized, v.creator_kind, v.agent_run_id FROM artifact_versions v JOIN artifacts a ON a.id=v.artifact_id AND a.org_id=v.org_id WHERE v.org_id=$1 AND v.id=$2",
      [ORG, body.file!.versionId]));
    expect(version.rows).toEqual([{ content_hash: body.file!.contentHash, source: "ai-generated", synthesized: true, creator_kind: "user", agent_run_id: null }]);
    const reopened = await pm().get(outputPath(started.instanceId));
    expect(reopened.status).toBe(200);
    expect(wc.getInstanceOutput.out.parse(reopened.body).file).toEqual(body.file);
    const receiptFile = receipts.rows.find(row => row.stable_response.result.file)?.stable_response.result.file;
    expect(receiptFile).toMatchObject({ artifactId: body.file!.artifactId, versionId: body.file!.versionId });

    // 可见性同 getInstance：同组织非发起人、非管理员看不到 = 404。
    expect((await as(e, PEER, ORG).get(outputPath(started.instanceId))).status).toBe(404);
    expect(body.prdApproval).toMatchObject({status:'approved_current',versionId:body.file!.versionId,contentHash:body.file!.contentHash});
    // Test-fixture append through the actual append-only materializer, not raw SQL or a
    // claimed browser edit/approval. Current head advances; approved v1 remains readable.
    const {materializeArtifact}=await import('../../src/application/artifact/materialize-artifact');
    const {OBJECT_STORE}=await import('../../src/application/artifact/ports');
    const {PgArtifactRepository}=await import('../../src/infrastructure/artifact/pg-artifact-repository');
    const {toOrgId}=await import('../../src/domain/org-id');
    await materializeArtifact({store:e.app.get(OBJECT_STORE),repo:new PgArtifactRepository(e.db),ids:{next:()=>randomUUID()}},{orgId:toOrgId(ORG),artifactId:body.file!.artifactId,versionNumber:body.file!.versionNumber+1,projectId:null,source:'ai-generated',title:'Synthetic later revision, not approved',actorId:PM,parts:{'content.md':Buffer.from('Synthetic unreviewed later version\n'),'provenance.json':Buffer.from('{}\n')}});
    const stale=await pm().get(outputPath(started.instanceId));expect(stale.status).toBe(200);
    expect(wc.getInstanceOutput.out.parse(stale.body).prdApproval).toMatchObject({status:'superseded_requires_reapproval',versionId:body.file!.versionId,currentHeadVersion:body.file!.versionNumber+1});
    expect(wc.getInstanceOutput.out.parse(stale.body).file).toEqual(body.file);
    const {writeFileSync}=await import('node:fs');
    writeFileSync(`/tmp/workspacex-r23-w029-stale-${process.env.WORKSPACEX_ISOLATION_ID}.json`,JSON.stringify({instanceId:started.instanceId,approved:body.prdApproval,afterSyntheticAppend:wc.getInstanceOutput.out.parse(stale.body).prdApproval,originalFile:body.file,scope:'real HTTP/PG/ObjectStore; later version appended through materializeArtifact test fixture, not a browser edit or new human approval'},null,2)+'\n');


  }, 180_000);

  it("W030 allowed initiator persists an honest unavailable failure without executing Skills, opening approvals or publishing", async () => {
    modelCalls.length=0;
    const response=await pm().post(startPath(W030.key),{agentId:D003_AGENT,requestId:rid(),input:{}});
    expect(response.status).toBe(201);
    const id=response.body.instanceId;
    const first=WorkflowInstanceProjection.parse((await settled(id)).body);
    expect(first.status).toBe("failed");expect(first.stages.find(s=>s.stageId==='intake')).toMatchObject({status:'failed',failureKind:'content_not_configured'});
    expect(first.openGate).toBeNull();expect(first.effects).toEqual([]);expect(modelCalls).toEqual([]);
    const events=await asApp(ORG,c=>c.query("SELECT type,data FROM workflow_events WHERE instance_id=$1",[id]));
    expect(events.rows.find(r=>r.type==='stage_failed')?.data).toMatchObject({attempt:1,failureKind:'content_not_configured'});
    expect(events.rows.filter(r=>['stage_output_written','gate_opened','effect_finalized'].includes(r.type))).toEqual([]);
    const out=await pm().get(outputPath(id));expect(out.status).toBe(200);expect(wc.getInstanceOutput.out.parse(out.body)).toMatchObject({outcome:'with_holds',output:null});
    const reopened=WorkflowInstanceProjection.parse((await pm().get(instancePath(id))).body);expect(reopened).toEqual(first);
    expect((await as(e,PEER,ORG).get(instancePath(id))).status).toBe(404);
    expect((await as(e,PEER,ORG).get(outputPath(id))).status).toBe(404);
  },180_000);

  it("E3：D011 经 startInstance 发起 W030 → 403 workflow_not_allowed + allowlistHint(D003)，不创建实例；白名单内的 W029 照常 201", async () => {
    const count = async () => Number((await asApp(ORG, (c) => c.query<{ n: string }>("SELECT count(*) AS n FROM workflow_instances"))).rows[0]!.n);
    const before = await count();
    const r = await pm().post(startPath(W030.key), { agentId: D011_AGENT, requestId: rid(), input: {} });
    expect(r.status).toBe(403);
    const body = WorkflowNotAllowedErrorBody.parse(r.body);
    expect(body.code).toBe("workflow_not_allowed");
    expect(body.allowlistHint).toEqual({ code: "workflow_not_allowlisted", requestedWorkflowId: "W030", handoffCandidates: ["D003"] });
    expect(await count()).toBe(before);

    // 同一 D011 发起其白名单内的 W029 照常启动（判定来自已发布版本的冻结白名单，不是一刀切拒绝）。
    const ok = await pm().post(startPath(W029.key), { agentId: D011_AGENT, requestId: rid(), version: 1, input: { problem: "y" } });
    expect(ok.status).toBe(201);
    const p = WorkflowInstanceProjection.parse((await settled(ok.body.instanceId)).body);
    expect(p.status).toBe("awaiting_gate_decision");
    const c = await pm().post(C.cancelInstance.path.replace(":instanceId", ok.body.instanceId), { expectedStateVersion: p.stateVersion, requestId: rid() });
    expect(c.status).toBe(200);
    await settled(ok.body.instanceId);
    // 回环 handler 自身出错（未知 Skill 等）必须为零；其余非阶段请求（KG 抽取等）只记录不计入 modelCalls。
    expect(strayRequests.filter((r) => r.reason.startsWith("handler error"))).toEqual([]);
  }, 120_000);
  it('W029 v3 normal human edit saves v2 unapproved, rejects old/pending references, then normal G4 authorizes only exact v2',async()=>{
    const started=await pm().post(startPath(W029.key),{version:2,agentId:D003_AGENT,requestId:rid(),input:{rawInput:'Synthetic source for user revision'}});expect(started.status).toBe(201);
    let source=WorkflowInstanceProjection.parse((await settled(started.body.instanceId)).body);
    while(source.openGate){expect((await pm().post(C.approveGate.path.replace(':instanceId',source.instanceId).replace(':gateId',source.openGate.gateId),{requestId:rid(),expectedStateVersion:source.stateVersion})).status).toBe(200);source=WorkflowInstanceProjection.parse((await settled(source.instanceId)).body);}
    expect(source.status).toBe('succeeded');const original=wc.getInstanceOutput.out.parse((await pm().get(outputPath(source.instanceId))).body);expect(original.file).toBeDefined();
    const {prdRevisionDefinition}=await import('../../src/domain/work-content/prd-revision-definition');
    const published=await as(e,WF03_ADMIN,ORG).post(C.publishDefinitionVersion.path.replace(':key',W029.key),prdRevisionDefinition());expect(published.status).toBe(201);
    const oldPrd=PrdArtifact.parse(original.output),input={sourceInstanceId:source.instanceId,expectedVersionId:original.file!.versionId,expectedHeadVersion:original.file!.versionNumber,title:'Synthetic user-edited v2',requirementTexts:oldPrd.requirements.map(r=>({id:r.id,text:r.text+' user-edit'}))};
    const revision=await pm().post(startPath(W029.key),{version:3,agentId:D003_AGENT,requestId:rid(),input});expect(revision.status).toBe(201);
    let state=WorkflowInstanceProjection.parse((await settled(revision.body.instanceId)).body);expect(state.status).toBe('awaiting_gate_decision');expect(state.stages.flatMap(s=>s.pinnedSkills)).toEqual([]);
    const pending=state.openGate!.effectPreview.payloadPreview.pendingFile as {artifactId:string;versionId:string;versionNumber:number;contentHash:string};expect(pending).toMatchObject({artifactId:original.file!.artifactId,versionNumber:2});
    const check=(id:string,reference:unknown,actor=PM)=>as(e,actor,ORG).post(wc.checkPrdHandoff.path.replace(':instanceId',id),reference);
    const oldRef={artifactId:original.file!.artifactId,versionId:original.file!.versionId,contentHash:original.file!.contentHash};
    expect((await check(source.instanceId,oldRef)).status).toBe(409);expect((await check(state.instanceId,{artifactId:pending.artifactId,versionId:pending.versionId,contentHash:pending.contentHash})).status).toBe(409);
    expect(wc.getInstanceOutput.out.parse((await pm().get(outputPath(source.instanceId))).body).prdApproval?.status).toBe('superseded_requires_reapproval');
    const stale=await pm().post(startPath(W029.key),{version:3,agentId:D003_AGENT,requestId:rid(),input});expect(stale.status).toBe(201);expect((await settled(stale.body.instanceId)).body.status).toBe('failed');
    expect((await pm().post(C.approveGate.path.replace(':instanceId',state.instanceId).replace(':gateId',state.openGate!.gateId),{requestId:rid(),expectedStateVersion:state.stateVersion})).status).toBe(200);
    state=WorkflowInstanceProjection.parse((await settled(state.instanceId)).body);expect(state.status).toBe('succeeded');
    const final=wc.getInstanceOutput.out.parse((await pm().get(outputPath(state.instanceId))).body),ref={artifactId:pending.artifactId,versionId:pending.versionId,contentHash:pending.contentHash};
    expect(final.file).toMatchObject(ref);expect(PrdArtifact.parse(final.output).title).toBe(input.title);expect(final.prdApproval?.status).toBe('approved_current');expect((await check(state.instanceId,ref)).status).toBe(200);expect((await check(state.instanceId,{...ref,contentHash:oldRef.contentHash})).status).toBe(409);expect((await check(state.instanceId,ref,PEER)).status).toBe(404);
    expect(wc.getInstanceOutput.out.parse((await pm().get(outputPath(state.instanceId))).body)).toEqual(final);
    expect(Number((await asApp(ORG,c=>c.query('SELECT count(*) AS n FROM artifact_versions WHERE artifact_id=$1',[pending.artifactId]))).rows[0].n)).toBe(2);
    const {writeFileSync}=await import('node:fs');writeFileSync(`/tmp/workspacex-r24-revision-${process.env.WORKSPACEX_ISOLATION_ID}.json`,JSON.stringify({original,unapproved:pending,approved:final,revision:state,scope:'real isolated HTTP/PG/ObjectStore; normal workflow admin publishes opt-in v3, same legitimate initiator reviewer policy; user-authored text, no new Skill/model execution'},null,2)+'\n');
  },180_000);

  it('controlled W030 saves approved exact-source proposal after normal review; wrong source and revoked writes refuse',async()=>{
    const {controlledSprintDefinition}=await import('../../src/domain/work-content/controlled-sprint-definition');
    const sprint=await import('@repo/contracts/controlled-sprint');
    await addProjectMember(ORG,`proj-${ORG}`,PM,'member',null);
    const published=await as(e,WF03_ADMIN,ORG).post(C.publishDefinitionVersion.path.replace(':key',W030.key),controlledSprintDefinition());expect(published.status,JSON.stringify(published.body)).toBe(201);
    const rows=await asApp(ORG,c=>c.query("SELECT id FROM workflow_instances WHERE org_id=$1 AND initiator_user_id=$2 AND workflow_key=$3 AND definition_version=3 AND status='succeeded' ORDER BY created_at DESC LIMIT 1",[ORG,PM,W029.key]));
    const sourceId=rows.rows[0].id as string,source=wc.getInstanceOutput.out.parse((await pm().get(outputPath(sourceId))).body),file=source.file!;
    expect(source.prdApproval?.status).toBe('approved_current');
    const input={sourceInstanceId:sourceId,projectId:`proj-${ORG}`,reference:{artifactId:file.artifactId,versionId:file.versionId,contentHash:file.contentHash},syntheticOnly:true,goal:'Synthetic Sprint capacity exercise',start:'2026-11-01',end:'2026-11-14',capacityHours:20,items:PrdArtifact.parse(source.output).requirements.map((r,i)=>({id:'I'+i,requirementId:r.id,estimateHours:4}))};
    const start=async(body:unknown)=>{const r=await pm().post(startPath(W030.key),{version:2,agentId:D003_AGENT,requestId:rid(),input:body});expect(r.status,JSON.stringify(r.body)).toBe(201);return WorkflowInstanceProjection.parse((await settled(r.body.instanceId)).body);};
    const approve=async(p:WorkflowInstanceProjection)=>{const r=await pm().post(C.approveGate.path.replace(':instanceId',p.instanceId).replace(':gateId',p.openGate!.gateId),{requestId:rid(),expectedStateVersion:p.stateVersion});expect(r.status,JSON.stringify(r.body)).toBe(200);return WorkflowInstanceProjection.parse((await settled(p.instanceId)).body);};
    const read=(id:string,actor=PM)=>as(e,actor,ORG).get(sprint.read.path.replace(':instanceId',id));
    const tasksBefore=Number((await asApp(ORG,c=>c.query('SELECT count(*) AS n FROM tasks WHERE org_id=$1',[ORG]))).rows[0].n);
    const pending=await start(input);expect(pending.status).toBe('awaiting_gate_decision');expect((await read(pending.instanceId)).status).toBe(409);
    const done=await approve(pending);expect(done.status,JSON.stringify(done)).toBe('succeeded');
    const result=await read(done.instanceId);expect(result.status,JSON.stringify(result.body)).toBe(200);const saved=sprint.View.parse(result.body);expect(saved.proposal.totalHours).toBe(8);expect(saved.file.markdown).toContain(input.goal);expect(saved.proposal.boardWrite).toBe(false);expect(saved.proposal.source.reference).toEqual(input.reference);expect((await read(done.instanceId)).body).toEqual(saved);expect((await read(done.instanceId,PEER)).status).toBe(404);expect(Number((await asApp(ORG,c=>c.query('SELECT count(*) AS n FROM tasks WHERE org_id=$1',[ORG]))).rows[0].n)).toBe(tasksBefore);expect(saved.proposal.boardWrite).toBe(false);
    const wrong=await start({...input,reference:{...input.reference,contentHash:'0'.repeat(64)}});expect(wrong.status).toBe('failed');expect((await read(wrong.instanceId)).status).toBe(409);
    const revoke=await start(input);expect(revoke.status).toBe('awaiting_gate_decision');
    await setCapabilityGrant(ORG,'artifact.write',{authorized:false,sideEffectCap:'write'});
    try {const blocked=await approve(revoke);expect(blocked.status).toBe('blocked_permission');expect((await read(blocked.instanceId)).status).toBe(409);}finally{await setCapabilityGrant(ORG,'artifact.write',{authorized:true,sideEffectCap:'write'});}
    const prd=PrdArtifact.parse(source.output);
    const edit=await pm().post(startPath(W029.key),{version:3,agentId:D003_AGENT,requestId:rid(),input:{sourceInstanceId:sourceId,expectedVersionId:file.versionId,expectedHeadVersion:file.versionNumber,title:'Unapproved next source',requirementTexts:prd.requirements.map(r=>({id:r.id,text:r.text+' pending'}))}});expect(edit.status).toBe(201);
    const waiting=WorkflowInstanceProjection.parse((await settled(edit.body.instanceId)).body);expect(waiting.status).toBe('awaiting_gate_decision');
    const nextFile=waiting.openGate!.effectPreview.payloadPreview.pendingFile as typeof input.reference;
    const unapproved=await start({...input,sourceInstanceId:waiting.instanceId,reference:{artifactId:nextFile.artifactId,versionId:nextFile.versionId,contentHash:nextFile.contentHash}});expect(unapproved.status).toBe('failed');expect((await read(unapproved.instanceId)).status).toBe(409);
    const stale=await start(input);expect(stale.status).toBe('failed');expect((await read(stale.instanceId)).status).toBe(409);
    const {writeFileSync}=await import('node:fs');writeFileSync(`/tmp/workspacex-r25-sprint-${process.env.WORKSPACEX_ISOLATION_ID}.json`,JSON.stringify({sourceId,saved,done,pending,wrong,revoke,waiting,unapproved,stale,scope:'real isolated HTTP/PG/native files, historical W029 model loopback; declared synthetic estimates; no qualified W030 Skills, team estimates, prototype or board writes'},null,2));
  },180_000);

  it('independent conservative boundary checks two genuinely approved references, declared blocking question and stale approval without downstream writes',async()=>{
    const B=await import('@repo/contracts/controlled-prd-boundary');
    async function approved(label:string){const r=await pm().post(startPath(W029.key),{version:2,agentId:D003_AGENT,requestId:rid(),input:{rawInput:label}});expect(r.status).toBe(201);let p=WorkflowInstanceProjection.parse((await settled(r.body.instanceId)).body);while(p.openGate){expect((await pm().post(C.approveGate.path.replace(':instanceId',p.instanceId).replace(':gateId',p.openGate.gateId),{requestId:rid(),expectedStateVersion:p.stateVersion})).status).toBe(200);p=WorkflowInstanceProjection.parse((await settled(p.instanceId)).body);}expect(p.status).toBe('succeeded');const output=wc.getInstanceOutput.out.parse((await pm().get(outputPath(p.instanceId))).body);expect(output.prdApproval?.status).toBe('approved_current');return {projection:p,output,ref:{artifactId:output.file!.artifactId,versionId:output.file!.versionId,contentHash:output.file!.contentHash}};}
    const a=await approved('R26 synthetic exact source A'),b=await approved('R26 synthetic exact source B');expect(a.ref.artifactId).not.toBe(b.ref.artifactId);
    const facts=()=>asApp(ORG,async c=>({instances:Number((await c.query('SELECT count(*) AS n FROM workflow_instances WHERE org_id=$1',[ORG])).rows[0].n),files:Number((await c.query('SELECT count(*) AS n FROM artifact_versions WHERE org_id=$1',[ORG])).rows[0].n),tasks:Number((await c.query('SELECT count(*) AS n FROM tasks WHERE org_id=$1',[ORG])).rows[0].n),effects:Number((await c.query("SELECT count(*) AS n FROM workflow_receipts WHERE org_id=$1 AND scope='effect'",[ORG])).rows[0].n)}));
    const check=async(id:string,ref:unknown,questions:unknown[]=[],actor=PM)=>as(e,actor,ORG).post(B.check.path.replace(':instanceId',id),{reference:ref,declaration:{kind:'caller-declared-synthetic-questions',openQuestions:questions}});
    const before=await facts(),clearA=await check(a.projection.instanceId,a.ref),clearB=await check(b.projection.instanceId,b.ref);expect(clearA.status).toBe(200);expect(clearB.status).toBe(200);expect(B.Output.parse(clearA.body).status).toBe('controlled_input_clear');expect(B.Output.parse(clearB.body).status).toBe('controlled_input_clear');
    const blocked=await check(b.projection.instanceId,b.ref,[{id:'Q-risk',blocking:true,text:'Synthetic caller declares unresolved scope'}]);expect(blocked.status).toBe(200);expect(B.Output.parse(blocked.body)).toMatchObject({status:'prd_not_ready',qualification:'NOT_S067_READINESS',startsWorkflow:false,writesPlanOrTasks:false,blockers:[{source:'DECLARED_INPUT_NOT_S067',kind:'blocking-question',questionId:'Q-risk'}]});expect(await facts()).toEqual(before);expect((await check(a.projection.instanceId,a.ref,[],PEER)).status).toBe(404);
    const prd=PrdArtifact.parse(a.output.output),edit=await pm().post(startPath(W029.key),{version:3,agentId:D003_AGENT,requestId:rid(),input:{sourceInstanceId:a.projection.instanceId,expectedVersionId:a.ref.versionId,expectedHeadVersion:a.output.file!.versionNumber,title:'R26 next approved exact version',requirementTexts:prd.requirements.map(r=>({id:r.id,text:r.text+' revised'}))}});expect(edit.status).toBe(201);let next=WorkflowInstanceProjection.parse((await settled(edit.body.instanceId)).body);expect((await pm().post(C.approveGate.path.replace(':instanceId',next.instanceId).replace(':gateId',next.openGate!.gateId),{requestId:rid(),expectedStateVersion:next.stateVersion})).status).toBe(200);next=WorkflowInstanceProjection.parse((await settled(next.instanceId)).body);expect(next.status).toBe('succeeded');
    const afterRevision=await facts(),stale=await check(a.projection.instanceId,a.ref);expect(stale.status).toBe(200);expect(B.Output.parse(stale.body).status).toBe('stale_prd');expect(await facts()).toEqual(afterRevision);
    const {writeFileSync}=await import('node:fs');writeFileSync(`/tmp/workspacex-r26-boundary-${process.env.WORKSPACEX_ISOLATION_ID}.json`,JSON.stringify({a,b,clearA:clearA.body,clearB:clearB.body,blocked:blocked.body,stale:stale.body,before,afterBoundary:before,afterRevision,scope:'real HTTP/PG exact approved versions; question is caller declaration, NOT canonical approved PRD openQuestions, NOT S067 readiness or original E2 PASS; readonly check starts no workflow and writes no plan/task/effect'},null,2));
  },180_000);

  it('canonical questions come from G4-approved immutable bytes; clear source plans, blocking source refuses before planning, stale source cannot authorize',async()=>{
    const Q=await import('@repo/contracts/canonical-prd-questions'),{prdQuestionRevisionDefinition}=await import('../../src/domain/work-content/prd-question-revision-definition');
    const pub=await as(e,WF03_ADMIN,ORG).post(C.publishDefinitionVersion.path.replace(':key',W029.key),prdQuestionRevisionDefinition());expect(pub.status,JSON.stringify(pub.body)).toBe(201);
    const get=async(id:string)=>wc.getInstanceOutput.out.parse((await pm().get(outputPath(id))).body),ref=(o:Awaited<ReturnType<typeof get>>)=>({artifactId:o.file!.artifactId,versionId:o.file!.versionId,contentHash:o.file!.contentHash});
    async function approve(p:ReturnType<typeof WorkflowInstanceProjection.parse>){expect((await pm().post(C.approveGate.path.replace(':instanceId',p.instanceId).replace(':gateId',p.openGate!.gateId),{requestId:rid(),expectedStateVersion:p.stateVersion})).status).toBe(200);return WorkflowInstanceProjection.parse((await settled(p.instanceId)).body);}
    async function source(label:string){const r=await pm().post(startPath(W029.key),{version:2,agentId:D003_AGENT,requestId:rid(),input:{rawInput:label}});expect(r.status).toBe(201);let p=WorkflowInstanceProjection.parse((await settled(r.body.instanceId)).body);while(p.openGate)p=await approve(p);expect(p.status).toBe('succeeded');return {p,o:await get(p.instanceId)};}
    async function edit(src:Awaited<ReturnType<typeof source>>,questions:{id:string;text:string;blocking:boolean}[]){const prd=PrdArtifact.parse(src.o.output),r=await pm().post(startPath(W029.key),{version:4,agentId:D003_AGENT,requestId:rid(),input:{sourceInstanceId:src.p.instanceId,expectedVersionId:src.o.file!.versionId,expectedHeadVersion:src.o.file!.versionNumber,title:prd.title+' question revision',requirementTexts:prd.requirements.map(x=>({id:x.id,text:x.text})),openQuestions:questions}});expect(r.status,JSON.stringify(r.body)).toBe(201);const pending=WorkflowInstanceProjection.parse((await settled(r.body.instanceId)).body);expect(pending.status).toBe('awaiting_gate_decision');return pending;}
    const check=(id:string,reference:unknown,actor=PM)=>as(e,actor,ORG).post(Q.check.path.replace(':instanceId',id),reference);
    const a0=await source('R27 no unresolved questions'),b0=await source('R27 question-bearing source');
    const aPending=await edit(a0,[]),a=await approve(aPending),aOut=await get(a.instanceId);expect(aOut.canonicalQuestions).toMatchObject({reference:ref(aOut),record:{authorUserId:PM,questions:[]}});expect(Q.Output.parse((await check(a.instanceId,ref(aOut))).body).status).toBe('canonical_input_clear_not_s067');
    const question={id:'Q-blocking',blocking:true,text:'Synthetic unresolved acceptance criterion'},bPending=await edit(b0,[question]);expect(bPending.openGate!.effectPreview.payloadPreview.body).toContain(question.text);const pendingFile=bPending.openGate!.effectPreview.payloadPreview.pendingFile as ReturnType<typeof ref>;
    expect((await get(bPending.instanceId)).canonicalQuestions).toBeUndefined();expect(Q.Output.parse((await check(bPending.instanceId,{artifactId:pendingFile.artifactId,versionId:pendingFile.versionId,contentHash:pendingFile.contentHash})).body).status).toBe('prd_not_approved');
    const b=await approve(bPending),bOut=await get(b.instanceId);expect(bOut.canonicalQuestions).toMatchObject({reference:ref(bOut),record:{authorship:'human-user-input',authorUserId:PM,questions:[question]}});expect(bOut.file!.markdown).toContain(question.text);expect((await get(b.instanceId))).toEqual(bOut);
    const facts=()=>asApp(ORG,async c=>({files:Number((await c.query('SELECT count(*) AS n FROM artifact_versions WHERE org_id=$1',[ORG])).rows[0].n),tasks:Number((await c.query('SELECT count(*) AS n FROM tasks WHERE org_id=$1',[ORG])).rows[0].n),effects:Number((await c.query("SELECT count(*) AS n FROM workflow_receipts WHERE org_id=$1 AND scope='effect'",[ORG])).rows[0].n)}));
    const before=await facts(),blocked=await check(b.instanceId,ref(bOut));expect(Q.Output.parse(blocked.body)).toMatchObject({status:'prd_not_ready',qualification:'APPROVED_INPUT_NOT_S067_READINESS',blockers:[{source:'APPROVED_PRD_INPUT_NOT_S067',questionId:question.id,text:question.text}],writesPlanOrTasks:false});expect((await check(b.instanceId,ref(bOut),PEER)).status).toBe(404);expect((await check(b.instanceId,{...ref(bOut),questions:[]})).status).toBe(409);expect(await facts()).toEqual(before);
    const start=async(p:typeof a,o:typeof aOut)=>{const r=await pm().post(startPath(W030.key),{version:2,agentId:D003_AGENT,requestId:rid(),input:{sourceInstanceId:p.instanceId,reference:ref(o),projectId:`proj-${ORG}`,syntheticOnly:true,goal:'R27 canonical input boundary',start:'2026-11-01',end:'2026-11-14',capacityHours:20,items:PrdArtifact.parse(o.output).requirements.map((x,i)=>({id:'I'+i,requirementId:x.id,estimateHours:4}))}});expect(r.status).toBe(201);return WorkflowInstanceProjection.parse((await settled(r.body.instanceId)).body);};
    const refused=await start(b,bOut);expect(refused.status).toBe('failed');expect(refused.stages.find(x=>x.stageId==='intake')?.failureKind).toBe('prd_not_ready');expect(refused.stages.find(x=>x.stageId==='planning')?.outputs).toEqual([]);expect(refused.effects).toEqual([]);expect(await facts()).toEqual(before);
    const planPending=await start(a,aOut);expect(planPending.status).toBe('awaiting_gate_decision');const plan=await approve(planPending);expect(plan.status).toBe('succeeded');expect(plan.effects.map(x=>x.capabilityCategory)).toEqual(['artifact.write']);expect((await facts()).tasks).toBe(before.tasks);
    const nextPending=await edit({p:a,o:aOut},[]),next=await approve(nextPending);expect(next.status).toBe('succeeded');const stale=Q.Output.parse((await check(a.instanceId,ref(aOut))).body);expect(stale.status).toBe('stale_prd');const staleRun=await start(a,aOut);expect(staleRun.status).toBe('failed');expect(staleRun.stages.find(x=>x.stageId==='intake')?.failureKind).toBe('stale_prd');expect(staleRun.effects).toEqual([]);
    // Older text-only clients must preserve canonical questions instead of downgrading away the blocker.
    const bPrd=PrdArtifact.parse(bOut.output),legacy=await pm().post(startPath(W029.key),{version:3,agentId:D003_AGENT,requestId:rid(),input:{sourceInstanceId:b.instanceId,expectedVersionId:bOut.file!.versionId,expectedHeadVersion:bOut.file!.versionNumber,title:bPrd.title+' text only',requirementTexts:bPrd.requirements.map(x=>({id:x.id,text:x.text}))}});expect(legacy.status).toBe(201);let legacyState=WorkflowInstanceProjection.parse((await settled(legacy.body.instanceId)).body);expect(legacyState.openGate!.effectPreview.payloadPreview.body).toContain(question.text);legacyState=await approve(legacyState);expect(legacyState.status).toBe('succeeded');const legacyOut=await get(legacyState.instanceId);expect(legacyOut.canonicalQuestions?.record.questions).toEqual([question]);expect(Q.Output.parse((await check(legacyState.instanceId,ref(legacyOut))).body).status).toBe('prd_not_ready');
    const {writeFileSync}=await import('node:fs');writeFileSync(`/tmp/workspacex-r27-canonical-${process.env.WORKSPACEX_ISOLATION_ID}.json`,JSON.stringify({a:aOut,b:bOut,bPending,blocked:blocked.body,refused,plan,stale,staleRun,legacyState,legacyOut,before,scope:'real HTTP/PG/storage/G4; questions extracted from actual versioned provenance bound by approved file hash; server input guard, NOT actual S067 readiness, independent qualification or original Skill E2 PASS'},null,2));
  },240_000);

});
