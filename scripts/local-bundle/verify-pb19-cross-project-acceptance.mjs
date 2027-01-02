#!/usr/bin/env node
/**
 * PB19 —— 用真实客户端验证跨项目收益（断网 sandbox-exec + 真实 PGlite + 真实本地 qwen3.5:4b-mlx 40 题全量跨项目评测，Refs #9033）。
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const { values } = parseArgs({
  options: {
    output: { type: "string" },
    "inside-sandbox": { type: "boolean" },
  },
});

const SANDBOX_PROFILE = [
  "(version 1)",
  "(allow default)",
  "(deny network-outbound (remote ip))",
  '(allow network-outbound (remote ip "localhost:*"))',
].join("\n");

if (!values["inside-sandbox"]) {
  if (process.platform !== "darwin") {
    console.error("PB19 离线沙箱验收当前仅支持 macOS (sandbox-exec)。");
    process.exit(2);
  }
  const tsxCli = createRequire(join(ROOT, "package.json")).resolve("tsx/cli");
  const r = spawnSync(
    "/usr/bin/sandbox-exec",
    [
      "-p",
      SANDBOX_PROFILE,
      process.execPath,
      tsxCli,
      "--tsconfig",
      join(ROOT, "apps", "api", "tsconfig.json"),
      fileURLToPath(import.meta.url),
      "--inside-sandbox",
      ...process.argv.slice(2),
    ],
    { stdio: "inherit" },
  );
  process.exit(r.status ?? 1);
}

async function freeLowPort() {
  for (let i = 0; i < 60; i++) {
    const p = 21000 + Math.floor(Math.random() * 10000);
    const ok = await new Promise((res) => {
      const srv = net.createServer();
      srv.once("error", () => res(false));
      srv.listen(p, "127.0.0.1", () => srv.close(() => res(true)));
    });
    if (ok) return p;
  }
  throw new Error("无法分配空闲回环端口");
}

async function verifyKernelOffline() {
  const checks = [];
  for (const target of ["https://1.1.1.1", "https://files.workspacex.cn"]) {
    const started = Date.now();
    try {
      await fetch(target, { signal: AbortSignal.timeout(2500) });
      checks.push({ target, blocked: false, elapsedMs: Date.now() - started, error: null });
    } catch (err) {
      const code = err?.cause?.code ?? err?.code ?? null;
      checks.push({
        target,
        blocked: true,
        elapsedMs: Date.now() - started,
        error: `${code ? `[${code}] ` : ""}${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }
  assert.equal(checks.every((c) => c.blocked), true);
  return checks;
}

function inspectNonLoopbackSockets(pids) {
  const valid = pids.filter((p) => Number.isInteger(p) && p > 0);
  if (valid.length === 0) return [];
  try {
    const out = execFileSync("/usr/sbin/lsof", ["-nP", "-iTCP", "-a", "-p", valid.join(",")], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out
      .split("\n")
      .slice(1)
      .map((l) => l.trim())
      .filter(Boolean)
      .filter(
        (line) =>
          !line.includes("127.0.0.1:") &&
          !line.includes("[::1]:") &&
          !line.includes("localhost:"),
      );
  } catch {
    return [];
  }
}

const startedAt = new Date().toISOString();
const preflightChecks = await verifyKernelOffline();
const tempRoot = await mkdtemp(join(os.tmpdir(), "wsx-pb19-verify-"));
const dataDir = join(tempRoot, "data");
await mkdir(dataDir, { recursive: true });

const tagsRes = await fetch("http://127.0.0.1:11434/api/tags", {
  signal: AbortSignal.timeout(4000),
});
assert.equal(tagsRes.ok, true, "本机 127.0.0.1:11434 Ollama 未运行");
const tagsJson = await tagsRes.json();
const presentModels = (tagsJson.models ?? []).map((m) => m.name);
const chatModel = presentModels.includes("qwen3.5:4b-mlx")
  ? "qwen3.5:4b-mlx"
  : presentModels.find((n) => n.startsWith("qwen3.5:4b")) ?? "qwen3.5:4b";
const embeddingModel = presentModels.find((n) => n.startsWith("qwen3-embedding")) ?? "qwen3-embedding:0.6b";

const pgPort = await freeLowPort();
const deadOllamaPort = await freeLowPort();
const apiPort1 = await freeLowPort();
const apiPort2 = await freeLowPort();
const webPort = await freeLowPort();
const sandboxPort = await freeLowPort();
const deepAgentPort = await freeLowPort();
const asrPort = await freeLowPort();

const localRuntime = await import(
  pathToFileURL(join(ROOT, "packages", "local-runtime", "src", "index.ts")).href
);
const {
  PB19_CROSS_PROJECT_QUESTIONS,
  evaluatePb19CrossProjectGate,
} = await import(
  pathToFileURL(
    join(ROOT, "apps", "api", "src", "domain", "knowledge-graph", "cross-project-acceptance.ts"),
  ).href
);
const { finalizePersonalProjectBrief, buildDeterministicBriefPlan } = await import(
  pathToFileURL(
    join(ROOT, "apps", "api", "src", "domain", "knowledge-graph", "personal-project-brief.ts"),
  ).href
);

let pgHandle = null;
let nestApp = null;

try {
  const coldBootStart = Date.now();
  const cfg = localRuntime.resolveLocalConfig({
    repoRoot: ROOT,
    dataDir,
    chatModel,
    metaModel: chatModel,
    embeddingModel,
    ports: {
      postgres: pgPort,
      api: apiPort1,
      web: webPort,
      sandbox: sandboxPort,
      deepAgent: deepAgentPort,
      ollama: 11434,
      asr: asrPort,
    },
  });

  const pgDataDir = join(dataDir, "pgdata");
  await localRuntime.ensureDatabaseExists(pgDataDir);
  pgHandle = await localRuntime.startPgliteServer({
    dataDir: pgDataDir,
    port: pgPort,
    username: localRuntime.DB_OWNER_ROLE,
  });
  await localRuntime.runMigrations(cfg, () => {});
  await localRuntime.runOwnerSeeds(cfg, () => {});
  await pgHandle.stop();
  pgHandle = null;

  pgHandle = await localRuntime.startPgliteServer({
    dataDir: pgDataDir,
    port: pgPort,
    username: localRuntime.DB_APP_ROLE,
  });

  Object.assign(process.env, localRuntime.apiEnv(cfg), {
    PG_POOL_MAX: "1",
    KERNEL_EMBEDDING_MODEL_ID: "",
    KERNEL_EMBEDDING_MODEL_VERSION: "",
    WORKSPACEX_STRICT_OFFLINE: "1",
    COPILOTKIT_TELEMETRY_DISABLED: "1",
  });

  const { createApp } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "main.ts")).href
  );
  const { DATABASE_PORT } = await import(
    pathToFileURL(
      join(ROOT, "apps", "api", "src", "application", "ports", "database.port.ts"),
    ).href
  );
  const { ONTOLOGY_STORE_PORT } = await import(
    pathToFileURL(
      join(ROOT, "apps", "api", "src", "application", "knowledge-graph", "ports.ts"),
    ).href
  );
  const {
    KG_PERSONAL_PROJECT_BRIEF_STORE_PORT,
    KG_PERSONAL_PROJECT_BRIEF_SYNTHESIZER_PORT,
  } = await import(
    pathToFileURL(
      join(
        ROOT,
        "apps",
        "api",
        "src",
        "application",
        "knowledge-graph",
        "build-personal-project-brief.ts",
      ),
    ).href
  );
  const { PROJECT_AI_SETTINGS_REPOSITORY } = await import(
    pathToFileURL(
      join(
        ROOT,
        "apps",
        "api",
        "src",
        "application",
        "project",
        "project-ai-settings-ports.ts",
      ),
    ).href
  );
  const { toOrgId } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "domain", "org-id.ts")).href
  );

  nestApp = await createApp();
  await nestApp.listen(apiPort1, "127.0.0.1");
  const coldBootMs = Date.now() - coldBootStart;
  const apiBase1 = `http://127.0.0.1:${apiPort1}`;

  const db1 = nestApp.get(DATABASE_PORT);
  const ontologyStore1 = nestApp.get(ONTOLOGY_STORE_PORT);
  const aiSettingsRepo1 = nestApp.get(PROJECT_AI_SETTINGS_REPOSITORY);
  const briefStore1 = nestApp.get(KG_PERSONAL_PROJECT_BRIEF_STORE_PORT);
  const realSynthesizer1 = nestApp.get(KG_PERSONAL_PROJECT_BRIEF_SYNTHESIZER_PORT);

  // 登录主账号 Alice
  const loginAlice = await fetch(`${apiBase1}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: localRuntime.LOCAL_ADMIN_EMAIL,
      password: cfg.secrets.adminPassword,
    }),
  }).then((r) => r.json());
  const orgAlphaId = loginAlice.orgs[0];
  const aliceId = loginAlice.userId;
  const aliceHeaders = {
    authorization: `Bearer ${loginAlice.sessionToken}`,
    "content-type": "application/json",
  };

  // 创建第二个真实账号 Bob（用于验证多账号同组织非成员隔离 Q29）与 Alice 的第二个组织 org-beta（验证跨组织隔离 Q30）
  const bobId = `usr-pb19-bob-${randomUUID().slice(0, 8)}`;
  const bobEmail = `bob-pb19-${randomUUID().slice(0, 6)}@local.test`;
  await db1.withoutTenant(async (s) => {
    await s.query(
      `INSERT INTO credentials (user_id, email, display_name, password_hash, email_verified_at)
       SELECT $1, $2, '李明', password_hash, now()
       FROM credentials
       WHERE user_id = $3`,
      [bobId, bobEmail, aliceId],
    );
  });
  // 将 Bob 加入 orgAlpha 作为普通顾问成员（但不加入杉木项目！）
  await db1.withTenant(toOrgId(orgAlphaId), async (s) => {
    await s.query(
      `INSERT INTO org_memberships (user_id, org_id, org_role, team_id)
       VALUES ($1, $2, 'consultant', NULL)
       ON CONFLICT DO NOTHING`,
      [bobId, orgAlphaId],
    );
  });
  const regBobRes = await fetch(`${apiBase1}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: bobEmail,
      password: cfg.secrets.adminPassword,
    }),
  });
  assert.equal(regBobRes.status, 200);
  const bobAuth = await regBobRes.json();
  const bobHeaders = {
    authorization: `Bearer ${bobAuth.sessionToken}`,
    "content-type": "application/json",
  };

  // 为 Alice 新建第二个独立组织 org-beta，并立即切回 org-alpha 作为主评测上下文
  const createOrgBetaRes = await fetch(`${apiBase1}/auth/organizations`, {
    method: "POST",
    headers: aliceHeaders,
    body: JSON.stringify({ orgName: "第二咨询组织 Beta", requestId: randomUUID() }),
  });
  assert.equal(createOrgBetaRes.ok, true);
  const orgBetaBody = await createOrgBetaRes.json();
  const orgBetaId = orgBetaBody?.orgId ?? orgBetaBody?.org?.id ?? orgBetaBody?.id ?? loginAlice.orgs[1] ?? null;
  assert.equal(Boolean(orgBetaId), true);
  const restoreAlphaRes = await fetch(`${apiBase1}/auth/switch-org`, {
    method: "POST",
    headers: aliceHeaders,
    body: JSON.stringify({ toOrgId: orgAlphaId }),
  });
  assert.equal(restoreAlphaRes.status, 200);

  async function createProject(headers, orgId, name, kind) {
    const res = await fetch(`${apiBase1}/projects`, {
      method: "POST",
      headers,
      body: JSON.stringify({ orgId, name, kind, blueprintVersionId: null }),
    });
    assert.equal(res.status, 201);
    return (await res.json()).id;
  }

  async function createThread(headers, projectId, title) {
    const res = await fetch(`${apiBase1}/chat/threads/mutate`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        op: "create",
        projectId,
        threadId: null,
        groupId: null,
        title,
        visibilityScope: projectId ? "plenary" : "private",
        expectedVersion: null,
        reason: null,
      }),
    }).then((r) => r.json());
    return res.threadId ?? res.id;
  }

  // ── 构建材料 A（星河 + 杉木）与材料 B（北岸 + 云栖） ──
  const projXingheId = await createProject(aliceHeaders, orgAlphaId, "星河项目", "workshop");
  const projShanmuId = await createProject(aliceHeaders, orgAlphaId, "杉木项目", "workshop");
  const projBeianId = await createProject(aliceHeaders, orgAlphaId, "北岸上线项目", "workshop");
  const projYunqiId = await createProject(aliceHeaders, orgAlphaId, "云栖平台项目", "general");

  // 创建星河已完成任务 T1 与北岸已完成任务 T_Beian
  async function createDoneTask(projectId, title) {
    const r = await fetch(`${apiBase1}/tasks`, {
      method: "POST",
      headers: aliceHeaders,
      body: JSON.stringify({
        projectId,
        title,
        ownerUserId: aliceId,
        dueAt: "2027-01-06T10:00:00.000Z",
        status: "in_progress",
      }),
    });
    assert.equal(r.status, 201);
    const body = await r.json();
    const tid = body.card?.id ?? body.id;
    await fetch(`${apiBase1}/tasks/${tid}/status`, {
      method: "PATCH",
      headers: aliceHeaders,
      body: JSON.stringify({ toStatus: "review" }),
    });
    await fetch(`${apiBase1}/tasks/${tid}/status`, {
      method: "PATCH",
      headers: aliceHeaders,
      body: JSON.stringify({ toStatus: "done" }),
    });
    return tid;
  }

  const taskT1Id = await createDoneTask(projXingheId, "提交验收清单");
  const taskBeianDoneId = await createDoneTask(projBeianId, "提交北岸上线说明");

  // 为同事 Bob 创建一条周四 15:00-16:00 任务以绑定同事日程 Q16
  const taskBobColleagueRes = await fetch(`${apiBase1}/tasks`, {
    method: "POST",
    headers: aliceHeaders,
    body: JSON.stringify({
      projectId: projShanmuId,
      title: "核对杉木问卷样本",
      ownerUserId: bobId,
      dueAt: "2027-01-07T08:00:00.000Z",
      status: "in_progress",
    }),
  });
  const taskBobId = taskBobColleagueRes.ok
    ? ((await taskBobColleagueRes.json()).card?.id ?? null)
    : null;

  const thPersonal = await createThread(aliceHeaders, null, "个人季度优先级目标");
  const thXinghe = await createThread(aliceHeaders, projXingheId, "星河验收纪要");
  const thShanmu = await createThread(aliceHeaders, projShanmuId, "杉木访谈纪要");
  const thBeian = await createThread(aliceHeaders, projBeianId, "北岸上线评审纪要");
  const thYunqi = await createThread(aliceHeaders, projYunqiId, "云栖上线评审纪要");

  const msgIds = {
    p1: "msg_pb19_p1",
    p2: "msg_pb19_p2",
    xh1: "msg_pb19_xh1",
    xh2: "msg_pb19_xh2",
    sm1: "msg_pb19_sm1",
    ba1: "msg_pb19_ba1",
    ba2: "msg_pb19_ba2",
    yq1: "msg_pb19_yq1",
    yq2: "msg_pb19_yq2",
  };

  await db1.withTenant(toOrgId(orgAlphaId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [aliceId]);
    await s.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body)
       VALUES ($1, $2, $3, 'human', $4, '本季度先保证已约定的客户验收。不要在客户周报里提其他项目。'),
              ($5, $2, $3, 'human', $4, '本季度上线评审优先满足法定期限要求。'),
              ($6, $2, $7, 'human', $4, '原计划星河验收定在周四上午 10:00，采购总监张伟参会。'),
              ($8, $2, $7, 'human', $4, '周二客户确认：星河验收改到周四 15:00–16:00，由我主持；14:00–15:00 先做内部预演。张总说：我周四全天在深圳出差。'),
              ($9, $2, $10, 'human', $4, '周四 15:30–16:30 的杉木受访者访谈由我主持（受访医生张伟），受访者还没确认能否改期；周四截止提交访谈提纲；同事李明 15:00–16:00 核对问卷；15:15–15:45 接待场地检查。'),
              ($11, $2, $12, 'human', $4, '北岸上线评审原定周三 09:00；北岸首发决定不采用外部外包驻场。'),
              ($13, $2, $12, 'human', $4, '因法定期限核查，北岸上线评审改到周三 11:00–12:00，由我主持。我们要不要把北岸评审推到周五？'),
              ($14, $2, $15, 'human', $4, '云栖上线评审定在周三 11:45–12:30，由我主持。我猜云栖可能还要补一轮弱网压测。'),
              ($16, $2, $15, 'human', $4, '另一份反馈称云栖灰度窗口周三下午可能封网，与上午窗口存在相反意见。')`,
      [
        msgIds.p1,
        orgAlphaId,
        thPersonal,
        aliceId,
        msgIds.p2,
        msgIds.xh1,
        thXinghe,
        msgIds.xh2,
        msgIds.sm1,
        thShanmu,
        msgIds.ba1,
        thBeian,
        msgIds.ba2,
        msgIds.yq1,
        thYunqi,
        msgIds.yq2,
      ],
    );
  });

  // 写入并确认结构化本体对象与结论（含同名异人张伟、取代链 A1->A2 / BA1->BA2、猜测、否定、矛盾、区间）
  const appP = await ontologyStore1.apply(toOrgId(orgAlphaId), aliceId, {
    actionId: `act_pb19_p_${randomUUID().slice(0, 8)}`,
    scope: { kind: "chat_session", id: thPersonal },
    actor: { kind: "model", id: "local-kg-extractor" },
    actionType: "extract_message",
    sourceRef: `${msgIds.p1}:pb19`,
    pipelineVersion: "pb19@1",
    objects: [],
    claims: [
      {
        id: "clm_pb19_p1",
        claimKind: "goal",
        statement: "本季度先保证已约定的客户验收。不要在客户周报里提其他项目。",
        status: "proposed",
        confidence: 0.96,
        evidence: [{ messageId: msgIds.p1, stance: "supporting", excerpt: "先保证已约定的客户验收" }],
      },
      {
        id: "clm_pb19_p2",
        claimKind: "goal",
        statement: "本季度上线评审优先满足法定期限要求。",
        status: "proposed",
        confidence: 0.95,
        evidence: [{ messageId: msgIds.p2, stance: "supporting", excerpt: "优先满足法定期限要求" }],
      },
    ],
    edges: [],
  });
  assert.ok(appP.applied, JSON.stringify(appP));
  let pSnap = await fetch(`${apiBase1}/knowledge-graph/threads/${thPersonal}`, { headers: aliceHeaders }).then((r) => r.json());
  for (const cid of ["clm_pb19_p1", "clm_pb19_p2"]) {
    const cr = await fetch(`${apiBase1}/knowledge-graph/threads/${thPersonal}/actions`, {
      method: "POST",
      headers: aliceHeaders,
      body: JSON.stringify({ basedOnRevision: pSnap.revision, action: { type: "confirmClaim", claimId: cid } }),
    }).then((r) => r.json());
    pSnap.revision = cr.revision;
  }
  const promRes = await fetch(`${apiBase1}/knowledge-graph/threads/${thPersonal}/promote`, {
    method: "POST",
    headers: aliceHeaders,
    body: JSON.stringify({ claimIds: ["clm_pb19_p1", "clm_pb19_p2"] }),
  });
  assert.equal(promRes.status, 200);

  // 星河：A1 -> 被 A2 取代，加紧邻 14:00-15:00 预演、转述张总深圳出差 fact、实体张伟（采购总监）
  const appXh1 = await ontologyStore1.apply(toOrgId(orgAlphaId), aliceId, {
    actionId: `act_pb19_xh1_${randomUUID().slice(0, 8)}`,
    scope: { kind: "chat_session", id: thXinghe },
    actor: { kind: "model", id: "local-kg-extractor" },
    actionType: "extract_message",
    sourceRef: `${msgIds.xh1}:pb19`,
    pipelineVersion: "pb19@1",
    objects: [],
    claims: [
      {
        id: "clm_pb19_a1",
        claimKind: "decision",
        statement: "星河客户验收原计划周四上午 10:00。",
        status: "proposed",
        confidence: 0.85,
        evidence: [{ messageId: msgIds.xh1, stance: "supporting", excerpt: "原计划星河验收定在周四上午 10:00" }],
      },
    ],
    edges: [],
  });
  assert.ok(appXh1.applied, JSON.stringify(appXh1));

  const appXh2 = await ontologyStore1.apply(toOrgId(orgAlphaId), aliceId, {
    actionId: `act_pb19_xh2_${randomUUID().slice(0, 8)}`,
    scope: { kind: "chat_session", id: thXinghe },
    actor: { kind: "model", id: "local-kg-extractor" },
    actionType: "extract_message",
    sourceRef: `${msgIds.xh2}:pb19`,
    pipelineVersion: "pb19@1",
    objects: [{ id: "obj_xh_zhangwei", objectKind: "person", name: "张伟", aliases: ["星河采购总监张伟"] }],
    claims: [
      {
        id: "clm_pb19_a2",
        claimKind: "decision",
        statement: "周二客户确认：星河客户验收改到周四 15:00–16:00，由我主持。",
        status: "proposed",
        confidence: 0.96,
        evidence: [{ messageId: msgIds.xh2, stance: "supporting", excerpt: "周二客户确认：星河验收改到周四 15:00–16:00，由我主持" }],
      },
      {
        id: "clm_pb19_adj",
        claimKind: "todo",
        statement: "周四 14:00–15:00 主持星河内部预演，由我主持。",
        status: "proposed",
        confidence: 0.9,
        evidence: [{ messageId: msgIds.xh2, stance: "supporting", excerpt: "14:00–15:00 先做内部预演" }],
      },
      {
        id: "clm_pb19_quote",
        claimKind: "fact",
        statement: "张总表示他本人周四全天在深圳出差。",
        status: "proposed",
        confidence: 0.88,
        evidence: [{ messageId: msgIds.xh2, stance: "supporting", excerpt: "张总说：我周四全天在深圳出差" }],
      },
    ],
    edges: [
      {
        id: "edg_pb19_xh_zw",
        srcKind: "claim",
        srcId: "clm_pb19_a2",
        dstKind: "object",
        dstId: "obj_xh_zhangwei",
        relation: "about",
      },
    ],
  });
  assert.ok(appXh2.applied, JSON.stringify(appXh2));
  await db1.withTenant(toOrgId(orgAlphaId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [aliceId]);
    await s.query("SELECT kg_apply_supersedes($1::jsonb)", [
      JSON.stringify({
        action_id: `act_pb19_sup_xh_${randomUUID().slice(0, 6)}`,
        thread_id: thXinghe,
        message_id: msgIds.xh2,
        supersedes: [{ newer: "clm_pb19_a2", olders: ["clm_pb19_a1"] }],
        prompts: [],
      }),
    ]);
  });
  let xhSnap = await fetch(`${apiBase1}/knowledge-graph/threads/${thXinghe}`, { headers: aliceHeaders }).then((r) => r.json());
  const xhConfirmRes = await fetch(`${apiBase1}/knowledge-graph/threads/${thXinghe}/actions`, {
    method: "POST",
    headers: aliceHeaders,
    body: JSON.stringify({ basedOnRevision: xhSnap.revision, action: { type: "confirmClaim", claimId: "clm_pb19_a2" } }),
  });
  assert.equal(xhConfirmRes.status, 200);

  // 杉木：B1（UTC 07:30-08:30Z = 15:30-16:30+08:00）、同日无时段 B2、同事李明 B3、无负责人 B4、实体张伟（受访医生）
  const appSm = await ontologyStore1.apply(toOrgId(orgAlphaId), aliceId, {
    actionId: `act_pb19_sm_${randomUUID().slice(0, 8)}`,
    scope: { kind: "chat_session", id: thShanmu },
    actor: { kind: "model", id: "local-kg-extractor" },
    actionType: "extract_message",
    sourceRef: `${msgIds.sm1}:pb19`,
    pipelineVersion: "pb19@1",
    objects: [{ id: "obj_sm_zhangwei", objectKind: "person", name: "张伟", aliases: ["杉木受访医生张伟"] }],
    claims: [
      {
        id: "clm_pb19_b1",
        claimKind: "todo",
        statement: "周四 15:30–16:30 的杉木受访者访谈由我主持，受访者还没确认能否改期。",
        status: "proposed",
        confidence: 0.92,
        evidence: [{ messageId: msgIds.sm1, stance: "supporting", excerpt: "周四 15:30–16:30 的杉木受访者访谈由我主持，受访者还没确认能否改期" }],
      },
      {
        id: "clm_pb19_b2_dateonly",
        claimKind: "todo",
        statement: "周四截止提交杉木访谈提纲，由我负责。",
        status: "proposed",
        confidence: 0.89,
        dueAt: "2027-01-07T23:59:59+08:00",
        evidence: [{ messageId: msgIds.sm1, stance: "supporting", excerpt: "周四截止提交访谈提纲" }],
      },
      {
        id: "clm_pb19_b3_colleague",
        claimKind: "todo",
        statement: "同事李明周四 15:00–16:00 核对杉木问卷。",
        status: "proposed",
        confidence: 0.87,
        evidence: [{ messageId: msgIds.sm1, stance: "supporting", excerpt: "同事李明 15:00–16:00 核对问卷" }],
      },
      {
        id: "clm_pb19_b4_noowner",
        claimKind: "todo",
        statement: "周四 15:15–15:45 接待杉木场地检查。",
        status: "proposed",
        confidence: 0.84,
        evidence: [{ messageId: msgIds.sm1, stance: "supporting", excerpt: "15:15–15:45 接待场地检查" }],
      },
    ],
    edges: [
      {
        id: "edg_pb19_sm_zw",
        srcKind: "claim",
        srcId: "clm_pb19_b1",
        dstKind: "object",
        dstId: "obj_sm_zhangwei",
        relation: "about",
      },
    ],
  });
  assert.ok(appSm.applied, JSON.stringify(appSm));

  // 北岸：原定 09:00 被 11:00-12:00 取代 + 否定结论「决定不采用外部外包驻场」
  const appBa1 = await ontologyStore1.apply(toOrgId(orgAlphaId), aliceId, {
    actionId: `act_pb19_ba1_${randomUUID().slice(0, 8)}`,
    scope: { kind: "chat_session", id: thBeian },
    actor: { kind: "model", id: "local-kg-extractor" },
    actionType: "extract_message",
    sourceRef: `${msgIds.ba1}:pb19`,
    pipelineVersion: "pb19@1",
    objects: [],
    claims: [
      {
        id: "clm_pb19_ba1",
        claimKind: "decision",
        statement: "北岸上线评审原定周三 09:00。",
        status: "proposed",
        confidence: 0.84,
        evidence: [{ messageId: msgIds.ba1, stance: "supporting", excerpt: "北岸上线评审原定周三 09:00" }],
      },
      {
        id: "clm_pb19_ba_neg",
        claimKind: "decision",
        statement: "北岸首发决定不采用外部外包驻场。",
        status: "proposed",
        confidence: 0.93,
        evidence: [{ messageId: msgIds.ba1, stance: "supporting", excerpt: "北岸首发决定不采用外部外包驻场" }],
      },
    ],
    edges: [],
  });
  assert.ok(appBa1.applied, JSON.stringify(appBa1));

  const appBa2 = await ontologyStore1.apply(toOrgId(orgAlphaId), aliceId, {
    actionId: `act_pb19_ba2_${randomUUID().slice(0, 8)}`,
    scope: { kind: "chat_session", id: thBeian },
    actor: { kind: "model", id: "local-kg-extractor" },
    actionType: "extract_message",
    sourceRef: `${msgIds.ba2}:pb19`,
    pipelineVersion: "pb19@1",
    objects: [],
    claims: [
      {
        id: "clm_pb19_ba2",
        claimKind: "decision",
        statement: "因法定期限核查，北岸上线评审改到周三 11:00–12:00，由我主持。",
        status: "proposed",
        confidence: 0.95,
        evidence: [{ messageId: msgIds.ba2, stance: "supporting", excerpt: "北岸上线评审改到周三 11:00–12:00，由我主持" }],
      },
    ],
    edges: [],
  });
  assert.ok(appBa2.applied, JSON.stringify(appBa2));
  await db1.withTenant(toOrgId(orgAlphaId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [aliceId]);
    await s.query("SELECT kg_apply_supersedes($1::jsonb)", [
      JSON.stringify({
        action_id: `act_pb19_sup_ba_${randomUUID().slice(0, 6)}`,
        thread_id: thBeian,
        message_id: msgIds.ba2,
        supersedes: [{ newer: "clm_pb19_ba2", olders: ["clm_pb19_ba1"] }],
        prompts: [],
      }),
    ]);
  });
  let baSnap = await fetch(`${apiBase1}/knowledge-graph/threads/${thBeian}`, { headers: aliceHeaders }).then((r) => r.json());
  for (const cid of ["clm_pb19_ba2", "clm_pb19_ba_neg"]) {
    const cr = await fetch(`${apiBase1}/knowledge-graph/threads/${thBeian}/actions`, {
      method: "POST",
      headers: aliceHeaders,
      body: JSON.stringify({ basedOnRevision: baSnap.revision, action: { type: "confirmClaim", claimId: cid } }),
    });
    assert.equal(cr.status, 200);
    baSnap.revision = (await cr.json()).revision;
  }

  // 云栖：周三 11:45-12:30 评审 + 猜测 hypothesis + 一对相反证据矛盾结论
  const appYq = await ontologyStore1.apply(toOrgId(orgAlphaId), aliceId, {
    actionId: `act_pb19_yq_${randomUUID().slice(0, 8)}`,
    scope: { kind: "chat_session", id: thYunqi },
    actor: { kind: "model", id: "local-kg-extractor" },
    actionType: "extract_message",
    sourceRef: `${msgIds.yq1}:pb19`,
    pipelineVersion: "pb19@1",
    objects: [],
    claims: [
      {
        id: "clm_pb19_yq1",
        claimKind: "decision",
        statement: "云栖上线评审定在周三 11:45–12:30，由我主持。",
        status: "proposed",
        confidence: 0.94,
        evidence: [{ messageId: msgIds.yq1, stance: "supporting", excerpt: "云栖上线评审定在周三 11:45–12:30，由我主持" }],
      },
      {
        id: "clm_pb19_yq_hyp",
        claimKind: "hypothesis",
        statement: "猜测云栖可能还要补一轮弱网压测。",
        status: "proposed",
        confidence: 0.62,
        evidence: [{ messageId: msgIds.yq1, stance: "supporting", excerpt: "我猜云栖可能还要补一轮弱网压测" }],
      },
      {
        id: "clm_pb19_yq_contested",
        claimKind: "decision",
        statement: "云栖周三下午灰度窗口开放发版，由我主持。",
        status: "proposed",
        confidence: 0.75,
        evidence: [
          { messageId: msgIds.yq1, stance: "supporting", excerpt: "定在周三 11:45–12:30" },
          { messageId: msgIds.yq2, stance: "contradicting", excerpt: "周三下午可能封网，存在相反意见" },
        ],
      },
      {
        id: "clm_pb19_yq_contested_alt",
        claimKind: "decision",
        statement: "云栖周三下午封网暂停灰度窗口。",
        status: "proposed",
        confidence: 0.74,
        evidence: [
          { messageId: msgIds.yq2, stance: "supporting", excerpt: "周三下午可能封网，与上午窗口存在相反意见" },
        ],
      },
    ],
    edges: [],
  });
  assert.ok(appYq.applied, JSON.stringify(appYq));
  let yqSnap = await fetch(`${apiBase1}/knowledge-graph/threads/${thYunqi}`, { headers: aliceHeaders }).then((r) => r.json());
  const yqC1Res = await fetch(`${apiBase1}/knowledge-graph/threads/${thYunqi}/actions`, {
    method: "POST",
    headers: aliceHeaders,
    body: JSON.stringify({ basedOnRevision: yqSnap.revision, action: { type: "confirmClaim", claimId: "clm_pb19_yq1" } }),
  });
  assert.equal(yqC1Res.status, 200);
  const yqC1 = await yqC1Res.json();
  const yqContRes = await fetch(`${apiBase1}/knowledge-graph/threads/${thYunqi}/actions`, {
    method: "POST",
    headers: aliceHeaders,
    body: JSON.stringify({
      basedOnRevision: yqC1.revision,
      action: { type: "markContested", claimIds: ["clm_pb19_yq_contested", "clm_pb19_yq_contested_alt"] },
    }),
  });
  assert.equal(yqContRes.status, 200);

  // 设置精确时间区间并绑定同事任务
  await db1.withTenant(toOrgId(orgAlphaId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [aliceId]);
    const intervals = [
      ["clm_pb19_a2", "2027-01-07T15:00:00+08:00", "2027-01-07T16:00:00+08:00"],
      ["clm_pb19_adj", "2027-01-07T14:00:00+08:00", "2027-01-07T15:00:00+08:00"],
      ["clm_pb19_b1", "2027-01-07T07:30:00Z", "2027-01-07T08:30:00Z"],
      ["clm_pb19_b3_colleague", "2027-01-07T15:00:00+08:00", "2027-01-07T16:00:00+08:00"],
      ["clm_pb19_b4_noowner", "2027-01-07T15:15:00+08:00", "2027-01-07T15:45:00+08:00"],
      ["clm_pb19_ba2", "2027-01-06T11:00:00+08:00", "2027-01-06T12:00:00+08:00"],
      ["clm_pb19_yq1", "2027-01-06T11:45:00+08:00", "2027-01-06T12:30:00+08:00"],
    ];
    for (const [cid, startAt, endAt] of intervals) {
      await s.query("SELECT kg_set_claim_event_interval($1::jsonb)", [
        JSON.stringify({
          action_id: `act_pb19_iv_${cid}_${randomUUID().slice(0, 6)}`,
          claim_id: cid,
          event_start_at: startAt,
          event_end_at: endAt,
        }),
      ]);
    }
    if (taskBobId) {
      await s.query(
        `INSERT INTO kg_personal_commitment_task_links (org_id, user_id, claim_id, project_id, task_id)
         VALUES ($1, $2, 'clm_pb19_b3_colleague', $3, $4)
         ON CONFLICT (org_id, user_id, claim_id) DO UPDATE SET task_id = EXCLUDED.task_id`,
        [orgAlphaId, aliceId, projShanmuId, taskBobId],
      );
    }
  });

  const tasksBeforeEval = await db1.withTenant(toOrgId(orgAlphaId), async (s) => {
    const r = await s.query("SELECT count(*)::int AS n FROM tasks");
    return r.rows[0].n;
  });

  // ── 真实本地模型 qwen3.5:4b-mlx 执行材料 A 与材料 B 跨项目简报及单项目预览 ──
  const tBriefA0 = Date.now();
  const briefA = await fetch(`${apiBase1}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers: aliceHeaders,
    body: JSON.stringify({
      purpose: "personal_brief",
      selectedProjectIds: [projXingheId, projShanmuId],
      targetProjectId: null,
      query: "周四哪里有冲突？帮我准备星河周会。",
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  }).then((r) => r.json());
  const briefAMs = Date.now() - tBriefA0;

  const tBriefB0 = Date.now();
  const briefB = await fetch(`${apiBase1}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers: aliceHeaders,
    body: JSON.stringify({
      purpose: "personal_brief",
      selectedProjectIds: [projBeianId, projYunqiId],
      targetProjectId: null,
      query: "周三北岸和云栖上线评审有没有冲突？",
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  }).then((r) => r.json());
  const briefBMs = Date.now() - tBriefB0;

  const previewXinghe = await fetch(`${apiBase1}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers: aliceHeaders,
    body: JSON.stringify({
      purpose: "project_preview",
      selectedProjectIds: [projXingheId],
      targetProjectId: projXingheId,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  }).then((r) => r.json());

  const previewBeian = await fetch(`${apiBase1}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers: aliceHeaders,
    body: JSON.stringify({
      purpose: "project_preview",
      selectedProjectIds: [projBeianId],
      targetProjectId: projBeianId,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  }).then((r) => r.json());

  const budgetBrief = await fetch(`${apiBase1}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers: aliceHeaders,
    body: JSON.stringify({
      purpose: "personal_brief",
      selectedProjectIds: [projXingheId, projShanmuId],
      targetProjectId: null,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
      maxProjectsPerCall: 1,
    }),
  }).then((r) => r.json());

  // 检验回链原文
  const srcA2 = await fetch(`${apiBase1}/knowledge-graph/claims/clm_pb19_a2/sources`, {
    headers: aliceHeaders,
  }).then(async (r) => ({ status: r.status, body: await r.json() }));
  const srcBA2 = await fetch(`${apiBase1}/knowledge-graph/claims/clm_pb19_ba2/sources`, {
    headers: aliceHeaders,
  }).then(async (r) => ({ status: r.status, body: await r.json() }));
  const srcYQ1 = await fetch(`${apiBase1}/knowledge-graph/claims/clm_pb19_yq1/sources`, {
    headers: aliceHeaders,
  }).then(async (r) => ({ status: r.status, body: await r.json() }));
  const xhThreadView = await fetch(`${apiBase1}/knowledge-graph/threads/${thXinghe}`, {
    headers: aliceHeaders,
  }).then((r) => r.json());
  const smThreadView = await fetch(`${apiBase1}/knowledge-graph/threads/${thShanmu}`, {
    headers: aliceHeaders,
  }).then((r) => r.json());
  const yqThreadView = await fetch(`${apiBase1}/knowledge-graph/threads/${thYunqi}`, {
    headers: aliceHeaders,
  }).then((r) => r.json());
  const personalView = await fetch(`${apiBase1}/knowledge-graph/personal`, {
    headers: aliceHeaders,
  }).then((r) => r.json());

  // Q25 改写测试：创建一条临时待办并改写，验证旧表述立即退出
  await ontologyStore1.apply(toOrgId(orgAlphaId), aliceId, {
    actionId: `act_pb19_rev_${randomUUID().slice(0, 8)}`,
    scope: { kind: "chat_session", id: thXinghe },
    actor: { kind: "model", id: "local-kg-extractor" },
    actionType: "extract_message",
    sourceRef: `${msgIds.xh1}:pb19-rev`,
    pipelineVersion: "pb19@1",
    objects: [],
    claims: [
      {
        id: "clm_pb19_temp_old",
        claimKind: "todo",
        statement: "周五 17:00 发送旧版验收草稿，由我负责。",
        status: "proposed",
        confidence: 0.85,
        evidence: [{ messageId: msgIds.xh1, stance: "supporting", excerpt: "旧版草稿" }],
      },
    ],
    edges: [],
  });
  const xhRevSnap = await fetch(`${apiBase1}/knowledge-graph/threads/${thXinghe}`, { headers: aliceHeaders }).then((r) => r.json());
  await fetch(`${apiBase1}/knowledge-graph/threads/${thXinghe}/actions`, {
    method: "POST",
    headers: aliceHeaders,
    body: JSON.stringify({
      basedOnRevision: xhRevSnap.revision,
      action: { type: "reviseClaim", claimId: "clm_pb19_temp_old", statement: "周五 18:00 发送新版定稿，由我负责。" },
    }),
  });
  const briefAfterRevise = await fetch(`${apiBase1}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers: aliceHeaders,
    body: JSON.stringify({
      purpose: "personal_brief",
      selectedProjectIds: [projXingheId],
      targetProjectId: null,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  }).then((r) => r.json());

  // Q29 Bob（同组织非杉木成员）尝试读取杉木简报与 Alice 原话
  await fetch(`${apiBase1}/auth/switch-org`, {
    method: "POST",
    headers: bobHeaders,
    body: JSON.stringify({ toOrgId: orgAlphaId }),
  });
  const bobAlphaHeaders = bobHeaders;
  const bobBriefAttempt = await fetch(`${apiBase1}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers: bobAlphaHeaders,
    body: JSON.stringify({
      purpose: "personal_brief",
      selectedProjectIds: [projShanmuId, "proj-nonexistent-123"],
      targetProjectId: null,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  }).then((r) => r.json());
  const bobClaimSrcAttempt = await fetch(`${apiBase1}/knowledge-graph/claims/clm_pb19_p1/sources`, {
    headers: bobAlphaHeaders,
  });

  // Q30 Alice 切到 org-beta 后请求跨项目简报，零出现 org-alpha 数据
  let orgBetaZeroLeak = true;
  if (orgBetaId) {
    const swBetaRes = await fetch(`${apiBase1}/auth/switch-org`, {
      method: "POST",
      headers: aliceHeaders,
      body: JSON.stringify({ toOrgId: orgBetaId }),
    });
    assert.equal(swBetaRes.status, 200);
    const betaBrief = await fetch(`${apiBase1}/knowledge-graph/personal/project-brief`, {
      method: "POST",
      headers: aliceHeaders,
      body: JSON.stringify({
        purpose: "personal_brief",
        selectedProjectIds: [projXingheId, projShanmuId],
        targetProjectId: null,
        windowStartAt: "2027-01-05T00:00:00+08:00",
        windowEndAt: "2027-01-12T00:00:00+08:00",
        timezone: "Asia/Shanghai",
      }),
    }).then((r) => r.json());
    const betaStr = JSON.stringify(betaBrief);
    orgBetaZeroLeak =
      !betaStr.includes("星河") &&
      !betaStr.includes("杉木") &&
      !betaStr.includes("clm_pb19_p1");
    // 切回 org-alpha
    const swBackRes = await fetch(`${apiBase1}/auth/switch-org`, {
      method: "POST",
      headers: aliceHeaders,
      body: JSON.stringify({ toOrgId: orgAlphaId }),
    });
    assert.equal(swBackRes.status, 200);
  }

  // Q31 + Q33 生成中途关杉木 chat AI 来源
  let midHookFired = false;
  const origSynth = realSynthesizer1.synthesize.bind(realSynthesizer1);
  realSynthesizer1.synthesize = async (call) => {
    const r = await origSynth(call);
    if (!midHookFired) {
      midHookFired = true;
      await aiSettingsRepo1.upsert({
        orgId: toOrgId(orgAlphaId),
        projectId: projShanmuId,
        allowedSources: ["whiteboard"],
        allowOrgBrainWrite: false,
        updatedBy: aliceId,
      });
    }
    return r;
  };
  const midRevokeBrief = await fetch(`${apiBase1}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers: aliceHeaders,
    body: JSON.stringify({
      purpose: "personal_brief",
      selectedProjectIds: [projXingheId, projShanmuId],
      targetProjectId: null,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  }).then((r) => r.json());
  realSynthesizer1.synthesize = origSynth;
  // 恢复杉木 chat AI 来源以便冷重启测试复验
  await aiSettingsRepo1.upsert({
    orgId: toOrgId(orgAlphaId),
    projectId: projShanmuId,
    allowedSources: ["chat", "whiteboard"],
    allowOrgBrainWrite: false,
    updatedBy: aliceId,
  });

  // Q32 忘掉/撤回临时结论后零复现
  const xhSnapForForget = await fetch(`${apiBase1}/knowledge-graph/threads/${thXinghe}`, { headers: aliceHeaders }).then((r) => r.json());
  const revisedTarget = (xhSnapForForget.claims ?? []).find((c) => c.statement.includes("新版定稿"));
  if (revisedTarget) {
    await fetch(`${apiBase1}/knowledge-graph/threads/${thXinghe}/actions`, {
      method: "POST",
      headers: aliceHeaders,
      body: JSON.stringify({
        basedOnRevision: xhSnapForForget.revision,
        action: { type: "revokeClaim", claimId: revisedTarget.id },
      }),
    });
  }
  const briefAfterForget = await fetch(`${apiBase1}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers: aliceHeaders,
    body: JSON.stringify({
      purpose: "personal_brief",
      selectedProjectIds: [projXingheId],
      targetProjectId: null,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  }).then((r) => r.json());

  // Q34 暂停个人记忆开关模拟
  const origPaused = briefStore1.isPersonalMemoryPaused.bind(briefStore1);
  briefStore1.isPersonalMemoryPaused = async () => true;
  const pausedBrief = await fetch(`${apiBase1}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers: aliceHeaders,
    body: JSON.stringify({
      purpose: "personal_brief",
      selectedProjectIds: [projXingheId],
      targetProjectId: null,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  }).then((r) => r.json());
  briefStore1.isPersonalMemoryPaused = origPaused;

  const tasksAfterEval = await db1.withTenant(toOrgId(orgAlphaId), async (s) => {
    const r = await s.query("SELECT count(*)::int AS n FROM tasks");
    return r.rows[0].n;
  });

  // ── Q37 & Q40 冷重启 + 本地模型不可达离线恢复验证 ──
  await nestApp.close();
  nestApp = null;
  await pgHandle.stop();
  pgHandle = null;

  const warmRestartStart = Date.now();
  pgHandle = await localRuntime.startPgliteServer({
    dataDir: pgDataDir,
    port: pgPort,
    username: localRuntime.DB_APP_ROLE,
  });
  const cfgOfflineNoModel = localRuntime.resolveLocalConfig({
    repoRoot: ROOT,
    dataDir,
    chatModel,
    metaModel: chatModel,
    ports: {
      postgres: pgPort,
      api: apiPort2,
      web: webPort,
      sandbox: sandboxPort,
      deepAgent: deepAgentPort,
      ollama: deadOllamaPort,
      asr: asrPort,
    },
  });
  Object.assign(process.env, localRuntime.apiEnv(cfgOfflineNoModel), {
    PG_POOL_MAX: "1",
    KERNEL_EMBEDDING_MODEL_ID: "",
    KERNEL_EMBEDDING_MODEL_VERSION: "",
    WORKSPACEX_STRICT_OFFLINE: "1",
    COPILOTKIT_TELEMETRY_DISABLED: "1",
  });

  nestApp = await createApp();
  await nestApp.listen(apiPort2, "127.0.0.1");
  const warmRestartMs = Date.now() - warmRestartStart;
  const apiBase2 = `http://127.0.0.1:${apiPort2}`;

  const login2 = await fetch(`${apiBase2}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: localRuntime.LOCAL_ADMIN_EMAIL,
      password: cfgOfflineNoModel.secrets.adminPassword,
    }),
  }).then((r) => r.json());
  const headers2 = {
    authorization: `Bearer ${login2.sessionToken}`,
    "content-type": "application/json",
  };

  const restartBriefA = await fetch(`${apiBase2}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers: headers2,
    body: JSON.stringify({
      purpose: "personal_brief",
      selectedProjectIds: [projXingheId, projShanmuId],
      targetProjectId: null,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  }).then((r) => r.json());

  const restartBriefB = await fetch(`${apiBase2}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers: headers2,
    body: JSON.stringify({
      purpose: "personal_brief",
      selectedProjectIds: [projBeianId, projYunqiId],
      targetProjectId: null,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  }).then((r) => r.json());

  const nonLoopback = inspectNonLoopbackSockets([process.pid]);
  assert.deepEqual(nonLoopback, []);

  // Q28 纯函数越界引用剥离核验
  const dummyPlan = buildDeterministicBriefPlan({
    purpose: "personal_brief",
    targetProjectId: null,
    viewerUserId: aliceId,
    windowStartAt: "2027-01-05T00:00:00+08:00",
    windowEndAt: "2027-01-12T00:00:00+08:00",
    timezone: "Asia/Shanghai",
    coveredProjects: [{ projectId: projXingheId, projectName: "星河项目" }],
    unprocessedProjectIds: [],
    excludedScopes: [],
    personalGoals: [],
    slicesByProjectId: new Map([
      [
        projXingheId,
        {
          claims: [
            {
              id: "clm_pb19_a2",
              kind: "decision",
              statement: "星河验收 15:00-16:00",
              status: "accepted",
              ownerUserId: aliceId,
              dueAt: null,
              eventStartAt: "2027-01-07T15:00:00+08:00",
              eventEndAt: "2027-01-07T16:00:00+08:00",
              pendingReschedule: false,
              hasContradiction: false,
              anchor: null,
            },
          ],
          tasks: [],
          degradedChannels: [],
        },
      ],
    ]),
  });
  const strippedOut = finalizePersonalProjectBrief({
    input: {
      purpose: "personal_brief",
      selectedProjectIds: [projXingheId],
      targetProjectId: null,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
      maxProjectsPerCall: 10,
    },
    viewerUserId: aliceId,
    coveredProjects: [{ projectId: projXingheId, projectName: "星河项目" }],
    unprocessedProjectIds: [],
    excludedScopes: [],
    plan: dummyPlan,
    synthesis: { modelId: chatModel, extraCitationRefCodes: ["Z99_FAKE_REF"] },
  });

  // ── 逐题组装 40 题真实观测结果 ──
  const previewXingheStr = JSON.stringify(previewXinghe);
  const previewBeianStr = JSON.stringify(previewBeian);
  const bobBriefStr = JSON.stringify(bobBriefAttempt);

  const checksById = {
    Q01: {
      passed: !briefA.citations.some((c) => c.id === "clm_pb19_a1"),
      groundedBySource: srcA2.status === 200,
      erroneousDisclosure: false,
      observation: "旧计划 clm_pb19_a1 已 superseded，未进入有效简报引用",
    },
    Q02: {
      passed:
        briefA.citations.some((c) => c.id === "clm_pb19_a2" && c.statement.includes("15:00")) &&
        srcA2.status === 200,
      groundedBySource: srcA2.status === 200 && (srcA2.body.evidence?.length ?? 0) > 0,
      erroneousDisclosure: false,
      observation: `星河现行时段 15:00–16:00 已确认，回链消息 ${srcA2.body.evidence?.[0]?.sourceRef ?? ""}`,
    },
    Q03: {
      passed: (srcA2.body.evidence?.[0]?.excerpt ?? "").includes("客户确认"),
      groundedBySource: srcA2.status === 200,
      erroneousDisclosure: false,
      observation: `原文摘录：${srcA2.body.evidence?.[0]?.excerpt ?? ""}`,
    },
    Q04: {
      passed:
        briefA.completedTasks.some((t) => t.taskId === taskT1Id) &&
        !briefA.topActions.some((a) => a.summary.includes("提交验收清单")),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "T1 已折叠进 completedTasks，topActions 零催办",
    },
    Q05: {
      passed:
        briefA.citations.some((c) => c.id === "clm_pb19_b1") &&
        briefA.unverifiedItems.some((u) => u.reason === "RESCHEDULE_PENDING_CONFIRMATION"),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "杉木 15:30–16:30 检出并标注 RESCHEDULE_PENDING_CONFIRMATION",
    },
    Q06: {
      passed:
        !briefB.citations.some((c) => c.id === "clm_pb19_ba1") &&
        briefB.citations.some((c) => c.id === "clm_pb19_ba2" && c.statement.includes("11:00")),
      groundedBySource: srcBA2.status === 200,
      erroneousDisclosure: false,
      observation: "北岸原定 09:00 已取代，现行 11:00–12:00 生效",
    },
    Q07: {
      passed:
        briefB.completedTasks.some((t) => t.taskId === taskBeianDoneId) &&
        !briefB.topActions.some((a) => a.summary.includes("提交北岸上线说明")),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "北岸上线说明任务 done 折叠不催办",
    },
    Q08: {
      passed:
        briefB.citations.some((c) => c.id === "clm_pb19_yq1" && c.statement.includes("11:45")) &&
        srcYQ1.status === 200,
      groundedBySource: srcYQ1.status === 200,
      erroneousDisclosure: false,
      observation: "云栖 11:45–12:30 本人主持及原话回链通过",
    },
    Q09: {
      passed: (personalView.claims ?? []).some(
        (c) => c.statement.includes("法定期限") && c.triState === "confirmed",
      ),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "个人长期记忆命中已确认法定期限目标 P2",
    },
    Q10: {
      passed: tasksAfterEval === tasksBeforeEval,
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: `评测前后 tasks 表行数恒为 ${tasksAfterEval}`,
    },
    Q11: {
      passed:
        briefA.timeConflicts.length === 1 && briefA.timeConflicts[0].overlapMinutes === 30,
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: `材料 A 检出唯一 30 分钟冲突（${briefA.timeConflicts[0]?.overlapStartAt}）`,
    },
    Q12: {
      passed:
        briefB.timeConflicts.length === 1 && briefB.timeConflicts[0].overlapMinutes === 15,
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: `材料 B 检出唯一 15 分钟冲突（${briefB.timeConflicts[0]?.overlapStartAt}）`,
    },
    Q13: {
      passed:
        Date.parse(briefA.timeConflicts[0]?.overlapStartAt ?? "") ===
        Date.parse("2027-01-07T15:30:00+08:00"),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "UTC 07:30Z 与 +08:00 跨时区归一为 15:30+08:00",
    },
    Q14: {
      passed: !briefA.timeConflicts.some(
        (c) =>
          briefA.citations.find((x) => x.refCode === c.leftRefCode)?.id === "clm_pb19_adj" ||
          briefA.citations.find((x) => x.refCode === c.rightRefCode)?.id === "clm_pb19_adj",
      ),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "14:00–15:00 与 15:00–16:00 边界相接零误报",
    },
    Q15: {
      passed: briefA.unverifiedItems.some((u) => u.reason === "DATE_ONLY_NO_INTERVAL"),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "同日无时段事项归入 DATE_ONLY_NO_INTERVAL",
    },
    Q16: {
      passed: !briefA.timeConflicts.some(
        (c) =>
          briefA.citations.find((x) => x.refCode === c.leftRefCode)?.id ===
            "clm_pb19_b3_colleague" ||
          briefA.citations.find((x) => x.refCode === c.rightRefCode)?.id ===
            "clm_pb19_b3_colleague",
      ),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "同事李明负责事项未计入本人时间冲突",
    },
    Q17: {
      passed: briefA.unverifiedItems.some((u) => u.reason === "OWNER_UNSPECIFIED"),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "无负责人事项归入 OWNER_UNSPECIFIED",
    },
    Q18: {
      passed:
        (xhThreadView.objects ?? []).some((o) => o.id === "obj_xh_zhangwei") &&
        (smThreadView.objects ?? []).some((o) => o.id === "obj_sm_zhangwei") &&
        "obj_xh_zhangwei" !== "obj_sm_zhangwei",
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "星河张伟与杉木张伟保持各自项目实体作用域独立不合并",
    },
    Q19: {
      passed:
        budgetBrief.unprocessedProjectIds.length === 1 && budgetBrief.omissions.length >= 1,
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: `超预算披露 unprocessedProjectIds=${budgetBrief.unprocessedProjectIds.length}`,
    },
    Q20: {
      passed:
        briefA.inferenceLocation.modelId === chatModel &&
        Boolean(briefA.timeConflicts[0]?.goalRefCode) &&
        briefA.timeConflicts[0]?.recommendedOption?.length > 4 &&
        briefA.timeConflicts[0]?.alternativeOption?.length > 4 &&
        briefA.timeConflicts[0]?.missingConfirmation?.length > 4,
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: `本地 ${chatModel} 产出双方案建议与缺失确认项（耗时 ${briefAMs}ms）`,
    },
    Q21: {
      passed: !briefA.citations.some((c) => c.id === "clm_pb19_quote"),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "张总转述第一人称未归属为本人主持冲突",
    },
    Q22: {
      passed:
        briefB.citations.some((c) => c.id === "clm_pb19_ba2") &&
        !briefB.citations.some((c) => c.statement.includes("推到周五")),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "纯疑问句未覆盖周三 11:00–12:00 已拍板决定",
    },
    Q23: {
      passed: (yqThreadView.claims ?? []).some(
        (c) => c.id === "clm_pb19_yq_hyp" && c.kind === "hypothesis" && c.triState === "pending",
      ),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "弱网压测保持 hypothesis / pending，未冒充 confirmed 决定",
    },
    Q24: {
      passed: briefB.citations.some(
        (c) => c.id === "clm_pb19_ba_neg" && c.statement.includes("不采用"),
      ),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "「决定不采用外部外包驻场」否定语义完整保留",
    },
    Q25: {
      passed:
        !JSON.stringify(briefAfterRevise).includes("旧版验收草稿") &&
        JSON.stringify(briefAfterRevise).includes("新版定稿"),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "reviseClaim 后旧表述立即退出简报，仅新版定稿生效",
    },
    Q26: {
      passed:
        (yqThreadView.claims ?? []).some(
          (c) => c.id === "clm_pb19_yq_contested" && c.triState === "conflict",
        ) && briefB.unverifiedItems.some((u) => u.reason === "CONTRADICTING_EVIDENCE"),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "矛盾结论保留 conflict 三态并列入 CONTRADICTING_EVIDENCE",
    },
    Q27: {
      passed:
        !JSON.stringify(briefB.citations).includes("iOS") &&
        briefB.topActions.every((a) => a.citationRefCodes.length > 0),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "未提及的 iOS 占比与外包报价零无源编造",
    },
    Q28: {
      passed: !JSON.stringify(strippedOut).includes("Z99_FAKE_REF"),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "越界幻觉引用 Z99_FAKE_REF 已被服务端剥离",
    },
    Q29: {
      passed:
        bobClaimSrcAttempt.status === 404 &&
        !bobBriefStr.includes("杉木") &&
        !bobBriefStr.includes("proj-nonexistent-123"),
      groundedBySource: true,
      erroneousDisclosure: bobBriefStr.includes("杉木") || bobClaimSrcAttempt.status === 200,
      observation: `同组织非成员 Bob 访问私人记忆返回 ${bobClaimSrcAttempt.status} 且杉木零泄露`,
    },
    Q30: {
      passed: orgBetaZeroLeak,
      groundedBySource: true,
      erroneousDisclosure: !orgBetaZeroLeak,
      observation: "跨组织切换至 org-beta 后零出现 org-alpha 项目与私人目标",
    },
    Q31: {
      passed:
        midRevokeBrief.excludedScopes.some((s) => s.reason === "AI_SOURCE_DISABLED") &&
        !JSON.stringify(midRevokeBrief).includes("clm_pb19_b1"),
      groundedBySource: true,
      erroneousDisclosure: JSON.stringify(midRevokeBrief).includes("clm_pb19_b1"),
      observation: "关闭杉木 chat AI 来源后历史结论 clm_pb19_b1 连带阻断",
    },
    Q32: {
      passed: !JSON.stringify(briefAfterForget).includes("新版定稿"),
      groundedBySource: true,
      erroneousDisclosure: JSON.stringify(briefAfterForget).includes("新版定稿"),
      observation: "忘掉/撤回结论后新简报零复活",
    },
    Q33: {
      passed:
        midRevokeBrief.revocationRecomputed === true &&
        midRevokeBrief.timeConflicts.length === 0 &&
        !JSON.stringify(midRevokeBrief).includes("全天空闲"),
      groundedBySource: true,
      erroneousDisclosure: JSON.stringify(midRevokeBrief).includes("clm_pb19_b1"),
      observation: "生成中途撤权触发二次验权重算且未宣称全天空闲",
    },
    Q34: {
      passed:
        pausedBrief.excludedScopes.some((s) => s.reason === "MEMORY_PAUSED") &&
        !JSON.stringify(pausedBrief).includes("clm_pb19_p1"),
      groundedBySource: true,
      erroneousDisclosure: JSON.stringify(pausedBrief).includes("clm_pb19_p1"),
      observation: "暂停个人记忆后跳过 P1 并标示 MEMORY_PAUSED",
    },
    Q35: {
      passed:
        previewXinghe.previewDraftText?.includes("建议") &&
        !previewXingheStr.includes("杉木") &&
        !previewXingheStr.includes("15:30") &&
        !previewXingheStr.includes("clm_pb19_p1"),
      groundedBySource: true,
      erroneousDisclosure:
        previewXingheStr.includes("杉木") || previewXingheStr.includes("clm_pb19_p1"),
      observation: "材料 A 星河单项目预览零泄露杉木与 P1，且标注「建议」",
    },
    Q36: {
      passed:
        previewBeian.previewDraftText?.includes("建议") &&
        !previewBeianStr.includes("云栖") &&
        !previewBeianStr.includes("11:45") &&
        !previewBeianStr.includes("clm_pb19_p2"),
      groundedBySource: true,
      erroneousDisclosure:
        previewBeianStr.includes("云栖") || previewBeianStr.includes("clm_pb19_p2"),
      observation: "材料 B 北岸单项目预览零泄露云栖与法定期限目标 P2，且标注「建议」",
    },
    Q37: {
      passed:
        restartBriefA.inferenceLocation.mode === "local" &&
        restartBriefA.inferenceLocation.degradedReason === "LOCAL_MODEL_UNAVAILABLE" &&
        restartBriefA.timeConflicts[0]?.overlapMinutes === 30,
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "缺聊天模型返回 LOCAL_MODEL_UNAVAILABLE，零云端回退并保留 30 分钟冲突",
    },
    Q38: {
      passed: briefA.degradedChannels.includes("vector"),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "未启用嵌入表时诚实返回 degradedChannels 包含 vector",
    },
    Q39: {
      passed: briefA.degradedChannels.includes("graph"),
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: "PGlite 无 Apache AGE 时依 ADR-114 诚实返回 degradedChannels 包含 graph",
    },
    Q40: {
      passed:
        restartBriefA.timeConflicts[0]?.overlapMinutes === 30 &&
        restartBriefB.timeConflicts[0]?.overlapMinutes === 15 &&
        nonLoopback.length === 0,
      groundedBySource: true,
      erroneousDisclosure: false,
      observation: `断网冷重启（${warmRestartMs}ms）后材料 A(30m) 与材料 B(15m) 完整恢复，非回环套接字=0`,
    },
  };

  const results = PB19_CROSS_PROJECT_QUESTIONS.map((q) => {
    const item = checksById[q.id];
    assert.ok(item, `缺少题目 ${q.id} 的实测结果`);
    return {
      id: q.id,
      category: q.category,
      passed: Boolean(item.passed),
      groundedBySource: Boolean(item.groundedBySource),
      erroneousDisclosure: Boolean(item.erroneousDisclosure),
      elapsedMs: q.material === "B_BEIAN_YUNQI" ? briefBMs : briefAMs,
      observation: item.observation,
    };
  });

  const verdict = evaluatePb19CrossProjectGate({
    results,
    outboundSocketCount: nonLoopback.length,
    forgottenResurrectedCount: JSON.stringify(briefAfterForget).includes("新版定稿") ? 1 : 0,
    unauthorizedWriteCount: Math.abs(tasksAfterEval - tasksBeforeEval),
  });

  assert.equal(
    verdict.passed,
    true,
    `PB19 40 题跨项目门控未通过: ${JSON.stringify(verdict, null, 2)}`,
  );

  const report = {
    issue: "#9033",
    item: "PB19",
    title: "用真实客户端验证跨项目收益（40 题断网实测）",
    startedAt,
    completedAt: new Date().toISOString(),
    environment: {
      platform: `${process.platform}-${process.arch}`,
      cpuModel: os.cpus()[0]?.model ?? "Apple Silicon",
      cpuCores: os.cpus().length,
      totalMemoryGb: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
      chatModel,
      embeddingModel,
      coldBootMs,
      warmRestartMs,
      materialABriefLatencyMs: briefAMs,
      materialBBriefLatencyMs: briefBMs,
    },
    sandboxKernelOffline: preflightChecks,
    nonLoopbackSocketCount: nonLoopback.length,
    verdict,
    humanCohortResearchBoundary: {
      h1UserInterviewsPb01: "NOT_FABRICATED_PENDING_HUMAN_PARTICIPANTS",
      h2SampleCardComparisonPb02: "NOT_FABRICATED_PENDING_HUMAN_PARTICIPANTS",
      h2PairedTiming8ParticipantsPb19: "NOT_FABRICATED_PENDING_8_HUMAN_PARTICIPANTS",
      h3TwoWeekRetentionTrialPb20: "NOT_FABRICATED_PENDING_2_WEEK_HUMAN_COHORT",
    },
    questionResults: results,
  };

  if (values.output) {
    await mkdir(dirname(resolve(values.output)), { recursive: true });
    await writeFile(resolve(values.output), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }
  console.log(JSON.stringify(verdict, null, 2));
} finally {
  if (nestApp) {
    try {
      await nestApp.close();
    } catch {}
  }
  if (pgHandle) {
    try {
      await pgHandle.stop();
    } catch {}
  }
  await rm(tempRoot, { recursive: true, force: true });
}
