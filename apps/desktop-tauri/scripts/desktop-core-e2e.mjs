#!/usr/bin/env node
/**
 * Real Live-Binary Desktop Core E2E Suite for WorkspaceX.
 *
 * Spawns the compiled `workspacex-core` Rust gateway binary against an
 * isolated temporary data directory and ephemeral loopback port, then
 * exercises all 10 core product modules over real HTTP requests.
 *
 * Guarantees:
 * - Never touches `~/.workspacex` or any real user data directory.
 * - Asserts version `0.3.26` on `/_core/health`, `/_core/update-check`,
 *   and `/_core/update/check`.
 * - Asserts zero `404 LOCAL_API_ROUTE_NOT_FOUND` responses and zero HTTP 5xx
 *   errors across all tested endpoints.
 * - Cleans up child processes, mock servers, and temp directories in `finally`.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const EXPECTED_VERSION = "0.3.26";
const ALLOWED_LOCAL_ORG_GUARANTEES = new Set([
  "local-model-only",
  "no-mcp-egress",
  "no-shared-storage",
]);

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..", "..", "..");
const CORE_MANIFEST = join(REPO_ROOT, "crates", "workspacex-core", "Cargo.toml");
const BIN_NAME = process.platform === "win32" ? "workspacex-core.exe" : "workspacex-core";

function allocateFreePort() {
  return new Promise((resolvePort, rejectPort) => {
    const srv = createNetServer();
    srv.unref();
    srv.on("error", rejectPort);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => rejectPort(new Error("Failed to allocate free loopback port")));
        return;
      }
      const { port } = addr;
      srv.close((err) => {
        if (err) rejectPort(err);
        else resolvePort(port);
      });
    });
  });
}

function locateOrBuildCoreBinary() {
  const candidates = [];
  if (process.env.CARGO_TARGET_DIR && process.env.CARGO_TARGET_DIR.trim()) {
    candidates.push(join(process.env.CARGO_TARGET_DIR.trim(), "debug", BIN_NAME));
  }
  candidates.push(join(REPO_ROOT, "crates", "workspacex-core", "target", "debug", BIN_NAME));

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  const buildResult = spawnSync(
    "cargo",
    ["build", "--manifest-path", CORE_MANIFEST, "--bin", "workspacex-core"],
    {
      cwd: REPO_ROOT,
      env: process.env,
      stdio: "inherit",
    },
  );
  if (buildResult.status !== 0) {
    throw new Error(`cargo build workspacex-core failed with status ${buildResult.status}`);
  }

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(`Compiled workspacex-core binary not found in: ${candidates.join(", ")}`);
}

function startMockManifestServer(version) {
  return new Promise((resolveServer, rejectServer) => {
    const server = createServer((req, res) => {
      if (req.url === "/latest.json") {
        const body = JSON.stringify({
          version,
          notes: "Local E2E mock release manifest",
          platforms: {},
        });
        res.writeHead(200, {
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(body)),
        });
        res.end(body);
        return;
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "not found" }));
    });
    server.on("error", rejectServer);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        rejectServer(new Error("Mock manifest server failed to bind"));
        return;
      }
      resolveServer({
        server,
        url: `http://127.0.0.1:${addr.port}/latest.json`,
      });
    });
  });
}

async function waitForHealth(baseUrl, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/_core/health`);
      if (res.status === 200) {
        return await res.json();
      }
      lastErr = new Error(`Unexpected health status ${res.status}`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/_core/health: ${lastErr?.message || lastErr}`);
}

async function main() {
  const startedAt = Date.now();
  const binaryPath = locateOrBuildCoreBinary();
  const port = await allocateFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const dataDir = mkdtempSync(join(tmpdir(), "wsx-desktop-e2e-"));
  const mockManifest = await startMockManifestServer(EXPECTED_VERSION);

  let child = null;
  const stderrChunks = [];
  const results = [];

  async function requestJson(method, path, body = undefined, expectedStatuses = [200, 201]) {
    const url = `${baseUrl}${path}`;
    const headers = { accept: "application/json" };
    let payload;
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const res = await fetch(url, { method, headers, body: payload });
    const rawText = await res.text();
    let json = null;
    try {
      json = rawText ? JSON.parse(rawText) : null;
    } catch {
      json = null;
    }

    assert.ok(
      res.status < 500,
      `${method} ${path} returned HTTP ${res.status} (5xx forbidden): ${rawText.slice(0, 400)}`,
    );
    const isRouteNotFound =
      res.status === 404 &&
      (json?.code === "LOCAL_API_ROUTE_NOT_FOUND" ||
        rawText.includes("LOCAL_API_ROUTE_NOT_FOUND"));
    assert.equal(
      isRouteNotFound,
      false,
      `${method} ${path} hit 404 LOCAL_API_ROUTE_NOT_FOUND: ${rawText.slice(0, 400)}`,
    );
    assert.ok(
      expectedStatuses.includes(res.status),
      `${method} ${path} returned HTTP ${res.status}, expected ${expectedStatuses.join("/")}: ${rawText.slice(0, 400)}`,
    );
    return { status: res.status, json, rawText };
  }

  async function runModule(name, fn) {
    const t0 = Date.now();
    await fn();
    results.push({ module: name, status: "pass", durationMs: Date.now() - t0 });
  }

  try {
    const childEnv = {
      ...process.env,
      WORKSPACEX_CORE_HOST: "127.0.0.1",
      WORKSPACEX_CORE_PORT: String(port),
      WORKSPACEX_DATA_DIR: dataDir,
      WORKSPACEX_KNOWLEDGE_DB: join(dataDir, "knowledge.sqlite"),
      WORKSPACEX_POLICY_PATH: join(dataDir, "model-routing.json"),
      WORKSPACEX_MODELS_DIR: join(dataDir, "models"),
      WORKSPACEX_UPDATE_DOWNLOAD_DIR: join(dataDir, "updates"),
      WORKSPACEX_WEB_HOTFIX_DIR: join(dataDir, "web-hotfix"),
      WORKSPACEX_UPDATE_MANIFEST_URL: mockManifest.url,
      WORKSPACEX_WEB_UPSTREAM: "",
      WORKSPACEX_ISOLATED_MODE: "0",
    };
    delete childEnv.WORKSPACEX_API_UPSTREAM;

    child = spawn(binaryPath, [], {
      cwd: dataDir,
      env: childEnv,
      stdio: ["ignore", "pipe", "pipe"],
    });

    child.stderr.on("data", (chunk) => stderrChunks.push(String(chunk)));

    const health = await waitForHealth(baseUrl);

    // 1. Core Health & Update Check
    await runModule("core-health-and-update", async () => {
      assert.equal(health.ok, true);
      assert.equal(health.version, EXPECTED_VERSION);

      const u1 = await requestJson("GET", "/_core/update-check");
      assert.equal(u1.json?.current_version, EXPECTED_VERSION);

      const u2 = await requestJson("GET", "/_core/update/check");
      assert.equal(u2.json?.current_version, EXPECTED_VERSION);
    });

    // 2. Identity Local Org, Profile Patch & Notifications
    await runModule("identity-and-notifications", async () => {
      const localOrg = await requestJson("GET", "/api/identity/local-org");
      assert.ok(localOrg.json && typeof localOrg.json === "object");
      const guarantees =
        localOrg.json.guarantees ||
        localOrg.json.data?.guarantees ||
        localOrg.json.organization?.guarantees ||
        [];
      assert.ok(Array.isArray(guarantees) && guarantees.length > 0, "local-org guarantees must be non-empty");
      for (const g of guarantees) {
        const id = typeof g === "string" ? g : g?.id;
        assert.ok(
          ALLOWED_LOCAL_ORG_GUARANTEES.has(id),
          `Invalid LocalOrgGuaranteeId "${id}" returned by /api/identity/local-org`,
        );
      }

      const patchMe = await requestJson("PATCH", "/api/identity/me", {
        displayName: "E2E Desktop Tester",
      });
      assert.ok(patchMe.json && typeof patchMe.json === "object");

      const notifRead = await requestJson("POST", "/api/notifications/read", {
        ids: ["notif-e2e-1"],
      });
      assert.ok(notifRead.json && typeof notifRead.json === "object");
    });

    // 3. Chat Threads & Plan Control
    await runModule("chat-threads-and-plan-control", async () => {
      const created = await requestJson("POST", "/api/chat/threads/mutate", {
        op: "create",
        title: "E2E Live Binary Thread",
      });
      const threadId =
        created.json?.thread?.id ||
        created.json?.thread?.threadId ||
        created.json?.threadId ||
        created.json?.id;
      assert.ok(typeof threadId === "string" && threadId.length > 0, `Missing threadId: ${created.rawText}`);

      const msg = await requestJson("POST", `/api/chat/threads/${encodeURIComponent(threadId)}/messages`, {
        role: "user",
        text: "Hello from live binary E2E",
      });
      assert.ok(msg.json && typeof msg.json === "object");

      const listed = await requestJson("GET", "/api/chat/threads");
      const threads = Array.isArray(listed.json)
        ? listed.json
        : Array.isArray(listed.json?.groups)
          ? listed.json.groups.flatMap((g) => (Array.isArray(g.cards) ? g.cards : []))
          : listed.json?.items || listed.json?.threads || [];
      assert.ok(
        threads.some((t) => (t.id || t.threadId) === threadId),
        `Persisted thread ${threadId} not found in GET /api/chat/threads`,
      );

      const planState = await requestJson(
        "GET",
        `/api/plan-control/threads/${encodeURIComponent(threadId)}/state`,
      );
      assert.ok(planState.json && typeof planState.json === "object");
    });

    // 4. Projects & Project Brain
    await runModule("projects-and-brain", async () => {
      const created = await requestJson("POST", "/api/projects", {
        name: "E2E Desktop Core Project",
        description: "Created by desktop-core-e2e.mjs",
      });
      const projectId = created.json?.id || created.json?.projectId || created.json?.project?.id;
      assert.ok(typeof projectId === "string" && projectId.length > 0, `Missing projectId: ${created.rawText}`);

      const listed = await requestJson("GET", "/api/projects");
      const projects = Array.isArray(listed.json)
        ? listed.json
        : listed.json?.items || listed.json?.projects || [];
      assert.ok(
        projects.some((p) => (p.id || p.projectId) === projectId),
        `Created project ${projectId} not found in GET /api/projects`,
      );

      const previews = await requestJson("GET", "/api/home/project-previews");
      const previewItems = Array.isArray(previews.json)
        ? previews.json
        : previews.json?.items || previews.json?.projects || [];
      assert.ok(
        previewItems.some((p) => (p.id || p.projectId) === projectId),
        `Created project ${projectId} not found in GET /api/home/project-previews`,
      );

      const brainCanvas = await requestJson(
        "GET",
        `/api/projects/${encodeURIComponent(projectId)}/brain/canvas`,
      );
      assert.ok(brainCanvas.json && typeof brainCanvas.json === "object");
    });

    // 5. Deep Research
    await runModule("deep-research", async () => {
      const created = await requestJson("POST", "/api/research/guided/sessions", {
        title: "E2E Guided Research",
        brief: {
          topic: "Local-first AI workspaces",
          goal: "Verify guided research persistence",
        },
      });
      const sessionId = created.json?.sessionId || created.json?.id;
      assert.ok(typeof sessionId === "string" && sessionId.length > 0, `Missing sessionId: ${created.rawText}`);

      const listed = await requestJson("GET", "/api/research/guided/sessions");
      const sessions = Array.isArray(listed.json) ? listed.json : listed.json?.items || [];
      assert.ok(
        sessions.some((s) => (s.sessionId || s.id) === sessionId),
        `Created research session ${sessionId} not found in GET /api/research/guided/sessions`,
      );
    });

    // 6. Digital Interviews
    await runModule("digital-interviews", async () => {
      const quickCreated = await requestJson("POST", "/api/interviews/digital/quick", {
        topic: "Desktop UX Feedback",
        question: "What makes local-first desktop apps feel fast?",
      });
      const quickId = quickCreated.json?.interviewId || quickCreated.json?.id;
      assert.ok(typeof quickId === "string" && quickId.length > 0, `Missing quick interviewId: ${quickCreated.rawText}`);

      const quickFetched = await requestJson(
        "GET",
        `/api/interviews/digital/quick/${encodeURIComponent(quickId)}`,
      );
      assert.equal(quickFetched.json?.interviewId || quickFetched.json?.id, quickId);

      const batchCreated = await requestJson("POST", "/api/interviews/digital", {
        name: "E2E Batch Interview",
        topic: "Initial E2E Topic",
      });
      const batchId = batchCreated.json?.interviewId || batchCreated.json?.id;
      assert.ok(typeof batchId === "string" && batchId.length > 0, `Missing batch interviewId: ${batchCreated.rawText}`);

      const confirmed = await requestJson(
        "POST",
        `/api/interviews/digital/${encodeURIComponent(batchId)}/topic/confirm`,
        { topic: "Confirmed E2E Topic" },
      );
      assert.equal(confirmed.json?.topic, "Confirmed E2E Topic");

      const expertLib = await requestJson("GET", "/api/interviews/digital/expert-library");
      assert.ok(expertLib.json && typeof expertLib.json === "object");
    });

    // 7. Surveys
    await runModule("surveys", async () => {
      const templates = await requestJson("GET", "/api/surveys/templates");
      assert.ok(templates.json && typeof templates.json === "object");

      const created = await requestJson("POST", "/api/surveys", {
        title: "E2E Desktop Satisfaction Survey",
      });
      const surveyId = created.json?.id || created.json?.surveyId;
      assert.ok(typeof surveyId === "string" && surveyId.length > 0, `Missing surveyId: ${created.rawText}`);

      const listed = await requestJson("GET", "/api/surveys");
      const surveys = Array.isArray(listed.json) ? listed.json : listed.json?.items || [];
      assert.ok(
        surveys.some((s) => (s.id || s.surveyId) === surveyId),
        `Created survey ${surveyId} not found in GET /api/surveys`,
      );
    });

    // 8. Realtime Recording
    await runModule("realtime-recording", async () => {
      const created = await requestJson("POST", "/api/recording/realtime-asr/sessions", {
        name: "E2E Voice Note",
      });
      const recId = created.json?.id || created.json?.sessionId;
      assert.ok(typeof recId === "string" && recId.length > 0, `Missing recording sessionId: ${created.rawText}`);

      const listed = await requestJson("GET", "/api/recording/realtime-asr/sessions");
      const items = Array.isArray(listed.json) ? listed.json : listed.json?.items || [];
      assert.ok(
        items.some((s) => (s.id || s.sessionId) === recId),
        `Created recording session ${recId} not found in GET /api/recording/realtime-asr/sessions`,
      );

      const tags = await requestJson("GET", "/api/recording/realtime-asr/tags");
      assert.ok(tags.json && typeof tags.json === "object");
    });

    // 9. Whiteboard & Canvas Templates
    await runModule("whiteboard-and-canvas", async () => {
      const templates = await requestJson("GET", "/api/canvas/templates");
      assert.ok(templates.json && typeof templates.json === "object");

      const created = await requestJson("POST", "/api/whiteboards", {
        name: "E2E Architecture Board",
      });
      const boardId = created.json?.id || created.json?.boardId;
      assert.ok(typeof boardId === "string" && boardId.length > 0, `Missing boardId: ${created.rawText}`);

      const listed = await requestJson("GET", "/api/whiteboards");
      const boards = Array.isArray(listed.json) ? listed.json : listed.json?.items || [];
      assert.ok(
        boards.some((b) => (b.id || b.boardId) === boardId),
        `Created whiteboard ${boardId} not found in GET /api/whiteboards`,
      );
    });

    // 10. Home / Tasks / Inbox / Feedback
    await runModule("home-tasks-inbox-feedback", async () => {
      const tasks = await requestJson("GET", "/api/tasks/today");
      assert.ok(tasks.json && typeof tasks.json === "object");

      const inbox = await requestJson("GET", "/api/inbox");
      assert.ok(inbox.json && typeof inbox.json === "object");

      const inboxCounts = await requestJson("GET", "/api/inbox/counts");
      assert.ok(inboxCounts.json && typeof inboxCounts.json === "object");

      const feedback = await requestJson("GET", "/api/feedback");
      assert.ok(feedback.json && typeof feedback.json === "object");

      const homeConfig = await requestJson("GET", "/api/organizations/guest-local-org/home-config");
      assert.ok(homeConfig.json && typeof homeConfig.json === "object");
    });

    const summary = {
      ok: true,
      version: EXPECTED_VERSION,
      binaryPath,
      port,
      modulesPassed: results.length,
      totalDurationMs: Date.now() - startedAt,
      results,
    };

    console.log(
      `\n[desktop-core-e2e] PASS: ${summary.modulesPassed}/${summary.modulesPassed} modules green on workspacex-core v${summary.version} (${summary.totalDurationMs}ms)`,
    );
    console.log(JSON.stringify(summary, null, 2));
  } catch (err) {
    console.error("\n[desktop-core-e2e] FAIL:", err?.stack || err);
    if (stderrChunks.length > 0) {
      console.error("[desktop-core-e2e] workspacex-core stderr:\n" + stderrChunks.join(""));
    }
    process.exitCode = 1;
  } finally {
    if (child && !child.killed) {
      child.kill("SIGTERM");
      await new Promise((resolveExit) => {
        const timer = setTimeout(() => {
          try {
            child.kill("SIGKILL");
          } catch {
            // ignore
          }
          resolveExit();
        }, 3000);
        child.once("exit", () => {
          clearTimeout(timer);
          resolveExit();
        });
      });
    }
    await new Promise((resolveClose) => mockManifest.server.close(() => resolveClose()));
    try {
      rmSync(dataDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup errors
    }
  }
}

await main();
