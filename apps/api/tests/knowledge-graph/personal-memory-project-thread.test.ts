/**
 * issue #4284（人类决定 2026-09-26）—— 个人记忆也用于**项目会话**里提问者本人的回答，但绝不向项目里的其他成员暴露。
 *
 * 走真实链路（kg-e2e-fixtures.ts 文件头：完整应用、真受理、真抽取 tick、生产同款 PgKnowledgeRecall、真写回、真 GET）：
 *   - A、B 同组织、同项目；各自在个人会话里说出一条决定 → 确认 → 存入各自的个人空间；
 *     A 另有一条存入个人空间后又撤掉的决定（F07 级联，个人空间那条随之失效）。
 *   - A 在共享项目会话 S 里说「开始写报告吧」：本人个人空间的决定（决定类强制召回）进了**这一轮**的模型材料、
 *     turn memory 里 scope = personal；B 的不进，撤掉的不进。
 *   - B 读 A 这一轮的记忆（回答下方的引用）、会话知识面板、来源抽屉：拿不到 A 个人结论的原文、id、出处标签；
 *     来源抽屉与「不存在」逐字相同。
 *   - 对称：B 在 S 里问，只召回 B 自己的；A 读 B 那一轮同样干净。
 *
 * 库里 `kg_turn_recalls` 照实记着 A 那一轮用到了 A 的个人结论（A 自己回看要用）；挡住 B 的是**读侧按查看者过滤**
 * （pg-knowledge-read.ts readTurnRecall：个人空间条目只给「这一轮的提问者本人」看，且 RLS 只放本人的 personal 行）。
 *
 * 已知取舍（usecases.md「已决：个人记忆用于项目会话」）：模型写出来的**回答正文**对项目成员可见，可能复述 A 的
 * 个人记忆——这里的回环模型就会照抄，所以本文件不对回答正文做「B 看不到」的断言，只断言结构化的记忆读路径。
 * round 7 收口：这条回答**不会再被抽取**成 S 的共享结论（末两条：闸门挡住用过个人记忆的回答、不误伤没用过的）。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { knowledgeGraph as KG } from "@repo/contracts";
import { runExtractionTick } from "../../src/application/knowledge-graph/extract-message-knowledge";
import { toOrgId } from "../../src/domain/org-id";
import { addChatMessage, addChatThread } from "../support/chat-db";
import { addOrgMember, addProjectMember, asOwner, resetOrgs, seedOrg } from "../support/db";
import {
  client, memoryPath, projectGraph, publishAgent, sourcesPath, startApp, turn,
  type Client, type E2eApp, type HttpResult, type ThreadKnowledgeBody, type Turn, type TurnMemoryBody,
} from "./kg-e2e-fixtures";
import { enableExtraction, extractionDeps, loopbackModel } from "./kg-extraction-fixtures";

const ORG = "org-kg-i4284-project-personal";
const PROJECT = `${ORG}-p`;
const USER_A = "u-i4284-a";
const USER_B = "u-i4284-b";
const AGENT = "agent-i4284";
const A1 = "thr-i4284-a1";
const B1 = "thr-i4284-b1";
const S = "thr-i4284-s";
const USER_C = "u-i4284-c";
const S2 = "thr-i4284-s2";

const A_DECISION = "我决定关注 211 高校";
const B_DECISION = "我决定关注 985 高校";
const A_REVOKED = "我决定每周五开例会";
const UNRELATED = "开始写报告吧";
/** 事实而不是决定：决定会被 #4283 自动记进 C 的个人空间，那样这一轮就用到了个人记忆。 */
const C_FACT = "项目名单里是 C9 高校";
/** round 7：groundedModel 的回答都以这句开头；抽取回环模型见到它就从回答里抽出 ANSWER_CLAIM。 */
const ANSWER_KEY = "根据之前的对话";
const ANSWER_CLAIM = "报告按之前记下的方向写";
const answerReply = JSON.stringify({
  entities: [], claims: [{ statement: ANSWER_CLAIM, kind: "fact", confidence: 0.9, about: [], decidedBy: null, quote: ANSWER_KEY }],
});

const decisionReply = (statement: string) => JSON.stringify({
  entities: [],
  claims: [{ statement, kind: "decision", confidence: 0.9, about: [], decidedBy: null, quote: statement }],
});

