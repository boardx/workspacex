#!/usr/bin/env node
/**
 * Real Local-Machine Deployment & 4-Service Live E2E Verifier (< 760 lines, default RC-20).
 * STRICT SECURITY: Parses .env.local in memory only; scrubs all secrets from logs, files, and reports.
 */
import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
function resolveMainWorktreeRoot() {
  try {
    const commonDir = execFileSync("git", ["-C", REPO_ROOT, "rev-parse", "--git-common-dir"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (commonDir) return path.dirname(path.resolve(REPO_ROOT, commonDir));
  } catch {}
  return REPO_ROOT;
}
const MAIN_WORKTREE_ROOT = resolveMainWorktreeRoot();
const rcArgIdx = process.argv.indexOf("--rc");
const rcEqArg = process.argv.find((a) => a.startsWith("--rc="));
const RC_TAG = (rcArgIdx >= 0 && process.argv[rcArgIdx + 1]) ? process.argv[rcArgIdx + 1] : (rcEqArg ? rcEqArg.slice(5) : (process.env.WSX_RC_TAG || process.env.WSX_RC || "RC-20"));
const ROUND_TAG = `Round-${RC_TAG.replace(/^RC-/i, "")}`;
const DEPLOY_DIR = process.env.WSX_DEPLOY_DIR || `/tmp/wsx-local-deploy/${RC_TAG}`;
const REPORT_PATH = process.env.WSX_REPORT_PATH || process.env.WSX_LIVE_E2E_REPORT || `/tmp/wsx-20r-releases/${RC_TAG}/live-e2e-report.json`;
const ENV_LOCAL_PATH =
  process.env.WSX_ENV_LOCAL_PATH ||
  (fs.existsSync(path.join(REPO_ROOT, ".env.local"))
    ? path.join(REPO_ROOT, ".env.local")
    : path.join(MAIN_WORKTREE_ROOT, ".env.local"));
const HOST_MODELS_DIR = process.env.WSX_HOST_MODELS_DIR || path.join(os.homedir(), ".workspacex", "models");
const OLLAMA_PORT = Number(process.env.AIDT_OLLAMA_PORT || 11434);

function parseDotEnvInMemory(filePath) {
  const map = new Map();
  if (!fs.existsSync(filePath)) return map;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq <= 0) continue;
    let val = t.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    map.set(t.slice(0, eq).trim(), val);
  }
  return map;
}

function collectSecretValues(envMap) {
  const secrets = new Set();
  for (const [k, v] of envMap.entries()) {
    if (/(KEY|TOKEN|SECRET|PASSWORD)/i.test(k) && typeof v === "string" && v.trim().length >= 6) secrets.add(v.trim());
  }
  return [...secrets].sort((a, b) => b.length - a.length);
}

function scrubString(str, secrets) {
  if (typeof str !== "string" || !str) return str;
  let out = str;
  for (const sec of secrets) if (sec && out.includes(sec)) out = out.split(sec).join("[REDACTED_SECRET]");
  return out;
}

function scrubDeep(value, secrets) {
  if (typeof value === "string") return scrubString(value, secrets);
  if (Array.isArray(value)) return value.map((item) => scrubDeep(item, secrets));
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = /(api_?key|secret|password|raw_?token)/i.test(k) && typeof v === "string" ? "[REDACTED]" : scrubDeep(v, secrets);
    }
    return out;
  }
  return value;
}

const sha256File = (fp) => crypto.createHash("sha256").update(fs.readFileSync(fp)).digest("hex");
const sha256Json = (v) => crypto.createHash("sha256").update(JSON.stringify(v)).digest("hex");

function countFilesRecursive(dir) {
  if (!fs.existsSync(dir)) return 0;
  let count = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) count += countFilesRecursive(path.join(dir, e.name));
    else if (e.isFile()) count += 1;
  }
  return count;
}

function findFirstAssetByExt(dir, ext, relPrefix = "") {
  if (!fs.existsSync(dir)) return null;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = relPrefix ? `${relPrefix}/${e.name}` : e.name;
    if (e.isDirectory()) {
      const hit = findFirstAssetByExt(path.join(dir, e.name), ext, rel);
      if (hit) return hit;
    } else if (e.isFile() && e.name.toLowerCase().endsWith(ext)) return rel;
  }
  return null;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function loadPGlite() {
  for (const root of [REPO_ROOT, MAIN_WORKTREE_ROOT]) {
    for (const rel of [
      "node_modules/@electric-sql/pglite/dist/index.js",
      "node_modules/.pnpm/node_modules/@electric-sql/pglite/dist/index.js",
    ]) {
      const c = path.join(root, rel);
      if (fs.existsSync(c)) {
        const mod = await import(pathToFileURL(c).href);
        if (mod?.PGlite) return mod.PGlite;
      }
    }
  }
  return (await import("@electric-sql/pglite")).PGlite;
}

async function httpJson(url, options = {}) {
  const started = performance.now();
  const headers = { ...(options.headers || {}) };
  let body = options.body;
  if (body !== undefined && typeof body !== "string") {
    headers["content-type"] = headers["content-type"] || "application/json";
    body = JSON.stringify(body);
  }
  const resp = await fetch(url, {
    method: options.method || "GET",
    headers,
    body,
    redirect: options.redirect || "follow",
    signal: AbortSignal.timeout(options.timeoutMs || 180_000),
  });
  const latencyMs = Math.round(performance.now() - started);
  const contentType = resp.headers.get("content-type") || "";
  const rawBuffer = Buffer.from(await resp.arrayBuffer());
  const rawText = rawBuffer.toString("utf8");
  let json = null;
  try { json = JSON.parse(rawText); } catch {}
  return { status: resp.status, ok: resp.ok, contentType, bytes: rawBuffer.length, rawText, json, latencyMs };
}

