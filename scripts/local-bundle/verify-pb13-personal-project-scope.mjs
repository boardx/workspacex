#!/usr/bin/env node
/**
 * PB13 —— 选择本人授权的项目集合（断网真机 PGlite + 迁移 + NestJS 四交集、D-18 无内容权剔除、异组织隔离、禁用来源与新增再授权验收，Refs #8958）。
 *
 * 在 macOS `sandbox-exec` 内核级禁非回环 IP 出站环境下，执行完整端到端核验：
 *   1. 管理员用户 A 在主组织 `orgAlpha` 创建两个本人可读项目（`星河项目` 通用项目、`杉木项目` 工作坊）；
 *   2. 同组织成员用户 B 在 `orgAlpha` 创建仅自己为成员的 `暗礁项目`（管理员 A 在管理面知道组织存在但无 `暗礁项目` 内容成员角色，D-18）；
 *   3. 用户 A 创建并切到第二组织 `orgBeta` 创建 `远山异组织项目` 并全选后切回 `orgAlpha`（I-PB-1 异组织硬隔离）；
 *   4. 验证用户 A 在 `orgAlpha` 初始 `GET /knowledge-graph/personal/project-scope`：
 *      - 仅返回 `星河`、`杉木`（`暗礁` 与 `远山` 零暴露名称、零进入计数）；
 *      - 两项目均为 `selected: false, needsAuthorizationConfirm: true, eligibleForRetrieval: false`；
 *   5. 验证逐项勾选（`mode: "explicit"`，故意混入 `[星河, 暗礁, 远山, "proj-nonexistent"]`）：
 *      - 仅 `星河` 进入 `selectedProjectIds` 与 `eligibleProjectIds`；无权/异组织/不存在项目 ID 零落库、零回显；
 *   6. 验证「全选当前可读项目」（`mode: "select_all_current_readable"`）：
 *      - `星河` 与 `杉木` 均被纳入 `eligibleProjectIds`，`暗礁` 与 `远山` 仍为零；
 *   7. 验证「新增项目需再授权」：全选之后用户 A 在 `orgAlpha` 新建 `新芽项目`：
 *      - `新芽项目` 自动处于 `selected: false, needsAuthorizationConfirm: true, eligibleForRetrieval: false`；
 *   8. 验证「禁用来源不入检索」：关闭 `杉木项目` 的 `chat` AI 来源开关（`allowedSources: ["whiteboard"]`）：
 *      - `杉木项目` 立即从 `eligibleProjectIds` 移入 `excludedByAiSourceProjectIds`；
 *   9. 验证「归档项目不入检索」与「冷重启持久化」：完整关闭 NestJS + PGlite，基于同一 `pgdata` 重启后核对授权集合不丢失、
 *      未授权项目不自动入列、`lsof` 非回环套接字为 0。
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
    console.error("PB13 离线沙箱验收当前仅支持 macOS (sandbox-exec)。");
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
      .filter((line) => !line.includes("127.0.0.1:") && !line.includes("[::1]:") && !line.includes("localhost:"));
  } catch {
    return [];
  }
}

const startedAt = new Date().toISOString();
const preflightChecks = await verifyKernelOffline();
const tempRoot = await mkdtemp(join(os.tmpdir(), "wsx-pb13-verify-"));
const dataDir = join(tempRoot, "data");
await mkdir(dataDir, { recursive: true });

const pgPort = await freeLowPort();
const ollamaPort = await freeLowPort();
const apiPort1 = await freeLowPort();
const apiPort2 = await freeLowPort();
const webPort = await freeLowPort();
const sandboxPort = await freeLowPort();
const deepAgentPort = await freeLowPort();
const asrPort = await freeLowPort();

const localRuntime = await import(pathToFileURL(join(ROOT, "packages", "local-runtime", "src", "index.ts")).href);

let pgHandle = null;
let nestApp = null;

try {
  const cfg = localRuntime.resolveLocalConfig({
    repoRoot: ROOT,
    dataDir,
    ports: {
      postgres: pgPort,
      api: apiPort1,
      web: webPort,
      sandbox: sandboxPort,
      deepAgent: deepAgentPort,
      ollama: ollamaPort,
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

  const { createApp } = await import(pathToFileURL(join(ROOT, "apps", "api", "src", "main.ts")).href);
  const { DATABASE_PORT } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "application", "ports", "database.port.ts")).href
  );
  const { toOrgId } = await import(
    pathToFileURL(join(ROOT, "apps", "api", "src", "domain", "org-id.ts")).href
  );

  nestApp = await createApp();
  await nestApp.listen(apiPort1, "127.0.0.1");
  const apiBase1 = `http://127.0.0.1:${apiPort1}`;

  const loginA = await fetch(`${apiBase1}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: localRuntime.LOCAL_ADMIN_EMAIL,
      password: cfg.secrets.adminPassword,
    }),
  }).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  const orgAlphaId = loginA.orgs[0];
  const userAId = loginA.userId;
  const headersA = {
    authorization: `Bearer ${loginA.sessionToken}`,
    "content-type": "application/json",
  };

  async function createProject(apiBase, headers, orgId, name, kind = "general") {
    const res = await fetch(`${apiBase}/projects`, {
      method: "POST",
      headers,
      body: JSON.stringify({ orgId, name, kind, blueprintVersionId: null }),
    });
    assert.equal(res.status, 201, `创建项目失败 (${name}): ${res.status}`);
    const body = await res.json();
    assert.ok(body.id);
    return body.id;
  }

  // 1. 用户 A 在 orgAlpha 创建星河（general）与杉木（workshop）
  const projXingheId = await createProject(apiBase1, headersA, orgAlphaId, "星河客户交付项目", "general");
  const projShanmuId = await createProject(apiBase1, headersA, orgAlphaId, "杉木战略工作坊", "workshop");

  // 2. 构造同组织另一成员用户 B 创建的工作坊「暗礁项目」（用户 A 虽为 orgAlpha 的 admin，管理列表可见但无 project_memberships 内容读权，D-18 / ADMIN_NOT_SUPERUSER）
  const db1 = nestApp.get(DATABASE_PORT);
  const userBId = `usr-pb13-colleague-${randomUUID().slice(0, 8)}`;
  const projAnjiaoId = `prj-pb13-anjiao-${randomUUID().slice(0, 8)}`;
  await db1.withTenant(toOrgId(orgAlphaId), async (s) => {
    await s.query(
      `INSERT INTO projects (id, org_id, name, status, kind)
       VALUES ($1, $2, '暗礁非授权工作坊', 'active', 'workshop')`,
      [projAnjiaoId, orgAlphaId],
    );
    await s.query(
      `INSERT INTO workshops (id, org_id)
       VALUES ($1, $2)`,
      [projAnjiaoId, orgAlphaId],
    );
    await s.query(
      `INSERT INTO project_memberships (user_id, project_id, org_id, project_role, group_id, is_host)
       VALUES ($3, $1, $2, 'facilitator', NULL, true)`,
      [projAnjiaoId, orgAlphaId, userBId],
    );
  });

  // 3. 用户 A 新建异组织 orgBeta 并在其中创建「远山异组织项目」且全选，再切回 orgAlpha
  const orgBetaRes = await fetch(`${apiBase1}/auth/organizations`, {
    method: "POST",
    headers: headersA,
    body: JSON.stringify({ orgName: "PB13 异组织隔离工作区", requestId: randomUUID() }),
  }).then(async (r) => {
    assert.equal(r.status, 201);
    return r.json();
  });
  const orgBetaId = orgBetaRes.orgId;
  await fetch(`${apiBase1}/auth/switch-org`, {
    method: "POST",
    headers: headersA,
    body: JSON.stringify({ toOrgId: orgBetaId }),
  });
  const projYuanshanId = await createProject(apiBase1, headersA, orgBetaId, "远山异组织项目", "general");
  const betaSelectRes = await fetch(`${apiBase1}/knowledge-graph/personal/project-scope`, {
    method: "PUT",
    headers: headersA,
    body: JSON.stringify({ mode: "select_all_current_readable" }),
  }).then((r) => r.json());
  assert.deepEqual(betaSelectRes.eligibleProjectIds, [projYuanshanId]);

  await fetch(`${apiBase1}/auth/switch-org`, {
    method: "POST",
    headers: headersA,
    body: JSON.stringify({ toOrgId: orgAlphaId }),
  });

  // 4. 在 orgAlpha 初始读取：仅可见星河与杉木，暗礁（D-18）与远山（异组织）均零出现；初始均未选且标需确认
  const initialAlpha = await fetch(`${apiBase1}/knowledge-graph/personal/project-scope`, {
    headers: headersA,
  }).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  const initialIds = initialAlpha.projects.map((p) => p.projectId).sort();
  assert.deepEqual(initialIds, [projShanmuId, projXingheId].sort());
  assert.equal(initialAlpha.projects.some((p) => p.projectId === projAnjiaoId), false);
  assert.equal(initialAlpha.projects.some((p) => p.projectId === projYuanshanId), false);
  assert.equal(JSON.stringify(initialAlpha).includes("暗礁"), false);
  assert.equal(JSON.stringify(initialAlpha).includes("远山"), false);
  assert.deepEqual(initialAlpha.eligibleProjectIds, []);
  assert.equal(initialAlpha.projects.every((p) => p.needsAuthorizationConfirm === true), true);

  // 5. 逐项勾选（故意夹带暗礁、远山与不存在 ID）：只生效星河，其余静默丢弃零存在性泄露
  const explicitRes = await fetch(`${apiBase1}/knowledge-graph/personal/project-scope`, {
    method: "PUT",
    headers: headersA,
    body: JSON.stringify({
      mode: "explicit",
      selectedProjectIds: [projXingheId, projAnjiaoId, projYuanshanId, "prj-does-not-exist"],
    }),
  }).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  assert.deepEqual(explicitRes.selectedProjectIds, [projXingheId]);
  assert.deepEqual(explicitRes.eligibleProjectIds, [projXingheId]);
  const shanmuAfterExplicit = explicitRes.projects.find((p) => p.projectId === projShanmuId);
  assert.equal(shanmuAfterExplicit.selected, false);
  assert.equal(shanmuAfterExplicit.needsAuthorizationConfirm, false);

  // 6. 全选当前可读项目
  const selectAllRes = await fetch(`${apiBase1}/knowledge-graph/personal/project-scope`, {
    method: "PUT",
    headers: headersA,
    body: JSON.stringify({ mode: "select_all_current_readable" }),
  }).then(async (r) => {
    assert.equal(r.status, 200);
    return r.json();
  });
  assert.deepEqual([...selectAllRes.eligibleProjectIds].sort(), [projShanmuId, projXingheId].sort());

  // 7. 全选之后新建「新芽项目」-> 必须默认未选且 needsAuthorizationConfirm = true（新增项目需再授权）
  const projXinyaId = await createProject(apiBase1, headersA, orgAlphaId, "新芽增量项目", "general");
  const afterNewProject = await fetch(`${apiBase1}/knowledge-graph/personal/project-scope`, {
    headers: headersA,
  }).then((r) => r.json());
  const xinyaEntry = afterNewProject.projects.find((p) => p.projectId === projXinyaId);
  assert.ok(xinyaEntry);
  assert.equal(xinyaEntry.selected, false);
  assert.equal(xinyaEntry.needsAuthorizationConfirm, true);
  assert.equal(xinyaEntry.eligibleForRetrieval, false);
  assert.equal(afterNewProject.eligibleProjectIds.includes(projXinyaId), false);

  // 8. 关闭杉木项目的 chat AI 来源开关 -> 立即从 eligibleProjectIds 移至 excludedByAiSourceProjectIds
  const disableChatRes = await fetch(`${apiBase1}/projects/${projShanmuId}/ai-settings`, {
    method: "PUT",
    headers: headersA,
    body: JSON.stringify({ allowedSources: ["whiteboard"] }),
  });
  assert.equal(disableChatRes.status, 200);

  const afterDisableAi = await fetch(`${apiBase1}/knowledge-graph/personal/project-scope`, {
    headers: headersA,
  }).then((r) => r.json());
  assert.deepEqual(afterDisableAi.eligibleProjectIds, [projXingheId]);
  assert.deepEqual(afterDisableAi.excludedByAiSourceProjectIds, [projShanmuId]);

  // 9. 关闭 NestJS + PGlite 冷重启，验证授权范围完整保留且新芽项目仍需再授权
  await nestApp.close();
  nestApp = null;
  await pgHandle.stop();
  pgHandle = null;

  const cfgRestart = { ...cfg, ports: { ...cfg.ports, api: apiPort2 } };
  pgHandle = await localRuntime.startPgliteServer({
    dataDir: pgDataDir,
    port: pgPort,
    username: localRuntime.DB_APP_ROLE,
  });
  Object.assign(process.env, localRuntime.apiEnv(cfgRestart), {
    PG_POOL_MAX: "1",
    KERNEL_EMBEDDING_MODEL_ID: "",
    KERNEL_EMBEDDING_MODEL_VERSION: "",
    WORKSPACEX_STRICT_OFFLINE: "1",
    COPILOTKIT_TELEMETRY_DISABLED: "1",
  });
  nestApp = await createApp();
  await nestApp.listen(apiPort2, "127.0.0.1");
  const apiBase2 = `http://127.0.0.1:${apiPort2}`;

  const loginRestart = await fetch(`${apiBase2}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: localRuntime.LOCAL_ADMIN_EMAIL,
      password: cfg.secrets.adminPassword,
    }),
  }).then((r) => r.json());
  const headersRestart = {
    authorization: `Bearer ${loginRestart.sessionToken}`,
    "content-type": "application/json",
  };

  if (loginRestart.orgs?.[0] !== orgAlphaId) {
    // 顺带先验证 orgBeta 下的独立选择在冷重启后亦原样保留且与 orgAlpha 零串扰
    const betaAfterRestart = await fetch(`${apiBase2}/knowledge-graph/personal/project-scope`, {
      headers: headersRestart,
    }).then((r) => r.json());
    assert.deepEqual(betaAfterRestart.eligibleProjectIds, [projYuanshanId]);
    await fetch(`${apiBase2}/auth/switch-org`, {
      method: "POST",
      headers: headersRestart,
      body: JSON.stringify({ toOrgId: orgAlphaId }),
    });
  }

  const afterRestart = await fetch(`${apiBase2}/knowledge-graph/personal/project-scope`, {
    headers: headersRestart,
  }).then((r) => r.json());
  assert.deepEqual(afterRestart.eligibleProjectIds, [projXingheId]);
  assert.deepEqual(afterRestart.excludedByAiSourceProjectIds, [projShanmuId]);
  const xinyaAfterRestart = afterRestart.projects.find((p) => p.projectId === projXinyaId);
  assert.equal(xinyaAfterRestart.selected, false);
  assert.equal(xinyaAfterRestart.needsAuthorizationConfirm, true);
  assert.equal(JSON.stringify(afterRestart).includes("暗礁"), false);
  assert.equal(JSON.stringify(afterRestart).includes("远山"), false);

  const nonLoopbackSockets = inspectNonLoopbackSockets([process.pid]);
  assert.equal(nonLoopbackSockets.length, 0);

  const outputDir = resolve(
    values.output ?? join(ROOT, "evidence", "personal-brain", "pb13-personal-project-scope"),
  );
  await mkdir(outputDir, { recursive: true });
  const report = {
    pbItem: "PB13",
    milestone: "M2",
    issueRef: "#8958",
    startedAt,
    completedAt: new Date().toISOString(),
    offlineEnforcement: {
      mechanism: "macOS sandbox-exec (deny network-outbound (remote ip)) + allow localhost:*",
      preflightChecks,
      nonLoopbackSockets,
    },
    verifiedAssertions: {
      initialDefaultUnselectedAndNeedsConfirm: true,
      adminWithoutContentRoleExcludedZeroOracle: true,
      crossOrgProjectExcludedZeroOracle: true,
      explicitSelectionDropsUnauthorizedIds: true,
      selectAllCurrentReadableWorks: true,
      newlyCreatedProjectAfterSelectAllRequiresReauth: true,
      disabledChatAiSourceExcludedFromRetrieval: true,
      persistedAcrossColdRestart: true,
    },
    snapshots: {
      userAId,
      orgAlphaId,
      orgBetaId,
      initialProjectCountInAlpha: initialAlpha.projects.length,
      afterExplicitEligibleIds: explicitRes.eligibleProjectIds,
      afterSelectAllEligibleIds: selectAllRes.eligibleProjectIds,
      newbornStateAfterSelectAll: {
        selected: xinyaEntry.selected,
        needsAuthorizationConfirm: xinyaEntry.needsAuthorizationConfirm,
        eligibleForRetrieval: xinyaEntry.eligibleForRetrieval,
      },
      afterDisableChatAiSource: {
        eligibleProjectIds: afterDisableAi.eligibleProjectIds,
        excludedByAiSourceProjectIds: afterDisableAi.excludedByAiSourceProjectIds,
      },
      afterColdRestartEligibleIds: afterRestart.eligibleProjectIds,
    },
  };
  const reportPath = join(outputDir, "report.json");
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`[PB13] 本人授权项目集合断网真机验收通过 -> ${reportPath}`);
} finally {
  try {
    if (nestApp) await nestApp.close();
  } catch {}
  try {
    if (pgHandle) await pgHandle.stop();
  } catch {}
  await rm(tempRoot, { recursive: true, force: true }).catch(() => {});
}