let e: E2eApp;
let a: Client;
let b: Client;
const ids: { aPersonal: string; aSource: string; bPersonal: string; bSource: string; aRevokedPersonal: string } = {
  aPersonal: "", aSource: "", bPersonal: "", bSource: "", aRevokedPersonal: "",
};
let aTurn: Turn;
let bTurn: Turn;

async function settle(extra: ReadonlyArray<readonly [string, string]> = []): Promise<void> {
  const { model } = loopbackModel([
    ...extra,
    [A_DECISION, decisionReply(A_DECISION)], [B_DECISION, decisionReply(B_DECISION)], [A_REVOKED, decisionReply(A_REVOKED)],
    [C_FACT, decisionReply(C_FACT).replace('"decision"', '"fact"')],
  ]);
  const deps = extractionDeps(e.db, model, ORG);
  for (let i = 0; i < 50; i += 1) {
    const r = await runExtractionTick(deps);
    expect(r.failed).toBe(0);
    if (r.processed === 0) break;
  }
  await projectGraph(e);
}

/** 会话里那条结论：确认 → 存入本人个人空间；返回 [会话结论 id, 个人空间副本 id]。 */
async function confirmAndPromote(api: Client, threadId: string, statement: string): Promise<[string, string]> {
  const k = await api.get<ThreadKnowledgeBody>(`/knowledge-graph/threads/${threadId}`);
  expect(k.status, JSON.stringify(k.body)).toBe(200);
  const c = k.body.claims.find((x) => x.statement === statement);
  expect(c, `会话 ${threadId} 里应抽出「${statement}」`).toBeDefined();
  const confirm = await api.post(`/knowledge-graph/threads/${threadId}/actions`, {
    basedOnRevision: k.body.revision, action: { type: "confirmClaims", claimIds: [c!.id] },
  });
  expect(confirm.status, JSON.stringify(confirm.body)).toBe(200);
  const promoted = await api.post<{ results: Array<{ claimId: string; personalClaimId?: string }> }>(
    `/knowledge-graph/threads/${threadId}/promote`, { claimIds: [c!.id] });
  expect(promoted.status, JSON.stringify(promoted.body)).toBe(200);
  const personal = promoted.body.results[0]?.personalClaimId;
  expect(personal).toEqual(expect.any(String));
  return [c!.id, personal!];
}

/** 一段载荷里不得出现的东西：别人个人空间结论的原文、个人空间 id、它来源的会话结论 id、出处标签。 */
function expectNoTrace(label: string, payload: unknown, secrets: readonly string[]): void {
  const text = JSON.stringify(payload ?? null);
  for (const s of secrets) expect(text.includes(s), `${label} 泄漏了「${s}」：${text}`).toBe(false);
}
const stripTrace = (x: unknown) => ({ ...(x as Record<string, unknown>), traceId: undefined });
async function expectSameAsMissing(label: string, got: HttpResult, missing: HttpResult): Promise<void> {
  expect(got.status, label).toBe(404);
  expect(missing.status, `${label}（不存在对照）`).toBe(404);
  expect(stripTrace(got.body), label).toEqual(stripTrace(missing.body));
}

const aSecrets = () => [A_DECISION, ids.aPersonal, ids.aSource, A1, "来自个人空间知识"];
const bSecrets = () => [B_DECISION, ids.bPersonal, ids.bSource, B1, "来自个人空间知识"];

beforeAll(async () => {
  e = await startApp();
  await resetOrgs(ORG);
  await seedOrg({ orgId: ORG, projectId: PROJECT });
  await enableExtraction(ORG);
  for (const u of [USER_A, USER_B, USER_C]) {
    await addOrgMember(ORG, u, "consultant", null);
    await addProjectMember(ORG, PROJECT, u, "facilitator", null);
  }
  await publishAgent(ORG, AGENT, USER_A);
  await addChatThread({ orgId: ORG, id: A1, projectId: null, visibilityScope: "private", createdBy: USER_A, title: A1 });
  await addChatThread({ orgId: ORG, id: B1, projectId: null, visibilityScope: "private", createdBy: USER_B, title: B1 });
  await addChatThread({ orgId: ORG, id: S, projectId: PROJECT, visibilityScope: "plenary", createdBy: USER_A, title: "项目群聊" });
  await addChatThread({ orgId: ORG, id: S2, projectId: PROJECT, visibilityScope: "plenary", createdBy: USER_C, title: "项目群聊 2" });
  a = client(e, USER_A, ORG);
  b = client(e, USER_B, ORG);
}, 180_000);

