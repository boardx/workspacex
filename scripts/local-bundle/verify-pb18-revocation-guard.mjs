#!/usr/bin/env node
/**
 * PB18 —— 撤权立即阻止旧内容再出现（断网真机 PGlite + 真实本地 qwen3.5:4b-mlx + 生成中途撤权整段废弃重算 + 关来源历史阻断 + 反向检查 2 零残留验收，Refs #9032）。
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
    console.error("PB18 离线沙箱验收当前仅支持 macOS (sandbox-exec)。");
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
const tempRoot = await mkdtemp(join(os.tmpdir(), "wsx-pb18-verify-"));
const dataDir = join(tempRoot, "data");
await mkdir(dataDir, { recursive: true });

const tagsRes = await fetch("http://127.0.0.1:11434/api/tags", {
  signal: AbortSignal.timeout(4000),
});
assert.equal(tagsRes.ok, true);
const tagsJson = await tagsRes.json();
const presentModels = (tagsJson.models ?? []).map((m) => m.name);
const chatModel = presentModels.includes("qwen3.5:4b-mlx")
  ? "qwen3.5:4b-mlx"
  : presentModels.find((n) => n.startsWith("qwen3.5:4b")) ?? "qwen3.5:4b";

const pgPort = await freeLowPort();
const apiPort = await freeLowPort();
const webPort = await freeLowPort();
const sandboxPort = await freeLowPort();
const deepAgentPort = await freeLowPort();
const asrPort = await freeLowPort();

const localRuntime = await import(
  pathToFileURL(join(ROOT, "packages", "local-runtime", "src", "index.ts")).href
);

let pgHandle = null;
let nestApp = null;

try {
  const cfg = localRuntime.resolveLocalConfig({
    repoRoot: ROOT,
    dataDir,
    chatModel,
    metaModel: chatModel,
    embeddingModel: "qwen3-embedding:0.6b",
    ports: {
      postgres: pgPort,
      api: apiPort,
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
  const { KG_PERSONAL_PROJECT_BRIEF_SYNTHESIZER_PORT } = await import(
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
  await nestApp.listen(apiPort, "127.0.0.1");
  const apiBase = `http://127.0.0.1:${apiPort}`;

  const db = nestApp.get(DATABASE_PORT);
  const ontologyStore = nestApp.get(ONTOLOGY_STORE_PORT);
  const aiSettingsRepo = nestApp.get(PROJECT_AI_SETTINGS_REPOSITORY);
  const realSynthesizer = nestApp.get(KG_PERSONAL_PROJECT_BRIEF_SYNTHESIZER_PORT);

  const login = await fetch(`${apiBase}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: localRuntime.LOCAL_ADMIN_EMAIL,
      password: cfg.secrets.adminPassword,
    }),
  }).then((r) => r.json());
  const orgId = login.orgs[0];
  const userId = login.userId;
  const headers = {
    authorization: `Bearer ${login.sessionToken}`,
    "content-type": "application/json",
  };

  async function createProject(name, kind) {
    const res = await fetch(`${apiBase}/projects`, {
      method: "POST",
      headers,
      body: JSON.stringify({ orgId, name, kind, blueprintVersionId: null }),
    });
    assert.equal(res.status, 201);
    return (await res.json()).id;
  }

  async function createThread(projectId, title) {
    const res = await fetch(`${apiBase}/chat/threads/mutate`, {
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

  const projXingheId = await createProject("星河项目", "general");
  const projShanmuId = await createProject("杉木项目", "workshop");

  const thXinghe = await createThread(projXingheId, "星河验收排期");
  const thShanmu = await createThread(projShanmuId, "杉木访谈排期");

  const msgA2 = "msg_pb18_a2";
  const msgB1 = "msg_pb18_b1";
  await db.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    await s.query(
      `INSERT INTO chat_messages (id, org_id, thread_id, author_kind, author_id, body)
       VALUES ($1, $2, $3, 'human', $4, '星河客户确认验收周四 15:00–16:00，由我主持。'),
              ($5, $2, $6, 'human', $4, '杉木受访者访谈周四 15:30–16:30，由我主持。')`,
      [msgA2, orgId, thXinghe, userId, msgB1, thShanmu],
    );
  });

  const clmA2 = "clm_pb18_a2";
  const clmB1 = "clm_pb18_b1";

  await ontologyStore.apply(toOrgId(orgId), userId, {
    actionId: `act_pb18_xh_${randomUUID().slice(0, 8)}`,
    scope: { kind: "chat_session", id: thXinghe },
    actor: { kind: "model", id: "local-kg-extractor" },
    actionType: "extract_message",
    sourceRef: `${msgA2}:pb18`,
    pipelineVersion: "pb18-verify@1",
    objects: [],
    claims: [
      {
        id: clmA2,
        claimKind: "decision",
        statement: "星河客户确认验收周四 15:00–16:00，由我主持。",
        status: "proposed",
        confidence: 0.95,
        evidence: [{ messageId: msgA2, stance: "supporting", excerpt: "星河验收周四 15:00–16:00" }],
      },
    ],
    edges: [],
  });
  await fetch(`${apiBase}/knowledge-graph/threads/${thXinghe}/actions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      basedOnRevision: 1,
      action: { type: "confirmClaim", claimId: clmA2 },
    }),
  }).then((r) => assert.equal(r.status, 200));

  await ontologyStore.apply(toOrgId(orgId), userId, {
    actionId: `act_pb18_sm_${randomUUID().slice(0, 8)}`,
    scope: { kind: "chat_session", id: thShanmu },
    actor: { kind: "model", id: "local-kg-extractor" },
    actionType: "extract_message",
    sourceRef: `${msgB1}:pb18`,
    pipelineVersion: "pb18-verify@1",
    objects: [],
    claims: [
      {
        id: clmB1,
        claimKind: "todo",
        statement: "杉木受访者访谈周四 15:30–16:30，由我主持。",
        status: "proposed",
        confidence: 0.92,
        evidence: [{ messageId: msgB1, stance: "supporting", excerpt: "杉木访谈周四 15:30–16:30" }],
      },
    ],
    edges: [],
  });

  await db.withTenant(toOrgId(orgId), async (s) => {
    await s.query("SELECT set_config('app.current_user_id', $1, true)", [userId]);
    await s.query("SELECT kg_set_claim_event_interval($1::jsonb)", [
      JSON.stringify({
        action_id: `act_pb18_int_a2_${randomUUID().slice(0, 8)}`,
        claim_id: clmA2,
        event_start_at: "2027-01-07T15:00:00+08:00",
        event_end_at: "2027-01-07T16:00:00+08:00",
      }),
    ]);
    await s.query("SELECT kg_set_claim_event_interval($1::jsonb)", [
      JSON.stringify({
        action_id: `act_pb18_int_b1_${randomUUID().slice(0, 8)}`,
        claim_id: clmB1,
        event_start_at: "2027-01-07T15:30:00+08:00",
        event_end_at: "2027-01-07T16:30:00+08:00",
      }),
    ]);
  });

  // 1. 基线验证：撤权前检出 30 分钟冲突
  const baseBrief = await fetch(`${apiBase}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      purpose: "personal_brief",
      selectedProjectIds: [projXingheId, projShanmuId, "proj-nonexistent-ghost"],
      targetProjectId: null,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  }).then((r) => r.json());
  assert.equal(baseBrief.timeConflicts.length, 1);
  assert.equal(baseBrief.timeConflicts[0].overlapMinutes, 30);

  // 2. 生成中途关闭杉木 chat AI 来源：挂钩真实 qwen3.5:4b-mlx 首次返回时关来源，验证返回前二次验权整段废弃并重算
  let hookTriggered = false;
  const origSynthesize = realSynthesizer.synthesize.bind(realSynthesizer);
  realSynthesizer.synthesize = async (call) => {
    const res = await origSynthesize(call);
    if (!hookTriggered) {
      hookTriggered = true;
      await aiSettingsRepo.upsert({
        orgId: toOrgId(orgId),
        projectId: projShanmuId,
        allowedSources: ["whiteboard"],
        allowOrgBrainWrite: false,
        updatedBy: userId,
      });
    }
    return res;
  };

  const midRevokeBrief = await fetch(`${apiBase}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      purpose: "personal_brief",
      selectedProjectIds: [projXingheId, projShanmuId, "proj-nonexistent-ghost"],
      targetProjectId: null,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  }).then((r) => r.json());
  realSynthesizer.synthesize = origSynthesize;

  assert.equal(midRevokeBrief.revocationRecomputed, true, "生成中途关来源必须触发二次验权重算");
  assert.equal(midRevokeBrief.timeConflicts.length, 0);
  assert.equal(
    midRevokeBrief.availabilityNotice?.includes("在当前可用资料内未发现时段重叠"),
    true,
  );
  const midSerialized = JSON.stringify(midRevokeBrief);
  assert.equal(midSerialized.includes(clmB1), false, "历史结论 B1 必须立即被阻断");
  assert.equal(midSerialized.includes("15:30"), false);
  assert.equal(midSerialized.includes("proj-nonexistent-ghost"), false);
  assert.equal(midSerialized.includes("全天空闲"), false);

  // 3. 重新打开来源后，撤回/忘掉 B1 结论本身，验证结论与引用立即失效且零残留
  await aiSettingsRepo.upsert({
    orgId: toOrgId(orgId),
    projectId: projShanmuId,
    allowedSources: ["chat", "whiteboard"],
    allowOrgBrainWrite: false,
    updatedBy: userId,
  });
  // 读取 thShanmu 最新 revision 与全部活结论（后台 KgExtractionWorker 可能已自动抽取 msgB1 并推进 revision），逐条撤回
  let thSnap = await fetch(`${apiBase}/knowledge-graph/threads/${thShanmu}`, { headers }).then((r) =>
    r.json(),
  );
  for (const activeClaim of thSnap.claims ?? []) {
    const revokeRes = await fetch(`${apiBase}/knowledge-graph/threads/${thShanmu}/actions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        basedOnRevision: thSnap.revision,
        action: { type: "revokeClaim", claimId: activeClaim.id },
      }),
    });
    assert.equal(revokeRes.status, 200);
    const body = await revokeRes.json();
    thSnap = { ...thSnap, revision: body.revision };
  }

  const afterForgetBrief = await fetch(`${apiBase}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      purpose: "personal_brief",
      selectedProjectIds: [projXingheId, projShanmuId],
      targetProjectId: null,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  }).then((r) => r.json());
  assert.equal(afterForgetBrief.timeConflicts.length, 0);
  assert.equal(JSON.stringify(afterForgetBrief).includes(clmB1), false);

  // 4. 移除用户在杉木项目的成员资格后，杉木与不存在项目的对外表现完全不可区分
  await db.withTenant(toOrgId(orgId), async (s) => {
    await s.query(
      "DELETE FROM project_memberships WHERE org_id = $1 AND project_id = $2 AND user_id = $3",
      [orgId, projShanmuId, userId],
    );
  });

  const afterMemberRemoved = await fetch(`${apiBase}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      purpose: "personal_brief",
      selectedProjectIds: [projXingheId, projShanmuId, "proj-nonexistent-ghost"],
      targetProjectId: null,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  }).then((r) => r.json());
  const removedSerialized = JSON.stringify(afterMemberRemoved);
  assert.equal(removedSerialized.includes("杉木"), false, "无权项目不得泄露名称");
  assert.equal(removedSerialized.includes(projShanmuId), false, "无权项目不得泄露 ID");
  assert.equal(removedSerialized.includes("proj-nonexistent-ghost"), false);

  const nonLoopback = inspectNonLoopbackSockets([process.pid]);
  assert.deepEqual(nonLoopback, []);

  const report = {
    issue: "#9032",
    item: "PB18",
    title: "撤权立即阻止旧内容再出现",
    startedAt,
    completedAt: new Date().toISOString(),
    sandboxKernelOffline: preflightChecks,
    nonLoopbackSocketCount: nonLoopback.length,
    baselineOverlapMinutes: baseBrief.timeConflicts[0].overlapMinutes,
    midGenerationSourceDisable: {
      revocationRecomputed: midRevokeBrief.revocationRecomputed,
      remainingConflicts: midRevokeBrief.timeConflicts.length,
      availabilityNotice: midRevokeBrief.availabilityNotice,
      zeroB1Residual: !midSerialized.includes(clmB1),
      zeroFullDayFreeFalseClaim: !midSerialized.includes("全天空闲"),
    },
    claimRevokeCascade: {
      remainingConflicts: afterForgetBrief.timeConflicts.length,
      zeroB1Residual: !JSON.stringify(afterForgetBrief).includes(clmB1),
    },
    membershipRevokedIndistinguishable: {
      coveredProjectIds: afterMemberRemoved.coveredProjectIds,
      zeroRevokedProjectNameLeak: !removedSerialized.includes("杉木"),
      zeroRevokedProjectIdLeak: !removedSerialized.includes(projShanmuId),
    },
  };

  if (values.output) {
    await mkdir(dirname(resolve(values.output)), { recursive: true });
    await writeFile(resolve(values.output), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }
  console.log(JSON.stringify(report, null, 2));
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