async function waitForHealth(url, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = "not_started";
  while (Date.now() < deadline) {
    try {
      const res = await httpJson(url, { timeoutMs: 2_000 });
      if (res.status === 200) return res;
      lastErr = `HTTP ${res.status}`;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${url}: ${lastErr}`);
}

function spawnManagedBinary(name, binPath, envVars, cwd, secrets) {
  const logs = [];
  const child = spawn(binPath, [], {
    cwd,
    env: { ...process.env, ...envVars, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const push = (s, chunk) => {
    const text = scrubString(chunk.toString("utf8").trim(), secrets);
    if (text) { logs.push(`[${name}:${s}] ${text}`); if (logs.length > 60) logs.shift(); }
  };
  child.stdout.on("data", (d) => push("out", d));
  child.stderr.on("data", (d) => push("err", d));
  return { name, child, logs };
}

async function stopProcess(proc, signal = "SIGTERM", waitMs = 5_000) {
  if (!proc?.child || proc.child.exitCode !== null) return;
  const exited = new Promise((resolve) => proc.child.once("exit", resolve));
  try { proc.child.kill(signal); } catch { return; }
  const timer = new Promise((resolve) => setTimeout(() => resolve("timeout"), waitMs));
  if ((await Promise.race([exited, timer])) === "timeout" && proc.child.exitCode === null) {
    try { proc.child.kill("SIGKILL"); } catch {}
    await exited.catch(() => undefined);
  }
}

async function startLocalCloudSyncServer(port) {
  const PGlite = await loadPGlite();
  const pglite = await PGlite.create();
  const orgSql = fs.readFileSync(path.join(REPO_ROOT, "apps/api/migrations/0014-f22-org-lifecycle.sql"), "utf8");
  const syncSql = fs.readFileSync(path.join(REPO_ROOT, "apps/api/migrations/20261215_local_sync_aidt_workshops.sql"), "utf8");
  await pglite.exec(`
    CREATE ROLE migration_owner NOBYPASSRLS;
    CREATE ROLE app_rw NOBYPASSRLS;
    GRANT USAGE, CREATE ON SCHEMA public TO migration_owner;
    GRANT USAGE ON SCHEMA public TO app_rw;
    SET ROLE migration_owner;
    CREATE TABLE organizations (id text PRIMARY KEY, name text NOT NULL DEFAULT '');
    CREATE TABLE local_auth_accounts (
      user_id text PRIMARY KEY, email text UNIQUE NOT NULL,
      org_id text NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      org_name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
    );
    GRANT SELECT ON organizations TO app_rw;
  `);
  await pglite.exec(orgSql);
  await pglite.exec("SET ROLE migration_owner");
  await pglite.exec(syncSql);
  await pglite.exec("RESET ROLE");

  const rlsCatalog = await pglite.query(
    `SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND relname IN ('aidt_studio_workshops', 'local_sync_outbox_receipts') ORDER BY relname`,
  );

  let dbQueue = Promise.resolve();
  const withDbLock = (fn) => { const next = dbQueue.then(fn, fn); dbQueue = next.catch(() => undefined); return next; };
  const withTenant = (orgId, fn) => withDbLock(async () => {
    await pglite.exec("BEGIN");
    try {
      await pglite.query("SELECT set_config('app.current_org', $1, true)", [orgId]);
      await pglite.exec("SET LOCAL ROLE app_rw");
      const out = await fn(pglite);
      await pglite.exec("COMMIT");
      return out;
    } catch (err) { await pglite.exec("ROLLBACK").catch(() => undefined); throw err; }
  });

  const tokenSecret = crypto.randomBytes(32);
  const signToken = (claims) => {
    const p64 = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
    return `${p64}.${crypto.createHmac("sha256", tokenSecret).update(p64).digest("base64url")}`;
  };
  const verifyToken = (hdr) => {
    if (!hdr?.startsWith("Bearer ")) return null;
    const [p64, sig] = hdr.slice(7).trim().split(".");
    if (!p64 || !sig) return null;
    const exp = crypto.createHmac("sha256", tokenSecret).update(p64).digest("base64url");
    if (sig.length !== exp.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(exp))) return null;
    try { return JSON.parse(Buffer.from(p64, "base64url").toString("utf8")); } catch { return null; }
  };
  const readBody = (req) => new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw.trim()) return resolve({});
      try { resolve(JSON.parse(raw)); } catch (e) { reject(e); }
    });
    req.on("error", reject);
  });
  const sendJson = (res, status, obj) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(obj));
  };

  const server = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url || "/", `http://127.0.0.1:${port}`);
      if (req.method === "GET" && u.pathname === "/healthz") return sendJson(res, 200, { ok: true, rls: rlsCatalog.rows });
      if (req.method === "POST" && u.pathname === "/auth/register") {
        const body = await readBody(req);
        const email = String(body.email || "").trim().toLowerCase();
        const orgName = String(body.orgName || "WorkspaceX Local Org").trim();
        const orgId = String(body.orgId || "").trim() || `org-${email.split("@")[0].replace(/[^a-z0-9-]/g, "-")}`;
        if (!email.includes("@")) return sendJson(res, 400, { ok: false, error: "INVALID_EMAIL" });
        const account = await withDbLock(async () => {
          await pglite.query(`INSERT INTO organizations (id, name, status) VALUES ($1, $2, 'active') ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name`, [orgId, orgName]);
          const userId = `usr-${crypto.createHash("sha256").update(email).digest("hex").slice(0, 12)}`;
          await pglite.query(`INSERT INTO local_auth_accounts (user_id, email, org_id, org_name) VALUES ($1,$2,$3,$4) ON CONFLICT (email) DO UPDATE SET org_id = EXCLUDED.org_id, org_name = EXCLUDED.org_name`, [userId, email, orgId, orgName]);
          return { userId, email, orgId, orgName };
        });
        return sendJson(res, 201, { ok: true, ...account, token: signToken(account) });
      }

      if (u.pathname.startsWith("/sync/")) {
        const principal = verifyToken(req.headers.authorization || "");
        if (!principal) return sendJson(res, 401, { ok: false, error: "UNAUTHORIZED" });

        if (req.method === "POST" && u.pathname === "/sync/claim-local-bundle") {
          const body = await readBody(req);
          if (!body.targetOrgId || String(body.targetOrgId).trim() !== principal.orgId) return sendJson(res, 403, { ok: false, error: "CROSS_ORG_FORBIDDEN" });
          const guestDeviceId = String(body.guestDeviceId || "local-device").trim();
          const result = await withTenant(principal.orgId, async (tx) => {
            const acceptedOpIds = [], skippedDuplicateOpIds = [], conflicts = [];
            const syncedAt = new Date().toISOString();
            for (const entry of Array.isArray(body.entries) ? body.entries : []) {
              const dup = await tx.query(`SELECT client_op_id FROM local_sync_outbox_receipts WHERE org_id = $1 AND user_id = $2 AND client_op_id = $3`, [principal.orgId, principal.userId, entry.clientOpId]);
              if (dup.rows.length > 0) { skippedDuplicateOpIds.push(entry.clientOpId); continue; }
              let conflictResolution = null;
              if (entry.entityKind === "aidt_studio_workshop") {
                if (entry.operation === "delete") {
                  await tx.query(`DELETE FROM aidt_studio_workshops WHERE org_id = $1 AND user_id = $2 AND workshop_id = $3`, [principal.orgId, principal.userId, entry.entityId]);
                } else {
                  const p = entry.payload || {};
                  const ex = (await tx.query(`SELECT revision, content_sha256 FROM aidt_studio_workshops WHERE org_id = $1 AND user_id = $2 AND workshop_id = $3 FOR UPDATE`, [principal.orgId, principal.userId, p.workshopId])).rows[0];
                  const baseRev = p.baseRevision ?? entry.baseVersion ?? null;
                  if (ex && baseRev !== null && Number(baseRev) !== Number(ex.revision) && ex.content_sha256 !== p.contentSha256) {
                    const suffix = `--conflict-${String(entry.clientOpId).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24)}`;
                    const conflictId = `${String(p.workshopId).slice(0, 128 - suffix.length)}${suffix}`;
                    const copy = { ...p, workshopId: conflictId, title: String(p.title).includes("(Conflict Copy)") ? p.title : `${p.title} (Conflict Copy)`, baseRevision: null };
                    await tx.query(
                      `INSERT INTO aidt_studio_workshops (org_id, user_id, workshop_id, title, team_name, members, revision, content_sha256, payload, is_conflict_copy, conflict_of_workshop_id, source_device_id, updated_at, synced_at)
                       VALUES ($1,$2,$3,$4,$5,$6::jsonb,1,$7,$8::jsonb,true,$9,$10,$11::timestamptz,$12::timestamptz)`,
                      [principal.orgId, principal.userId, conflictId, copy.title, copy.teamName || "", JSON.stringify(copy.members ?? ""), copy.contentSha256, JSON.stringify(copy), p.workshopId, guestDeviceId, copy.updatedAt, syncedAt],
                    );
                    conflictResolution = "kept-copy";
                    conflicts.push({ clientOpId: entry.clientOpId, entityId: p.workshopId, resolution: "kept-copy", reason: conflictId });
                  } else {
                    const nextRev = ex ? (ex.content_sha256 === p.contentSha256 ? Number(ex.revision) : Number(ex.revision) + 1) : 1;
                    await tx.query(
                      `INSERT INTO aidt_studio_workshops (org_id, user_id, workshop_id, title, team_name, members, revision, content_sha256, payload, is_conflict_copy, conflict_of_workshop_id, source_device_id, updated_at, synced_at)
                       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9::jsonb,false,NULL,$10,$11::timestamptz,$12::timestamptz)
                       ON CONFLICT (org_id, user_id, workshop_id) DO UPDATE SET
                         title = EXCLUDED.title, team_name = EXCLUDED.team_name, members = EXCLUDED.members, revision = EXCLUDED.revision,
                         content_sha256 = EXCLUDED.content_sha256, payload = EXCLUDED.payload, source_device_id = EXCLUDED.source_device_id,
                         updated_at = EXCLUDED.updated_at, synced_at = EXCLUDED.synced_at`,
                      [principal.orgId, principal.userId, p.workshopId, p.title, p.teamName || "", JSON.stringify(p.members ?? ""), nextRev, p.contentSha256, JSON.stringify(p), guestDeviceId, p.updatedAt, syncedAt],
                    );
                  }
                }
              }
              await tx.query(
                `INSERT INTO local_sync_outbox_receipts (org_id, user_id, client_op_id, guest_device_id, entity_kind, entity_id, operation, conflict_resolution, synced_at)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::timestamptz) ON CONFLICT DO NOTHING`,
                [principal.orgId, principal.userId, entry.clientOpId, guestDeviceId, entry.entityKind, entry.entityId, entry.operation, conflictResolution, syncedAt],
              );
              acceptedOpIds.push(entry.clientOpId);
            }
            return { ok: true, acceptedOpIds, skippedDuplicateOpIds, conflicts, syncedAt };
          });
          return sendJson(res, 200, result);
        }

        if (req.method === "GET" && u.pathname === "/sync/aidt-workshops") {
          const qOrg = u.searchParams.get("targetOrgId");
          if (qOrg && qOrg.trim() !== principal.orgId) return sendJson(res, 403, { ok: false, error: "CROSS_ORG_FORBIDDEN" });
          const result = await withTenant(principal.orgId, async (tx) => {
            const rowsRes = await tx.query(
              `SELECT workshop_id, org_id, user_id, title, team_name, members, revision, content_sha256, payload,
                      is_conflict_copy, conflict_of_workshop_id, source_device_id, updated_at, synced_at
                 FROM aidt_studio_workshops WHERE org_id = $1 AND user_id = $2 ORDER BY updated_at DESC`,
              [principal.orgId, principal.userId],
            );
            const workshops = rowsRes.rows.map((r) => ({
              workshopId: r.workshop_id, orgId: r.org_id, userId: r.user_id, title: r.title, teamName: r.team_name, members: r.members,
              revision: Number(r.revision), contentSha256: r.content_sha256, payload: r.payload, storageAuthority: "cloud-authoritative",
              isConflictCopy: Boolean(r.is_conflict_copy), conflictOfWorkshopId: r.conflict_of_workshop_id, sourceDeviceId: r.source_device_id,
              updatedAt: new Date(r.updated_at).toISOString(), syncedAt: new Date(r.synced_at).toISOString(),
            }));
            const syncedAt = workshops.reduce((a, w) => (!a || w.syncedAt > a ? w.syncedAt : a), null);
            return { ok: true, orgId: principal.orgId, storageAuthority: "cloud-authoritative", workshops, syncedAt };
          });
          return sendJson(res, 200, result);
        }
      }
      return sendJson(res, 404, { ok: false, error: "NOT_FOUND", path: u.pathname });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: "INTERNAL_ERROR", message: err instanceof Error ? err.message : String(err) });
    }
  });

  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); });
  return {
    rlsCatalog: rlsCatalog.rows,
    rawRlsProbeCount: (tenantOrgId) => withTenant(tenantOrgId, async (tx) => {
      const w = await tx.query("SELECT COUNT(*)::int AS cnt FROM aidt_studio_workshops");
      const r = await tx.query("SELECT COUNT(*)::int AS cnt FROM local_sync_outbox_receipts");
      return { workshopsVisibleWithoutWhere: Number(w.rows[0]?.cnt ?? 0), receiptsVisibleWithoutWhere: Number(r.rows[0]?.cnt ?? 0) };
    }),
    close: async () => { await new Promise((r) => server.close(() => r())); await pglite.close(); },
  };
}

