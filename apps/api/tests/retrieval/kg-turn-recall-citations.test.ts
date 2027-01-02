/**
 * Phase 18 F13 —— 回答下方的记忆引用（uc-18-2 R8 / uc-18-4 R3-6），真实数据库 + 真 AGE。
 *
 * 执行器召回后记下这一轮用到了哪些记忆；getTurnMemory 按查看者重新读出来：
 *   - 个人空间的那条标 scope=personal、带最早说出来的日期（界面：「来自你 {日期} 的对话」）；
 *   - 经图路找到的带可读的关系路径（「客户 A —关于→ …」）；
 *   - 共享（项目）会话里提问人自己的个人记忆也召回（issue #4284），但读接口按查看者复核：个人空间的条目
 *     只给这一轮的提问人看，别的成员只看到会话记忆——即便记录里再混进个人空间的 id 也一样；
 *   - 记忆之后被忘掉 ⇒ 不再出现在引用里；图路不可用 ⇒ recallDegraded；
 *   - 记录写失败 ⇒ 回答照常带会话记忆（不拖累对话），个人空间的条目这一轮不用（round 7：没有记录，抽取闸门就看不见它）。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { KnowledgeRecallPort } from "../../src/application/knowledge-graph/ports";
import { getTurnMemory } from "../../src/application/knowledge-graph/read-thread-knowledge";
import { knowledgeMemoryFor } from "../../src/application/knowledge-graph/recall-knowledge";
import { toOrgId } from "../../src/domain/org-id";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { PgKnowledgeRecall } from "../../src/infrastructure/knowledge-graph/pg-knowledge-recall";
import { addChatMessage } from "../support/chat-db";
import { asOwner, resetOrgs, seedOrg } from "../support/db";
import { DEMAND, seedL1Org, type L1Org } from "./kg-l1-fixtures";

const ORG = "org-kg-f13-cite";
const ORG_ID = toOrgId(ORG);
const Q = "客户 A 有什么要求？";
let db: PgDatabase;
let port: PgKnowledgeRecall;
let fx: L1Org;
const logs: string[] = [];
const log = (m: string) => { logs.push(m); };

/** 模拟一轮：发起人提问 → 执行器召回并记录 → 回答写回（chat_messages.agent_run_id 指向这个 run）。 */
async function turn(threadId: string, runId: string, userId = "u-owner", p: KnowledgeRecallPort = port) {
  const memory = await knowledgeMemoryFor(p, { orgId: ORG_ID, userId, threadId, query: Q, runId }, log);
  const answerId = `ans-${runId}`;
  await addChatMessage({ orgId: ORG, id: answerId, threadId, body: "（回答）", authorId: "agent-1", authorKind: "agent", agentId: "agent-1" });
  await asOwner((c) => c.query("UPDATE chat_messages SET agent_run_id = $1 WHERE id = $2", [runId, answerId]));
  return { memory, answerId };
}
const sqlRows = <T>(q: string, params: unknown[] = []) => asOwner(async (c) => (await c.query(q, params)).rows as T[]);
const read = (threadId: string, messageId: string, userId = "u-owner") =>
  getTurnMemory(fx.readDeps, { userId, orgId: ORG_ID, threadId, messageId });

beforeAll(async () => {
  db = new PgDatabase(appConfig());
  fx = await seedL1Org(db, ORG);
  port = new PgKnowledgeRecall(db);
});
afterAll(async () => { await db.close(); });