afterAll(async () => {
  await e?.app.close();
});

describe("issue #4284: 个人记忆用于项目会话里本人的回答，不向其他成员暴露", () => {
  it("准备：A、B 各把一条决定存入个人空间；A 另有一条存入后又撤掉", async () => {
    await addChatMessage({ orgId: ORG, id: "m-i4284-a1", threadId: A1, body: `${A_DECISION}。`, authorId: USER_A });
    await addChatMessage({ orgId: ORG, id: "m-i4284-a1r", threadId: A1, body: `${A_REVOKED}。`, authorId: USER_A });
    await addChatMessage({ orgId: ORG, id: "m-i4284-b1", threadId: B1, body: `${B_DECISION}。`, authorId: USER_B });
    await settle();
    [ids.aSource, ids.aPersonal] = await confirmAndPromote(a, A1, A_DECISION);
    [ids.bSource, ids.bPersonal] = await confirmAndPromote(b, B1, B_DECISION);
    const [revokedSource, revokedPersonal] = await confirmAndPromote(a, A1, A_REVOKED);
    ids.aRevokedPersonal = revokedPersonal;
    // 在原会话里撤掉 ⇒ F07 级联把个人空间那条一起收掉
    const k = await a.get<ThreadKnowledgeBody>(`/knowledge-graph/threads/${A1}`);
    const revoke = await a.post(`/knowledge-graph/threads/${A1}/actions`, {
      basedOnRevision: k.body.revision, action: { type: "revokeClaim", claimId: revokedSource, reason: "不开了" },
    });
    expect(revoke.status, JSON.stringify(revoke.body)).toBe(200);
    await projectGraph(e);
    const rows = await asOwner(async (c) => (await c.query<{ id: string; scope_id: string; live: boolean }>(
      `SELECT id, scope_id, (revoked_at IS NULL AND status <> 'superseded') AS live FROM claims
        WHERE org_id = $1 AND scope_kind = 'personal' ORDER BY id`, [ORG])).rows);
    expect(rows).toEqual(expect.arrayContaining([
      { id: ids.aPersonal, scope_id: USER_A, live: true },
      { id: ids.bPersonal, scope_id: USER_B, live: true },
      { id: ids.aRevokedPersonal, scope_id: USER_A, live: false },
    ]));
  }, 120_000);

  it("候选集（PB11 / #8950）：共享项目会话里 A 与 B 均不加载任何 personal（L1）私人结论", async () => {
    const ca = await e.recall.candidates(toOrgId(ORG), USER_A, S);
    expect(ca.claims.filter((c) => c.scope === "personal")).toEqual([]);
    const cb = await e.recall.candidates(toOrgId(ORG), USER_B, S);
    expect(cb.claims.filter((c) => c.scope === "personal")).toEqual([]);
  });

  it("A 在共享项目会话里提问（PB11 / #8950）：A 的个人决定绝不进入共享会话的模型提示、回复正文或引用", async () => {
    aTurn = await turn(e, a, ORG, S, UNRELATED, AGENT);
    expect(aTurn.memory ?? "").not.toContain(A_DECISION);
    expect(aTurn.memory ?? "").not.toContain(B_DECISION);
    expect(aTurn.memory ?? "").not.toContain(A_REVOKED);
    expect(aTurn.answer).not.toContain(A_DECISION);

    const r = await a.get<TurnMemoryBody>(memoryPath(S, aTurn.answerId));
    expect(r.status).toBe(200);
    const parsed = KG.knowledgeGraph.getTurnMemory.out.safeParse(r.body);
    expect(parsed.success, parsed.success ? "" : JSON.stringify(parsed.error.issues)).toBe(true);
    expect(r.body.recalled).toEqual([]);
    // 本人在自己视角下点个人来源抽屉仍可读自己的个人条目（个人资产未删，只是不进共享会话）
    const src = await a.get<{ claim: { id: string } }>(sourcesPath(ids.aPersonal));
    expect(src.status, JSON.stringify(src.body)).toBe(200);
    expect(src.body.claim.id).toBe(ids.aPersonal);
  }, 120_000);

  it("隐私：B 读 A 这一轮的记忆 / 引用、会话知识面板、来源抽屉 ⇒ 没有 A 个人结论的原文、id、出处标签", async () => {
    const mem = await b.get<TurnMemoryBody>(memoryPath(S, aTurn.answerId));
    expect(mem.status).toBe(200);
    const parsed = KG.knowledgeGraph.getTurnMemory.out.safeParse(mem.body);
    expect(parsed.success, parsed.success ? "" : JSON.stringify(parsed.error.issues)).toBe(true);
    expect(mem.body.recalled).toEqual([]);
    expectNoTrace("B 读 A 这一轮的记忆", mem.body, aSecrets());

    const panel = await b.get<ThreadKnowledgeBody>(`/knowledge-graph/threads/${S}`);
    expect(panel.status).toBe(200);
    expect(panel.body.claims.every((c) => c.scope.kind === "chat_session")).toBe(true);
    expectNoTrace("B 读 S 的知识面板", panel.body, aSecrets());

    const extraction = await b.get(`/knowledge-graph/threads/${S}/messages/${aTurn.answerId}/extraction`);
    expect(extraction.status).toBe(200);
    expectNoTrace("B 读 A 回答的抽取反馈", extraction.body, aSecrets());

    for (const id of [ids.aPersonal, ids.aSource]) {
      const got = await b.get(sourcesPath(id));
      expectNoTrace(`B 打开来源 ${id}`, got.body, aSecrets());
      await expectSameAsMissing(`B 打开来源 ${id}`, got, await b.get(sourcesPath("clm-no-such")));
    }
  });

  it("对称：B 在共享项目会话里问，同样零召回个人记忆；A 读 B 那一轮同样干净", async () => {
    bTurn = await turn(e, b, ORG, S, UNRELATED, AGENT);
    expect(bTurn.memory ?? "").not.toContain(B_DECISION);
    expect(bTurn.memory ?? "").not.toContain(A_DECISION);
    expect(bTurn.answer).not.toContain(B_DECISION);
    const own = await b.get<TurnMemoryBody>(memoryPath(S, bTurn.answerId));
    expect(own.body.recalled).toEqual([]);
    expectNoTrace("B 读自己这一轮", own.body, [...aSecrets(), ...bSecrets()]);

    const cross = await a.get<TurnMemoryBody>(memoryPath(S, bTurn.answerId));
    expect(cross.status).toBe(200);
    expect(cross.body.recalled).toEqual([]);
    expectNoTrace("A 读 B 这一轮的记忆", cross.body, bSecrets());
    await expectSameAsMissing("A 打开 B 的个人来源", await a.get(sourcesPath(ids.bPersonal)), await a.get(sourcesPath("clm-no-such")));
  }, 120_000);

  it("被塞进共享会话那一轮的个人条目（记录层被污染）：无论本人还是其他成员在共享会话下均读不到", async () => {
    // 模拟记录层被污染：往 B 那一轮的召回记录里强行写入/追加 A 与 B 的个人结论 id
    await asOwner((c) => c.query(
      `INSERT INTO kg_turn_recalls (run_id, org_id, thread_id, requester_user_id, items, graph_degraded, degraded_channels)
       VALUES ($3, $1, $4, $5, $2::jsonb, false, '{}'::text[])
       ON CONFLICT (run_id) DO UPDATE SET items = kg_turn_recalls.items || EXCLUDED.items`,
      [
        ORG,
        JSON.stringify([
          { claimId: ids.aPersonal, channels: ["claim"], retrievalReasons: ["recall"], score: 0, graphPath: null },
          { claimId: ids.bPersonal, channels: ["claim"], retrievalReasons: ["recall"], score: 0, graphPath: null },
        ]),
        bTurn.runId,
        S,
        USER_B,
      ],
    ));
    const byA = await a.get<TurnMemoryBody>(memoryPath(S, bTurn.answerId));
    expect(byA.body.recalled).toEqual([]);
    expectNoTrace("A 读被污染的 B 那一轮", byA.body, [...bSecrets(), A_DECISION, ids.aPersonal]);
    const byB = await b.get<TurnMemoryBody>(memoryPath(S, bTurn.answerId));
    expect(byB.body.recalled).toEqual([]);
    expectNoTrace("B 读被污染的自己那一轮", byB.body, [A_DECISION, ids.aPersonal, B_DECISION, ids.bPersonal]);
  });

  it("个人会话行为不变：A 回自己的个人会话问，照常召回个人空间", async () => {
    const t = await turn(e, a, ORG, A1, UNRELATED, AGENT);
    expect(t.memory).toContain(A_DECISION);
    expect(t.memory).not.toContain(B_DECISION);
    expect(t.memory).not.toContain(A_REVOKED);
  }, 120_000);

  /*
   * round 7（#4284 收口纵深防御）：即使某轮共享项目会话的 kg_turn_recalls 含有非本会话的个人条目（如历史遗留或污染行），
   * 抽取闸门仍跳过该 agent 回答，不将其沉淀为 S 的共享结论。
   */
  const evidenceFrom = (messageId: string) => asOwner(async (c) => (await c.query<{ scope_kind: string; scope_id: string; statement: string }>(
    `SELECT c.scope_kind, c.scope_id, c.statement FROM claim_message_evidence e JOIN claims c ON c.id = e.claim_id AND c.org_id = e.org_id
      WHERE e.org_id = $1 AND e.message_id = $2`, [ORG, messageId])).rows);
  const queued = (messageId: string) => asOwner(async (c) => (await c.query(
    "SELECT 1 FROM kg_extraction_queue WHERE org_id = $1 AND message_id = $2", [ORG, messageId])).rowCount);

  it("纵深防御闸门：若共享项目会话某轮召回记录含外部个人记忆，抽取不从该回答产出任何 S 的结论；任务完成、不留在队列里", async () => {
    await asOwner((c) => c.query(
      `INSERT INTO kg_turn_recalls (run_id, org_id, thread_id, requester_user_id, items, graph_degraded, degraded_channels)
       VALUES ($3, $1, $4, $5, $2::jsonb, false, '{}'::text[])
       ON CONFLICT (run_id) DO UPDATE SET items = EXCLUDED.items`,
      [ORG, JSON.stringify([{ claimId: ids.aPersonal, channels: ["claim"], retrievalReasons: ["recall"], score: 0, graphPath: null }]), aTurn.runId, S, USER_A],
    ));
    expect(await queued(aTurn.answerId), "前提：回答确实被排进了抽取队列").toBe(1);
    await settle([[ANSWER_KEY, answerReply]]);
    expect(await queued(aTurn.answerId), "跳过也要完成任务，不重试").toBe(0);
    expect(await queued(bTurn.answerId)).toBe(0);
    expect(await evidenceFrom(aTurn.answerId)).toEqual([]);
    expect(await evidenceFrom(bTurn.answerId)).toEqual([]);
    const panel = await b.get<ThreadKnowledgeBody>(`/knowledge-graph/threads/${S}`);
    expect(panel.status).toBe(200);
    expect(panel.body.claims.map((c) => c.statement)).not.toContain(ANSWER_CLAIM);
    expectNoTrace("B 读 S 的知识面板（抽取之后）", panel.body, [A_DECISION, ids.aPersonal]);
    // 个人会话照旧：A 在自己个人会话里的那条回答（也用了个人记忆）照常抽取
    const [personalAnswer] = await asOwner(async (c) => (await c.query<{ id: string }>(
      `SELECT id FROM chat_messages WHERE org_id = $1 AND thread_id = $2 AND author_kind = 'agent' ORDER BY created_at DESC LIMIT 1`, [ORG, A1])).rows);
    expect(await evidenceFrom(personalAnswer!.id)).toEqual(expect.arrayContaining([
      { scope_kind: "chat_session", scope_id: A1, statement: ANSWER_CLAIM },
    ]));
  }, 120_000);

  it("闸门不误伤：项目会话里没用到任何个人记忆的回答照常抽取", async () => {
    await addChatMessage({ orgId: ORG, id: "m-i4284-c1", threadId: S2, body: `${C_FACT}。`, authorId: USER_C });
    await settle();
    const c = client(e, USER_C, ORG);
    const t = await turn(e, c, ORG, S2, C_FACT, AGENT);
    expect(t.memory, "前提：这一轮召回了 S2 自己的结论").toContain(C_FACT);
    const [stored] = await asOwner(async (q) => (await q.query<{ items: Array<{ claimId: string }> }>(
      "SELECT items FROM kg_turn_recalls WHERE org_id = $1 AND run_id = $2", [ORG, t.runId])).rows);
    expect(stored!.items.length, "前提：这一轮有召回记录（闸门真的查到了条目，不是空转）").toBeGreaterThan(0);
    expect(t.answer).toContain(ANSWER_KEY);
    await settle([[ANSWER_KEY, answerReply]]);
    expect(await queued(t.answerId)).toBe(0);
    expect(await evidenceFrom(t.answerId)).toEqual([{ scope_kind: "chat_session", scope_id: S2, statement: ANSWER_CLAIM }]);
  }, 120_000);
});