async function main() {
  const suiteStarted = performance.now();
  const envMap = parseDotEnvInMemory(ENV_LOCAL_PATH);
  const secrets = collectSecretValues(envMap);
  const cloudBaseUrl = envMap.get("KERNEL_MODEL_BASE_URL") || "";
  const cloudApiKey = envMap.get("KERNEL_MODEL_API_KEY") || "";
  const cloudModelId = envMap.get("KERNEL_DEFAULT_AGENT_MODEL_ID") || "qwen3.8-max";
  const cloudProvider = envMap.get("KERNEL_MODEL_PROVIDER") || "dashscope";

  const coreBin = path.join(DEPLOY_DIR, "bin/workspacex-core");
  const aidtBin = path.join(DEPLOY_DIR, "bin/aidt-engine");
  const aidtStudioDir = path.join(DEPLOY_DIR, "aidt-studio");
  const aidtStandaloneDir = path.join(DEPLOY_DIR, "aidt-studio-standalone");
  const coreDataDir = path.join(DEPLOY_DIR, "core-data");
  const devADataRoot = path.join(DEPLOY_DIR, "device-a-data");
  const devAWorkshopsDir = path.join(devADataRoot, "workshops");
  const devBDataRoot = path.join(DEPLOY_DIR, "device-b-data");
  const devBWorkshopsDir = path.join(devBDataRoot, "workshops");

  for (const p of [coreBin, aidtBin, path.join(aidtStudioDir, "index.html")]) {
    if (!fs.existsSync(p)) throw new Error(`Missing staged deployment artifact: ${p}`);
  }
  for (const d of [coreDataDir, devADataRoot, devBDataRoot]) {
    fs.rmSync(d, { recursive: true, force: true });
    fs.mkdirSync(d, { recursive: true });
  }
  fs.mkdirSync(devAWorkshopsDir, { recursive: true });
  fs.mkdirSync(devBWorkshopsDir, { recursive: true });

  const [P_CLOUD, P_AIDT_A, P_AIDT_B, P_CORE] = await Promise.all([getFreePort(), getFreePort(), getFreePort(), getFreePort()]);
  const baseCoreUrl = `http://127.0.0.1:${P_CORE}`, baseCloudUrl = `http://127.0.0.1:${P_CLOUD}`;
  const baseAidtAUrl = `http://127.0.0.1:${P_AIDT_A}`, baseAidtBUrl = `http://127.0.0.1:${P_AIDT_B}`;

  let cloudSrv = null, aidtAProc = null, aidtBProc = null, coreProc = null;
  const scenarios = [], bugsFound = [];
  const aidtEnvFor = (port, wsDir, outDir) => ({
    AIDT_PORT: String(port), AIDT_DATA_DIR: wsDir, AIDT_OUTPUT_DIR: outDir, AIDT_MODELS_DIR: HOST_MODELS_DIR,
    AIDT_OLLAMA_PORT: String(OLLAMA_PORT), AIDT_CORE_GATEWAY_URL: baseCoreUrl, AIDT_EMBEDDED_MODE: "1", AIDT_DISABLE_WEB_HOTFIX: "1",
  });
  const spawnDeviceA = () => spawnManagedBinary("aidt-device-a", aidtBin, aidtEnvFor(P_AIDT_A, devAWorkshopsDir, path.join(devADataRoot, "output")), DEPLOY_DIR, secrets);

  try {
    cloudSrv = await startLocalCloudSyncServer(P_CLOUD);
    aidtAProc = spawnDeviceA();
    aidtBProc = spawnManagedBinary("aidt-device-b", aidtBin, aidtEnvFor(P_AIDT_B, devBWorkshopsDir, path.join(devBDataRoot, "output")), DEPLOY_DIR, secrets);
    coreProc = spawnManagedBinary("workspacex-core", coreBin, {
      WORKSPACEX_CORE_HOST: "127.0.0.1", WORKSPACEX_CORE_PORT: String(P_CORE), WORKSPACEX_DATA_DIR: coreDataDir,
      WORKSPACEX_MODELS_DIR: HOST_MODELS_DIR, WORKSPACEX_AIDT_UPSTREAM: baseAidtAUrl, WORKSPACEX_AIDT_STATIC_DIR: aidtStudioDir,
      WORKSPACEX_API_UPSTREAM: baseCloudUrl, WORKSPACEX_WEB_UPSTREAM: "", OLLAMA_HOST: `http://127.0.0.1:${OLLAMA_PORT}`,
    }, DEPLOY_DIR, secrets);

    await Promise.all([
      waitForHealth(`${baseCloudUrl}/healthz`), waitForHealth(`${baseAidtAUrl}/api/health`),
      waitForHealth(`${baseAidtBUrl}/api/health`), waitForHealth(`${baseCoreUrl}/_core/health`),
    ]);

    const runScenario = async (id, name, fn) => {
      const t0 = performance.now();
      try {
        const res = await fn();
        scenarios.push({ id, name, status: res.pass ? "PASS" : "FAIL", latencyMs: Math.round(performance.now() - t0), ...res });
      } catch (err) {
        const message = scrubString(err instanceof Error ? err.stack || err.message : String(err), secrets);
        bugsFound.push({ scenario: id, severity: "error", summary: message });
        scenarios.push({ id, name, status: "FAIL", pass: false, latencyMs: Math.round(performance.now() - t0), error: message });
      }
    };

    let primaryWorkshopId = null;

    await runScenario("E2E-01", "Reinstall / Existing Model Zero-Redownload", async () => {
      const [coreModels, aidtModelsDirect, aidtCatalog] = await Promise.all([
        httpJson(`${baseCoreUrl}/_core/models/status`),
        httpJson(`${baseCoreUrl}/_aidt/api/models`),
        httpJson(`${baseCoreUrl}/_aidt/api/models/catalog`),
      ]);
      const installedInCore = (coreModels.json?.catalog || []).filter((m) => m.installed === true).map((m) => m.id || m.model);
      const installedInAidt = (aidtCatalog.json?.models || []).filter((m) => m.installed === true).map((m) => m.id);
      const pullsObj = coreModels.json?.pulls || {};
      const activePullCount = Object.values(pullsObj).filter((p) => p?.status === "downloading").length;
      const resumableOrCachedPullEntries = Object.keys(pullsObj).length;
      const aidtModelsAliasOk = aidtModelsDirect.status === 200 && aidtModelsDirect.contentType.includes("application/json") && Array.isArray(aidtModelsDirect.json?.models);
      if (!aidtModelsAliasOk) {
        bugsFound.push({
          scenario: "E2E-01", severity: "medium", component: "crates/aidt-engine/src/main.rs",
          summary: `GET /_aidt/api/models returned HTTP ${aidtModelsDirect.status} (${aidtModelsDirect.contentType || "no-ct"}) instead of JSON catalog; aidt-engine only mounts /api/models/catalog (HTTP ${aidtCatalog.status}).`,
        });
      }
      const coreOk = coreModels.status === 200 && coreModels.json?.ollama_running === true && activePullCount === 0 &&
        ["qwen3.5:4b", "qwen3-embedding:0.6b", "pp-ocrv5-mobile"].every((id) => installedInCore.includes(id));
      return {
        pass: coreOk && aidtCatalog.status === 200 && aidtModelsAliasOk,
        proof: { coreStatusHttp: coreModels.status, ollamaRunning: coreModels.json?.ollama_running, activePullCount, resumableOrCachedPullEntries, installedInCore, aidtApiModelsHttp: aidtModelsDirect.status, aidtApiModelsContentType: aidtModelsDirect.contentType, aidtApiModelsCatalogHttp: aidtCatalog.status, installedInAidt },
      };
    });

    await runScenario("E2E-02", "Embedded AIDT Dual-Mode & 351 Assets", async () => {
      const htmlRes = await httpJson(`${baseCoreUrl}/_aidt/`);
      const m4aRel = findFirstAssetByExt(aidtStudioDir, ".m4a");
      const audioRes = m4aRel ? await httpJson(`${baseCoreUrl}/_aidt/${m4aRel}`) : { status: 404, bytes: 0 };
      const embeddedFileCount = countFilesRecursive(aidtStudioDir);
      const standaloneFileCount = countFilesRecursive(aidtStandaloneDir);
      return {
        pass: htmlRes.status === 200 && htmlRes.contentType.includes("text/html") && audioRes.status === 200 && audioRes.bytes > 1000 && embeddedFileCount >= 351 && standaloneFileCount >= 351,
        proof: { embeddedHtmlHttp: htmlRes.status, embeddedHtmlBytes: htmlRes.bytes, sampleAudioAsset: m4aRel, sampleAudioHttp: audioRes.status, sampleAudioBytes: audioRes.bytes, embeddedFileCount, standaloneFileCount },
      };
    });

    await runScenario("E2E-03", "Real Local LLM qwen3.5:4b AIDT Workshop + Step 1 + Report + Restart Persistence", async () => {
      const createRes = await httpJson(`${baseCoreUrl}/_aidt/api/workshops`, {
        method: "POST",
        body: { title: `${RC_TAG} 校园无障碍导览工作坊`, teamName: `${RC_TAG} 先锋组`, members: "Alice R18, Bob R18", engine: { model: "qwen3.5:4b", port: OLLAMA_PORT } },
      });
      primaryWorkshopId = createRes.json?.workshop?.id;
      if (!primaryWorkshopId) throw new Error(`Workshop create failed: HTTP ${createRes.status}`);

      const step0Res = await httpJson(`${baseCoreUrl}/_aidt/api/workshops/${primaryWorkshopId}/steps/0/message`, {
        method: "POST",
        body: { message: "目标用户：视障大学生；具体场景：早八课间跨教学楼换教室；遇到的问题：电梯口无盲文与语音指引，走廊嘈杂难以独立寻路。", engine: { model: "qwen3.5:4b", port: OLLAMA_PORT } },
      });

      const afterStep0 = step0Res.json?.workshop || createRes.json.workshop;
      const seeds = [
        { chosen: "视障大学生早八跨教学楼无障碍寻路" },
        { fields: { 访谈对象: "大二视障学生小周", 一句原话: "每次换楼最怕找不到电梯按钮", 当时情境: "早八教学楼走廊" } },
        { hmwChoice: "我们如何帮助视障大学生在嘈杂课间独立定位无障碍电梯？", fields: { 画像名称: "小周", 核心需求: "独立准时跨楼上课", 核心阻碍: "缺少非视觉触觉锚点", 期望结果: "5分钟内安全到达" } },
        { fields: { 一句话点子: "蓝牙信标节奏震动导览手环", 使用过程: "语音输入教室号后通过左右脉冲引导转向" } },
        { fields: { 原型用途: "验证三档震动编码辨识度", 展示图说明: "手环佩戴示意与电梯口信标图" } },
        { fields: { 测试目标: "验证无视觉干预寻路成功率", 现场反馈: "转弯清晰但到达需确认信号", 本轮改进: "增加到达双长震确认" } },
      ];
      const enrichedSteps = (afterStep0.steps || []).map((st, i) => ({
        ...st, ...(seeds[i] || {}), fields: { ...(st?.fields || {}), ...(seeds[i]?.fields || {}) }, confirmed: true, completed: true,
      }));
      await httpJson(`${baseCoreUrl}/_aidt/api/workshops/${primaryWorkshopId}`, {
        method: "PUT",
        body: { id: primaryWorkshopId, workshopId: primaryWorkshopId, title: afterStep0.title, teamName: afterStep0.teamName, members: afterStep0.members, steps: enrichedSteps },
      });

      const reportRes = await httpJson(`${baseCoreUrl}/_aidt/api/workshops/${primaryWorkshopId}/report/generate`, {
        method: "POST", timeoutMs: 240_000,
        body: { fastMode: false, useLocalModel: true, engine: { model: "qwen3.5:4b", port: OLLAMA_PORT } },
      });
      const reportObj = reportRes.json?.report || {};
      if (reportObj.source !== "local-llm") {
        bugsFound.push({ scenario: "E2E-03", severity: "medium", component: "crates/aidt-engine/src/workflow.rs", summary: `Local report generation returned source='${reportObj.source}' (fallbackReason='${reportObj.fallbackReason || "none"}') instead of 'local-llm'.` });
      }

      await stopProcess(aidtAProc, "SIGTERM");
      aidtAProc = spawnDeviceA();
      await waitForHealth(`${baseAidtAUrl}/api/health`);

      const persistedRes = await httpJson(`${baseCoreUrl}/_aidt/api/workshops/${primaryWorkshopId}`);
      const persistedWs = persistedRes.json?.workshop;
      const step0NotesCount = persistedWs?.steps?.[0]?.notes?.length || 0;
      const persistedMdLen = (persistedWs?.report?.markdown || "").length;
      return {
        pass: createRes.status === 200 && step0Res.status === 200 && step0Res.json?.aiPowered === true && reportRes.status === 200 && reportObj.source === "local-llm" && persistedRes.status === 200 && persistedWs?.id === primaryWorkshopId && step0NotesCount >= 1 && persistedMdLen >= 120,
        proof: { workshopId: primaryWorkshopId, step0Http: step0Res.status, step0LatencyMs: step0Res.latencyMs, step0AiPowered: step0Res.json?.aiPowered, step0ReplyPreview: String(step0Res.json?.reply || "").slice(0, 140), reportHttp: reportRes.status, reportLatencyMs: reportRes.latencyMs, reportSource: reportObj.source, reportModel: reportObj.model, reportFallbackReason: reportObj.fallbackReason ?? null, reportMarkdownChars: (reportObj.markdown || "").length, afterRestartHttp: persistedRes.status, persistedStep0NotesCount: step0NotesCount, persistedReportMarkdownChars: persistedMdLen },
      };
    });

    await runScenario("E2E-04", "Zero Silent Cloud Fallback & Unauthorized Preset A Block", async () => {
      await httpJson(`${baseCoreUrl}/v1/runtime/policy`, { method: "POST", body: { preset: "local-only" } });
      const coreSilent = await httpJson(`${baseCoreUrl}/v1/runtime/execute`, { method: "POST", body: { capability: "text.generate", executionMode: "cloud-only", selectionMode: "silent-fallback", cloudAuthorized: true, cloudModel: cloudModelId, input: { prompt: "block" } } });
      const coreUnauth = await httpJson(`${baseCoreUrl}/v1/runtime/execute`, { method: "POST", body: { capability: "text.generate", executionMode: "cloud-only", selectionMode: "explicit-user", explicitUserCloudConsent: false, cloudAuthorized: true, cloudModel: cloudModelId, input: { prompt: "block" } } });
      const wsTarget = primaryWorkshopId || "ws-nonexistent";
      const binding = { userId: "u-r18", modelId: cloudModelId, provider: cloudProvider };
      const aidtSilent = await httpJson(`${baseCoreUrl}/_aidt/api/workshops/${wsTarget}/steps/0/message`, { method: "POST", body: { message: "block", cloud: { enabled: true, preset: "local-only", selectionMode: "silent-fallback", explicitUserCloudConsent: true, modelId: cloudModelId, provider: cloudProvider, authorizationBinding: binding } } });
      const aidtUnauth = await httpJson(`${baseCoreUrl}/_aidt/api/workshops/${wsTarget}/steps/0/message`, { method: "POST", body: { message: "block", cloud: { enabled: true, preset: "local-only", selectionMode: "explicit-user", explicitUserCloudConsent: false, modelId: cloudModelId, provider: cloudProvider, authorizationBinding: binding } } });
      if (coreSilent.status !== 403 || coreUnauth.status !== 403) {
        bugsFound.push({ scenario: "E2E-04", severity: "high", component: "crates/workspacex-core/src/gateway.rs (v1_capabilities_invoke)", summary: `/v1/runtime/execute returned HTTP ${coreSilent.status} (${coreSilent.json?.errorCode}) for silent-fallback and HTTP ${coreUnauth.status} (${coreUnauth.json?.errorCode}) for unauthorized Preset A instead of HTTP 403 Forbidden.` });
      }
      return {
        pass: coreSilent.status === 403 && coreSilent.json?.ok === false && coreUnauth.status === 403 && coreUnauth.json?.ok === false && aidtSilent.status === 403 && aidtUnauth.status === 403,
        proof: {
          coreSilentFallback: { httpStatus: coreSilent.status, ok: coreSilent.json?.ok, errorCode: coreSilent.json?.errorCode },
          coreUnauthorizedPresetA: { httpStatus: coreUnauth.status, ok: coreUnauth.json?.ok, errorCode: coreUnauth.json?.errorCode },
          aidtSilentFallback: { httpStatus: aidtSilent.status, body: aidtSilent.json },
          aidtUnauthorizedPresetA: { httpStatus: aidtUnauth.status, body: aidtUnauth.json },
        },
      };
    });

    await runScenario("E2E-05", `Real Cloud LLM ${cloudModelId} via Core /v1/runtime/execute across Presets A/B/C/D`, async () => {
      if (!cloudBaseUrl || !cloudApiKey) throw new Error("Missing KERNEL_MODEL_BASE_URL or KERNEL_MODEL_API_KEY in .env.local");
      const policyRes = await httpJson(`${baseCoreUrl}/v1/runtime/policy`, {
        method: "POST", body: { preset: "local-only", byok: { enabled: true, provider: cloudProvider, endpoint: cloudBaseUrl, model: cloudModelId, apiKey: cloudApiKey } },
      });
      const byokView = policyRes.json?.policy?.byok || {};
      const keyRedactedInApi = byokView.apiKey === undefined && byokView.apiKeyConfigured === true && typeof byokView.apiKeyMasked === "string" && byokView.apiKeyMasked.includes("****") && !JSON.stringify(policyRes.json).includes(cloudApiKey);
      const baseExec = (prompt, extra = {}) => ({ capability: "text.generate", executionMode: "cloud-only", selectionMode: "explicit-user", explicitUserCloudConsent: true, cloudAuthorized: true, cloudModel: cloudModelId, cloudProvider, input: { messages: [{ role: "user", content: prompt }] }, ...extra });
      const matrix = [
        ["presetA_localOnly_explicitConsent", { preset: "local-only" }, baseExec(`请用一句话简短回复：${RC_TAG} Preset A 云端验证成功。`)],
        ["presetB_hybridCn_reasoningSlot", { preset: "hybrid-cn" }, baseExec(`请用一句话简短回复：${RC_TAG} Preset B 推理槽位云端验证成功。`, { slotId: "chat.reasoning" })],
        ["presetB_hybridCn_fastSlotExplicitCloud", { preset: "hybrid-cn" }, baseExec(`请用一句话简短回复：${RC_TAG} Preset B 默认槽位显式云端验证。`)],
        ["presetC_hybridFlagship_reasoningSlot", { preset: "hybrid-flagship" }, baseExec(`请用一句话简短回复：${RC_TAG} Preset C 推理槽位云端验证成功。`, { slotId: "chat.reasoning" })],
        ["presetC_hybridFlagship_fastSlotExplicitCloud", { preset: "hybrid-flagship" }, baseExec(`请用一句话简短回复：${RC_TAG} Preset C 默认槽位显式云端验证。`)],
        ["presetD_custom", { preset: "custom", slots: { "chat.fast": { target: "cloud", modelId: cloudModelId, costTier: "standard", fallbackToLocal: false }, "chat.reasoning": { target: "cloud", modelId: cloudModelId, costTier: "flagship", fallbackToLocal: false } } }, { capability: "text.generate", executionMode: "auto", cloudAuthorized: true, cloudProvider, input: { messages: [{ role: "user", content: `请用一句话简短回复：${RC_TAG} Preset D 云端验证成功。` }] } }],
      ];
      const presetRuns = {};
      for (const [label, policyPatch, execBody] of matrix) {
        await httpJson(`${baseCoreUrl}/v1/runtime/policy`, { method: "POST", body: policyPatch });
        const execRes = await httpJson(`${baseCoreUrl}/v1/runtime/execute`, { method: "POST", body: execBody });
        const text = String(execRes.json?.output?.text || "").trim();
        presetRuns[label] = { httpStatus: execRes.status, latencyMs: execRes.latencyMs, ok: execRes.json?.ok, actualTarget: execRes.json?.provenance?.actualTarget, modelId: execRes.json?.provenance?.modelId, policyPreset: execRes.json?.provenance?.policyPreset, overridesPresetALocalOnly: execRes.json?.provenance?.overridesPresetALocalOnly ?? false, errorCode: execRes.json?.errorCode ?? null, replyPreview: text.slice(0, 120) };
        if (execRes.json?.ok !== true || execRes.json?.provenance?.actualTarget !== "cloud" || !text) {
          bugsFound.push({ scenario: "E2E-05", severity: "high", component: "crates/workspacex-core/src/runtime_v2.rs", summary: `Cloud execution failed on ${label}: ok=${execRes.json?.ok}, target=${execRes.json?.provenance?.actualTarget}, error=${execRes.json?.errorCode || "empty"} (${execRes.json?.errorMessage || ""}).` });
        }
      }
      const allOk = Object.values(presetRuns).every((r) => r.httpStatus === 200 && r.ok === true && r.actualTarget === "cloud" && r.replyPreview.length > 0);
      return { pass: keyRedactedInApi && allOk, proof: { cloudProvider, cloudModelId, keyRedactedInPolicyApi: keyRedactedInApi, byokApiKeyMasked: byokView.apiKeyMasked, presetRuns } };
    });

    await runScenario("E2E-06", `Real Cloud LLM ${cloudModelId} inside Embedded AIDT Step + Report`, async () => {
      await httpJson(`${baseCoreUrl}/v1/runtime/policy`, { method: "POST", body: { preset: "local-only" } });
      const cloudPayload = { enabled: true, preset: "local-only", slotId: "chat.reasoning", selectionMode: "explicit-user", explicitUserCloudConsent: true, modelId: cloudModelId, provider: cloudProvider, authorizationBinding: { userId: "usr-alice-r18", modelId: cloudModelId, provider: cloudProvider } };
      const step1Res = await httpJson(`${baseCoreUrl}/_aidt/api/workshops/${primaryWorkshopId}/steps/1/message`, {
        method: "POST", body: { message: "访谈对象：大二视障学生小周；一句原话：早八换楼最怕电梯厅嘈杂又没有触觉和语音提示；当时情境：周一早八主教学楼一层电梯厅", cloud: cloudPayload },
      });
      const cloudReportRes = await httpJson(`${baseCoreUrl}/_aidt/api/workshops/${primaryWorkshopId}/report/generate`, {
        method: "POST", timeoutMs: 240_000, body: { fastMode: false, cloud: cloudPayload },
      });
      const reportObj = cloudReportRes.json?.report || {};
      const step1Ok = step1Res.status === 200 && step1Res.json?.aiPowered === true && String(step1Res.json?.reply || "").trim().length > 0;
      const reportOk = cloudReportRes.status === 200 && reportObj.source === "cloud-llm" && reportObj.model === cloudModelId && (reportObj.markdown || "").length >= 120;
      if (!step1Ok || !reportOk) {
        bugsFound.push({ scenario: "E2E-06", severity: "high", component: "crates/aidt-engine/src/cloud_llm.rs -> crates/workspacex-core/src/runtime_v2.rs", summary: `Embedded AIDT cloud mismatch: step1(http=${step1Res.status}, aiPowered=${step1Res.json?.aiPowered}, err=${step1Res.json?.error || "none"}), report(http=${cloudReportRes.status}, source=${reportObj.source || cloudReportRes.json?.error}, reason=${reportObj.fallbackReason || cloudReportRes.json?.message || "none"}).` });
      }
      return {
        pass: step1Ok && reportOk,
        proof: { step1Http: step1Res.status, step1LatencyMs: step1Res.latencyMs, step1AiPowered: step1Res.json?.aiPowered, step1ReplyPreview: String(step1Res.json?.reply || step1Res.json?.message || "").slice(0, 140), reportHttp: cloudReportRes.status, reportLatencyMs: cloudReportRes.latencyMs, reportSource: reportObj.source ?? null, reportModel: reportObj.model ?? null, reportFallbackReason: reportObj.fallbackReason ?? null, reportMarkdownChars: (reportObj.markdown || "").length },
      };
    });

    await runScenario("E2E-07", "Self-Created Test Accounts + Cloud PostgreSQL FORCE RLS Sync + Cross-Device Hydration", async () => {
      const regAlice = await httpJson(`${baseCloudUrl}/auth/register`, { method: "POST", body: { email: "alice.r18@workspacex.local", orgId: "org-r18-alpha", orgName: `${RC_TAG} Alpha Design Lab` } });
      const regBob = await httpJson(`${baseCloudUrl}/auth/register`, { method: "POST", body: { email: "bob.r18@workspacex.local", orgId: "org-r18-beta", orgName: `${RC_TAG} Beta Design Lab` } });
      const alice = regAlice.json, bob = regBob.json;
      const devAWs = (await httpJson(`${baseCoreUrl}/_aidt/api/workshops/${primaryWorkshopId}`)).json?.workshop;
      const syncContent = { workshopId: devAWs.id, title: devAWs.title, teamName: devAWs.teamName || "", members: devAWs.members || "", updatedAt: devAWs.updatedAt, steps: devAWs.steps, artifacts: devAWs.artifacts, report: devAWs.report };
      const contentSha256 = sha256Json(syncContent);
      const opId = "rc18-op-alice-ws-0001";
      const claimBundle = {
        guestDeviceId: "rc18-mac-device-a", targetOrgId: alice.orgId,
        entries: [{ clientOpId: opId, entityKind: "aidt_studio_workshop", entityId: devAWs.id, operation: "upsert", conflictPolicy: "lww-with-copy", baseVersion: null, artifactSha256: contentSha256, createdAt: devAWs.updatedAt, payload: { ...syncContent, baseRevision: null, contentSha256 } }],
      };
      const aliceHdr = { authorization: `Bearer ${alice.token}` }, bobHdr = { authorization: `Bearer ${bob.token}` };
      const claim1 = await httpJson(`${baseCloudUrl}/sync/claim-local-bundle`, { method: "POST", headers: aliceHdr, body: claimBundle });
      const claimReplay = await httpJson(`${baseCloudUrl}/sync/claim-local-bundle`, { method: "POST", headers: aliceHdr, body: claimBundle });
      const bobList = await httpJson(`${baseCloudUrl}/sync/aidt-workshops`, { headers: bobHdr });
      const bobCrossGet = await httpJson(`${baseCloudUrl}/sync/aidt-workshops?targetOrgId=${encodeURIComponent(alice.orgId)}`, { headers: bobHdr });
      const bobCrossPost = await httpJson(`${baseCloudUrl}/sync/claim-local-bundle`, { method: "POST", headers: bobHdr, body: { guestDeviceId: "rc18-bob-dev", targetOrgId: alice.orgId, entries: [] } });
      const rawBetaRlsProbe = await cloudSrv.rawRlsProbeCount(bob.orgId);

      const alicePull = await httpJson(`${baseCloudUrl}/sync/aidt-workshops`, { headers: aliceHdr });
      const pulledRecord = alicePull.json?.workshops?.[0];
      const hydrate1 = await httpJson(`${baseAidtBUrl}/api/workshops`, { method: "POST", body: pulledRecord.payload });
      const hydrate2 = await httpJson(`${baseAidtBUrl}/api/workshops`, { method: "POST", body: pulledRecord.payload });
      const devBGet = await httpJson(`${baseAidtBUrl}/api/workshops/${primaryWorkshopId}`);
      const devBList = await httpJson(`${baseAidtBUrl}/api/workshops`);
      const devBWs = devBGet.json?.workshop;
      const matchingIdsOnDevB = (devBList.json?.workshops || []).filter((w) => w.id === primaryWorkshopId).length;
      return {
        pass: regAlice.status === 201 && regBob.status === 201 && claim1.status === 200 && claim1.json?.acceptedOpIds?.includes(opId) && claimReplay.json?.skippedDuplicateOpIds?.includes(opId) && bobList.status === 200 && bobList.json?.workshops?.length === 0 && bobCrossGet.status === 403 && bobCrossPost.status === 403 && rawBetaRlsProbe.workshopsVisibleWithoutWhere === 0 && rawBetaRlsProbe.receiptsVisibleWithoutWhere === 0 && alicePull.json?.storageAuthority === "cloud-authoritative" && hydrate1.status === 200 && hydrate2.status === 200 && devBGet.status === 200 && devBWs?.id === devAWs.id && devBWs?.updatedAt === devAWs.updatedAt && devBWs?.steps?.length === 6 && (devBWs?.report?.markdown || "") === (devAWs?.report?.markdown || "") && matchingIdsOnDevB === 1,
        proof: {
          accountsCreated: [{ email: alice.email, userId: alice.userId, orgId: alice.orgId }, { email: bob.email, userId: bob.userId, orgId: bob.orgId }],
          rlsCatalog: cloudSrv.rlsCatalog, claimAcceptedOpIds: claim1.json?.acceptedOpIds, replaySkippedDuplicateOpIds: claimReplay.json?.skippedDuplicateOpIds,
          bobWorkshopsCount: bobList.json?.workshops?.length, bobCrossOrgGetHttp: bobCrossGet.status, bobCrossOrgPostHttp: bobCrossPost.status,
          rawBetaRlsProbe, cloudRevision: pulledRecord?.revision, deviceBHydratedId: devBWs?.id, deviceBUpdatedAtMatches: devBWs?.updatedAt === devAWs.updatedAt,
          deviceBReportSource: devBWs?.report?.source, deviceBMatchingWorkshopCountAfter2Pulls: matchingIdsOnDevB,
        },
      };
    });

    await runScenario("E2E-08", "Storage Save Failure HTTP 500 Negative Verification", async () => {
      let saveFailRes = null;
      fs.chmodSync(devBWorkshopsDir, 0o555);
      try {
        saveFailRes = await httpJson(`${baseAidtBUrl}/api/workshops/${primaryWorkshopId}/report`, {
          method: "PUT", body: { markdown: "# Should Not Persist On ReadOnly Dir", confirmed: true },
        });
      } finally { fs.chmodSync(devBWorkshopsDir, 0o755); }
      const afterRestoreGet = await httpJson(`${baseAidtBUrl}/api/workshops/${primaryWorkshopId}`);
      const preserved = afterRestoreGet.json?.workshop?.report?.markdown !== "# Should Not Persist On ReadOnly Dir";
      return {
        pass: saveFailRes.status === 500 && saveFailRes.json?.error === "workshop_save_failed" && afterRestoreGet.status === 200 && preserved,
        proof: { putReportOnReadOnlyDirHttp: saveFailRes.status, errorCode: saveFailRes.json?.error, afterChmod755GetHttp: afterRestoreGet.status, originalReportPreserved: preserved },
      };
    });

    await runScenario("E2E-09", "Real Local Qwen3-TTS via Core /v1/runtime/execute on 16GB Mac", async () => {
      const ttsRes = await httpJson(`${baseCoreUrl}/v1/runtime/execute`, {
        method: "POST", timeoutMs: 180_000,
        body: { capability: "audio.synthesize", executionMode: "local-only", input: { text: "设计思维让创新落地。", voice: "vivian", language: "zh" } },
      });
      const b64 = String(ttsRes.json?.output?.audioBase64 || "");
      const wavBuf = b64 ? Buffer.from(b64, "base64") : Buffer.alloc(0);
      const riffHeader = wavBuf.length >= 12 ? wavBuf.subarray(0, 4).toString("ascii") : "";
      const waveHeader = wavBuf.length >= 12 ? wavBuf.subarray(8, 12).toString("ascii") : "";
      const validWav = wavBuf.length > 44 && riffHeader === "RIFF" && waveHeader === "WAVE";
      const prov = ttsRes.json?.provenance || {};
      if (ttsRes.status !== 200 || ttsRes.json?.ok !== true || prov.backend !== "speech.cpp" || prov.simulated !== false || !validWav) {
        bugsFound.push({ scenario: "E2E-09", severity: "high", component: "crates/workspacex-core/src/runtime_v2.rs", summary: `Local Qwen3-TTS execute failed: http=${ttsRes.status}, ok=${ttsRes.json?.ok}, backend=${prov.backend}, simulated=${prov.simulated}, err=${ttsRes.json?.errorCode || "none"}.` });
      }
      return {
        pass: ttsRes.status === 200 && ttsRes.json?.ok === true && prov.actualTarget === "local" && prov.backend === "speech.cpp" && prov.simulated === false && validWav,
        proof: {
          httpStatus: ttsRes.status, latencyMs: ttsRes.latencyMs, ok: ttsRes.json?.ok, actualTarget: prov.actualTarget,
          backend: prov.backend, modelId: prov.modelId, simulated: prov.simulated, mimeType: ttsRes.json?.output?.mimeType,
          wavBytes: wavBuf.length, riffHeader, waveHeader, wavSha256: validWav ? crypto.createHash("sha256").update(wavBuf).digest("hex") : null,
        },
      };
    });

    await httpJson(`${baseCoreUrl}/v1/runtime/policy`, { method: "POST", body: { preset: "local-only", byok: { enabled: false, clearApiKey: true } } }).catch(() => undefined);
  } finally {
    try { fs.chmodSync(devBWorkshopsDir, 0o755); } catch {}
    await stopProcess(coreProc);
    await stopProcess(aidtAProc);
    await stopProcess(aidtBProc);
    if (cloudSrv) await cloudSrv.close().catch(() => undefined);
    const routingFile = path.join(coreDataDir, "model-routing.json");
    if (fs.existsSync(routingFile)) {
      try {
        const parsed = scrubDeep(JSON.parse(fs.readFileSync(routingFile, "utf8")), secrets);
        fs.writeFileSync(routingFile, `${scrubString(JSON.stringify(parsed, null, 2), secrets)}\n`, "utf8");
      } catch {
        fs.writeFileSync(routingFile, scrubString(fs.readFileSync(routingFile, "utf8"), secrets), "utf8");
      }
    }
  }

  const passedCount = scenarios.filter((s) => s.status === "PASS").length;
  const rawReport = {
    round: ROUND_TAG, releaseCandidate: RC_TAG, timestamp: new Date().toISOString(), totalDurationMs: Math.round(performance.now() - suiteStarted),
    deployment: {
      deployDir: DEPLOY_DIR,
      binaries: {
        workspacexCore: { path: coreBin, sha256: sha256File(coreBin), bytes: fs.statSync(coreBin).size },
        aidtEngine: { path: aidtBin, sha256: sha256File(aidtBin), bytes: fs.statSync(aidtBin).size },
      },
      bundles: { aidtStudioEmbeddedFiles: countFilesRecursive(aidtStudioDir), aidtStudioStandaloneFiles: countFilesRecursive(aidtStandaloneDir) },
      ephemeralPortsUsed: { cloudAuthSync: P_CLOUD, aidtDeviceA: P_AIDT_A, aidtDeviceB: P_AIDT_B, coreGateway: P_CORE, hostOllama: OLLAMA_PORT },
    },
    cloudModelConfig: { provider: cloudProvider, modelId: cloudModelId, baseUrlConfigured: Boolean(cloudBaseUrl), apiKeyConfigured: Boolean(cloudApiKey), secretsRedacted: true },
    summary: { totalScenarios: scenarios.length, passed: passedCount, failed: scenarios.length - passedCount, bugsFoundCount: bugsFound.length },
    scenarios, bugsFound,
  };

  const sanitizedReport = scrubDeep(rawReport, secrets);
  const serialized = JSON.stringify(sanitizedReport, null, 2);
  for (const sec of secrets) if (sec && serialized.includes(sec)) throw new Error("SECURITY_ABORT: Detected unredacted secret in report!");
  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, `${serialized}\n`, "utf8");

  console.log(`[${RC_TAG} Live E2E] Completed ${scenarios.length} scenarios in ${sanitizedReport.totalDurationMs}ms: ${passedCount} PASS, ${scenarios.length - passedCount} FAIL (${bugsFound.length} live bugs recorded).`);
  for (const s of scenarios) console.log(`  - ${s.id} [${s.status}] (${s.latencyMs}ms): ${s.name}`);
  console.log(`[${RC_TAG} Live E2E] Sanitized report written to ${REPORT_PATH}`);
  if (passedCount !== scenarios.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(`[${RC_TAG} Live E2E] Fatal harness error:`, err instanceof Error ? err.message : String(err));
  process.exit(1);
});