describe("F13: 回答下方的记忆引用", () => {
  it("新会话里用到了个人空间的那条：scope=personal、你确认过、带日期，经图路找到的带可读关系路径", async () => {
    const { memory, answerId } = await turn(fx.B, "run-f13-b");
    expect(memory).toContain(DEMAND);
    const out = await read(fx.B, answerId);
    expect(out.recallDegraded).toBe(false);
    expect(out.recalled).toHaveLength(1);
    const [m] = out.recalled;
    expect(m).toMatchObject({ claimId: fx.personalClaimId, statement: DEMAND, scope: "personal", triState: "confirmed", channels: ["fts", "graph"] });
    expect(m!.saidAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(m!.retrievalReasons).toEqual(["recall", "lead"]);
    expect(m!.graphPath).toEqual([{ from: "客户 A", relation: "about", to: DEMAND }]);
  });

  it("共享会话（PB11 / #8950）：提问人自己的个人记忆不进项目共享会话；记录里即使被混进个人 id，提问人与成员也都看不到", async () => {
    const { answerId } = await turn(fx.S, "run-f13-s");
    const owner = await read(fx.S, answerId, "u-owner");
    expect(owner.recalled.map((r) => r.scope)).toEqual(["chat_session"]);
    expect(owner.recalled.map((r) => r.statement)).toEqual(["客户 A 的合同在法务那里"]);
    expect(JSON.stringify(owner)).not.toContain(fx.personalClaimId);
    expect(JSON.stringify(owner)).not.toContain(DEMAND);
    const member = await read(fx.S, answerId, "u-member");
    expect(member.recalled.map((r) => r.statement)).toEqual(["客户 A 的合同在法务那里"]);
    expect(JSON.stringify(member)).not.toContain(fx.personalClaimId);
    expect(JSON.stringify(member)).not.toContain(DEMAND);
    // 读侧的第二道：往这条记录里硬塞提问人的个人结论，共享会话里成员与提问人读到的仍只有会话记忆
    await asOwner((c) => c.query(
      `UPDATE kg_turn_recalls SET items = items || jsonb_build_array(jsonb_build_object(
         'claimId', $2::text, 'channels', '["fts"]'::jsonb, 'retrievalReasons', '["fts"]'::jsonb, 'score', 0.01, 'graphPath', NULL))
        WHERE run_id = $1`, ["run-f13-s", fx.personalClaimId]));
    const member2 = await read(fx.S, answerId, "u-member");
    expect(member2.recalled.map((r) => r.scope)).toEqual(["chat_session"]);
    expect(JSON.stringify(member2.recalled)).not.toContain(DEMAND);
    const owner2 = await read(fx.S, answerId, "u-owner");
    expect(owner2.recalled.map((r) => r.scope)).toEqual(["chat_session"]);
    expect(JSON.stringify(owner2.recalled)).not.toContain(DEMAND);
  });

  it("记录里混进别的会话的结论 / 图路经过别的会话的实体（图里是全 org 的 id）⇒ 读的时候丢掉，正文与名字一个字都不出", async () => {
    const [other] = await sqlRows<{ id: string; statement: string }>(
      "SELECT id, statement FROM claims WHERE org_id = $1 AND scope_kind = 'chat_session' AND scope_id = $2 AND revoked_at IS NULL LIMIT 1", [ORG, fx.A]);
    const [otherObj] = await sqlRows<{ id: string; name: string }>(
      "SELECT id, name FROM ontology_objects WHERE org_id = $1 AND scope_kind = 'chat_session' AND scope_id = $2 LIMIT 1", [ORG, fx.A]);
    await asOwner((c) => c.query("UPDATE claims SET statement = 'SECRET-OTHER-THREAD' WHERE id = $1", [other!.id]));
    await asOwner((c) => c.query("UPDATE ontology_objects SET name = 'SECRET-OBJ' WHERE id = $1", [otherObj!.id]));
    const items = (await sqlRows<{ items: { claimId: string }[] }>("SELECT items FROM kg_turn_recalls WHERE run_id = 'run-f13-s'"))[0]!.items;
    // 本会话那一条（issue #4284 起这一轮还召回了提问人自己的个人记忆，那条只给提问人看，不拿来当两人共同的对照）
    const own = items.find((i) => i.claimId !== fx.personalClaimId)!;
    const forged = [
      { ...own, graphPath: [{ src: `object:${otherObj!.id}`, relation: "about", dst: `claim:${own.claimId}` }] },
      { claimId: other!.id, channels: ["fts"], retrievalReasons: ["fts"], score: 0.02, graphPath: [{ src: `object:${otherObj!.id}`, relation: "about", dst: `claim:${other!.id}` }] },
    ];
    await asOwner((c) => c.query("UPDATE kg_turn_recalls SET items = $2::jsonb WHERE run_id = $1", ["run-f13-s", JSON.stringify(forged)]));
    try {
      for (const viewer of ["u-member", "u-owner"]) {
        const out = await read(fx.S, "ans-run-f13-s", viewer);
        expect(out.recalled.map((r) => r.claimId)).toEqual([own.claimId]);
        expect(out.recalled[0]!.graphPath).toBeNull();
        expect(JSON.stringify(out.recalled)).not.toMatch(/SECRET/);
      }
    } finally {
      await asOwner((c) => c.query("UPDATE kg_turn_recalls SET items = $2::jsonb WHERE run_id = $1", ["run-f13-s", JSON.stringify(items)]));
      await asOwner((c) => c.query("UPDATE claims SET statement = $2 WHERE id = $1", [other!.id, other!.statement]));
      await asOwner((c) => c.query("UPDATE ontology_objects SET name = $2 WHERE id = $1", [otherObj!.id, otherObj!.name]));
    }
  });

  it("同一个 run 重试：记录被覆盖成最后一次（不是保留第一次）", async () => {
    await turn(fx.B, "run-f13-retry");
    expect((await read(fx.B, "ans-run-f13-retry")).recallDegraded).toBe(false);
    const graphDown: KnowledgeRecallPort = {
      candidates: (...a) => port.candidates(...a),
      graphNeighbors: async () => { throw new Error("KG_GRAPH_UNAVAILABLE"); },
      recordTurn: (...a) => port.recordTurn(...a),
    };
    await knowledgeMemoryFor(graphDown, { orgId: ORG_ID, userId: "u-owner", threadId: fx.B, query: Q, runId: "run-f13-retry" }, log);
    expect((await read(fx.B, "ans-run-f13-retry")).recallDegraded).toBe(true);
  });

  it("按记录里的名次返回（不重排）", async () => {
    const items = (await sqlRows<{ items: { claimId: string }[] }>("SELECT items FROM kg_turn_recalls WHERE run_id = 'run-f13-b'"))[0]!.items;
    const [second] = await sqlRows<{ id: string }>(
      "SELECT id FROM claims WHERE org_id = $1 AND scope_kind = 'personal' AND scope_id = 'u-owner' AND revoked_at IS NULL AND id <> $2 LIMIT 1", [ORG, items[0]!.claimId]);
    if (second === undefined) {
      // 夹具里个人空间只有一条时，用同一条的两份记录验证顺序不被打乱是无意义的——改为造一条本人个人结论
      await asOwner((c) => c.query(
        `INSERT INTO claims (id, org_id, statement, status, tsv, claim_kind, confidence, created_by, reviewed_by, scope_kind, scope_id, valid_from)
         VALUES ('clm-f13-order', $1, '第二条个人记忆', 'accepted', to_tsvector('simple', '第二条个人记忆'), 'fact', 1, 'human', 'u-owner', 'personal', 'u-owner', now())`, [ORG]));
    }
    const secondId = second?.id ?? "clm-f13-order";
    const reordered = [{ ...items[0]!, claimId: secondId, graphPath: null }, items[0]!];
    await asOwner((c) => c.query("UPDATE kg_turn_recalls SET items = $2::jsonb WHERE run_id = $1", ["run-f13-b", JSON.stringify(reordered)]));
    try {
      expect((await read(fx.B, "ans-run-f13-b")).recalled.map((r) => r.claimId)).toEqual([secondId, items[0]!.claimId]);
    } finally {
      await asOwner((c) => c.query("UPDATE kg_turn_recalls SET items = $2::jsonb WHERE run_id = $1", ["run-f13-b", JSON.stringify(items)]));
    }
  });

  it("没有召回记录的回答（没用到记忆）：recalled 为空、不降级", async () => {
    await addChatMessage({ orgId: ORG, id: "ans-plain", threadId: fx.B, body: "（普通回答）", authorId: "agent-1", authorKind: "agent", agentId: "agent-1" });
    expect(await read(fx.B, "ans-plain")).toMatchObject({ recalled: [], recallDegraded: false });
  });

  it("图路不可用：回答照样带字面召回的记忆，recallDegraded = true", async () => {
    const graphDown: KnowledgeRecallPort = {
      candidates: (...a) => port.candidates(...a),
      graphNeighbors: async () => { throw new Error("KG_GRAPH_UNAVAILABLE"); },
      recordTurn: (...a) => port.recordTurn(...a),
    };
    const { memory, answerId } = await turn(fx.B, "run-f13-down", "u-owner", graphDown);
    expect(memory).not.toContain("这次没能查全你的记忆");
    const out = await read(fx.B, answerId);
    expect(out.recallDegraded).toBe(true);
    expect(out.recalled.map((r) => r.channels)).toEqual([["fts"]]);
  });

  it("记录写失败不拖累对话：会话记忆照常交给模型，只记日志；个人空间的条目这一轮不用（round 7 fail closed）", async () => {
    const failing: KnowledgeRecallPort = {
      candidates: (...a) => port.candidates(...a),
      graphNeighbors: (...a) => port.graphNeighbors(...a),
      recordTurn: async () => { throw new Error("disk full"); },
    };
    // 前提：记录正常时，这一轮在共享会话里既有会话记忆，也有提问人自己的个人记忆
    const ok = await knowledgeMemoryFor(port, { orgId: ORG_ID, userId: "u-owner", threadId: fx.S, query: Q, runId: "run-f13-fail-ok" }, log);
    expect(ok).toContain("客户 A 的合同在法务那里");
    expect(ok).toContain(DEMAND);
    // 记录写不成 ⇒ 抽取那一侧的闸门（项目会话里用过个人记忆的回答不抽）看不见这一轮 ⇒ 个人条目不进模型材料
    const memory = await knowledgeMemoryFor(failing, { orgId: ORG_ID, userId: "u-owner", threadId: fx.S, query: Q, runId: "run-f13-fail" }, log);
    expect(memory).toContain("客户 A 的合同在法务那里");
    expect(memory).not.toContain(DEMAND);
    expect(logs).toContain("knowledge recall could not be recorded for this turn");
    expect(logs).toContain("knowledge recall not recorded, dropping personal-space items from this turn");
  });

  it("失效只看 revoked_at 也要生效：revoked_at 有值、状态没改的结论同样不再引用", async () => {
    await asOwner((c) => c.query("UPDATE claims SET revoked_at = now() WHERE id = $1", [fx.personalClaimId]));
    try {
      expect((await read(fx.B, "ans-run-f13-b")).recalled.map((r) => r.claimId)).not.toContain(fx.personalClaimId);
    } finally {
      await asOwner((c) => c.query("UPDATE claims SET revoked_at = NULL WHERE id = $1", [fx.personalClaimId]));
    }
  });

  it("那条记忆后来被忘掉 ⇒ 之前那条回答下方也不再引用它", async () => {
    await asOwner((c) => c.query(
      "UPDATE claims SET status = 'superseded', revoked_at = now(), revocation_reason = 'user_revoked' WHERE id = $1", [fx.personalClaimId]));
    expect((await read(fx.B, "ans-run-f13-b")).recalled).toEqual([]);
  });
});


it("recalls and cites published organization knowledge without crossing organization or personal memory boundaries", async () => {
  const otherOrg = `${ORG}-other-tenant`;
  await resetOrgs(otherOrg);
  await seedOrg({ orgId: otherOrg, projectId: `${otherOrg}-project` });
  const statement = "红松供应链审查由采购委员会每周三主持";
  const query = "红松供应链审查由谁主持";
  const publishedId = `${ORG}-published`;
  const expiredId = `${ORG}-org-expired`;
  const proposedId = `${ORG}-org-proposed`;
  const foreignId = `${otherOrg}-published`;
  const projectId = `${ORG}-p`;
  await asOwner(async (client) => {
    for (const row of [
      [publishedId, ORG, "org", ORG, "accepted", statement, null],
      [expiredId, ORG, "org", ORG, "accepted", "红松供应链审查由旧委员会主持", "2024-01-01"],
      [proposedId, ORG, "org", ORG, "proposed", "红松供应链审查还没确定负责人", null],
      [foreignId, otherOrg, "org", otherOrg, "accepted", "红松供应链审查由其他组织主持", null],
      [`${ORG}-project-copy`, ORG, "project", projectId, "accepted", statement, null],
    ]) {
      await client.query(`INSERT INTO claims
        (id, org_id, scope_kind, scope_id, status, statement, tsv, claim_kind, created_by, valid_to)
        VALUES ($1,$2,$3,$4,$5,$6,wsx_tsvector($6),'decision','human',$7)`, row);
    }
    await client.query(`INSERT INTO ontology_objects (id, org_id, scope_kind, scope_id, name, aliases, object_kind, created_by)
      VALUES ($2,$1,'org',$1,'红松供应链','{}','concept','human')`, [ORG, `${ORG}-org-subject`]);
    await client.query(`INSERT INTO ontology_edges (id, org_id, scope_kind, scope_id, src_kind, src_id, dst_kind, dst_id, relation, created_by)
      VALUES ($4,$1,'org',$1,'claim',$2,'object',$3,'about','human')`, [ORG, publishedId, `${ORG}-org-subject`, `${ORG}-org-edge`]);
  });
  const own = await port.candidates(ORG_ID, "u-owner", fx.B, query);
  expect(own.claims.filter((entry) => entry.scope === "org").map((entry) => entry.id)).toEqual([publishedId]);
  expect(own.objects.some(({ id }) => id === `${ORG}-org-subject`)).toBe(true);
  const sameProject = await port.candidates(ORG_ID, "u-owner", fx.S, query);
  expect(sameProject.claims.filter((entry) => entry.statement === statement).map((entry) => entry.scope)).toEqual(["project"]);
  expect((await port.candidates(ORG_ID, "nonmember", fx.S, query)).claims.some((entry) => entry.scope === "org")).toBe(false);
  expect((await port.candidates(ORG_ID, "u-owner", fx.B)).claims.some((entry) => entry.scope === "org")).toBe(false);

  const runId = `${ORG}-org-run`;
  const memory = await knowledgeMemoryFor(port, { orgId: ORG_ID, userId: "u-owner", threadId: fx.B, query, runId }, log);
  expect(memory).toContain("来自组织记忆，已发布");
  expect(memory).toContain(statement);
  const answerId = `ans-${runId}`;
  await addChatMessage({ orgId: ORG, id: answerId, threadId: fx.B, body: statement, authorId: "agent-1", authorKind: "agent", agentId: "agent-1" });
  await asOwner((client) => client.query("UPDATE chat_messages SET agent_run_id = $1 WHERE id = $2", [runId, answerId]));
  const history = await read(fx.B, answerId);
  expect(history.recalled).toEqual(expect.arrayContaining([expect.objectContaining({ claimId: publishedId, scope: "org" })]));
  expect(history.cited).toContain(publishedId);
  await asOwner((client) => client.query("UPDATE claims SET valid_to = now() WHERE org_id = $1 AND id = $2", [ORG, publishedId]));
  expect((await read(fx.B, answerId)).recalled.some(({ claimId }) => claimId === publishedId)).toBe(false);
});


it("stops presenting saved references when their valid interval ends or a task is dropped", async () => {
  const referenceId = `${ORG}-current-lifecycle`;
  const taskId = `${ORG}-task-lifecycle`;
  const runId = `${ORG}-run-lifecycle`;
  const answerId = `${ORG}-answer-lifecycle`;
  const text = "北极星审批由运营经理负责";
  const task = "北极星审批前需要补齐签字";
  await asOwner(async (client) => {
    await client.query(`INSERT INTO claims (id, org_id, scope_kind, scope_id, status, statement, tsv, claim_kind, created_by, valid_from)
      VALUES ($1,$2,'chat_session',$3,'accepted',$4,wsx_tsvector($4),'fact','human',now() - interval '1 day')`, [referenceId, ORG, fx.B, text]);
    await client.query(`INSERT INTO claims (id, org_id, scope_kind, scope_id, status, statement, tsv, claim_kind, created_by, todo_state)
      VALUES ($1,$2,'chat_session',$3,'accepted',$4,wsx_tsvector($4),'todo','human','open')`, [taskId, ORG, fx.B, task]);
  });
  await port.recordTurn(ORG_ID, { runId, threadId: fx.B, userId: "u-owner", graphDegraded: false,
    items: [referenceId, taskId].map((claimId) => ({ claimId, channels: ["fts"], retrievalReasons: ["recall"], score: 1, graphPath: null })) });
  await addChatMessage({ orgId: ORG, id: answerId, threadId: fx.B, body: `${text}。${task}`, authorId: "agent-1", authorKind: "agent", agentId: "agent-1" });
  await asOwner((client) => client.query("UPDATE chat_messages SET agent_run_id = $1 WHERE id = $2", [runId, answerId]));
  expect((await read(fx.B, answerId)).recalled.map(({ claimId }) => claimId)).toEqual([referenceId, taskId]);
  await asOwner(async (client) => {
    await client.query("UPDATE claims SET valid_to = now() WHERE id = $1", [referenceId]);
    await client.query("UPDATE claims SET todo_state = 'dropped' WHERE id = $1", [taskId]);
  });
  expect((await read(fx.B, answerId)).recalled).toEqual([]);
});
