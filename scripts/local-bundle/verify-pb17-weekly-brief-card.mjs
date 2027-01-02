#!/usr/bin/env node
/**
 * PB17 —— 在大脑页打开周会准备卡（断网 sandbox-exec 契约闭环 + 回环 HTTP API 往返 + 零外联核验，Refs #9030）。
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import http from "node:http";
import { createRequire } from "node:module";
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
    console.error("PB17 离线沙箱验收当前仅支持 macOS (sandbox-exec)。");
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
      join(ROOT, "apps", "web", "tsconfig.json"),
      fileURLToPath(import.meta.url),
      "--inside-sandbox",
      ...process.argv.slice(2),
    ],
    { stdio: "inherit" },
  );
  process.exit(r.status ?? 1);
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

const contracts = await import(
  pathToFileURL(join(ROOT, "packages", "contracts", "src", "chat-knowledge-graph.ts")).href
);

// 在断网沙箱内启动真实回环 HTTP 服务，验证前端 knowledge-graph-api 契约解析与单项目零泄露约束
const recordedBriefRequests = [];
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const rawBody = Buffer.concat(chunks).toString("utf8");
    res.setHeader("content-type", "application/json; charset=utf-8");

    if (req.method === "GET" && req.url === "/knowledge-graph/personal/project-scope") {
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          projects: [
            {
              projectId: "proj-xinghe",
              name: "星河项目",
              kind: "general",
              status: "active",
              selected: true,
              needsAuthorizationConfirm: false,
              chatAiSourceEnabled: true,
              eligibleForRetrieval: true,
            },
            {
              projectId: "proj-shanmu",
              name: "杉木项目",
              kind: "workshop",
              status: "active",
              selected: true,
              needsAuthorizationConfirm: false,
              chatAiSourceEnabled: true,
              eligibleForRetrieval: true,
            },
          ],
          selectedProjectIds: ["proj-xinghe", "proj-shanmu"],
          eligibleProjectIds: ["proj-xinghe", "proj-shanmu"],
          excludedByAiSourceProjectIds: [],
          updatedAt: "2027-01-02T11:00:00.000Z",
        }),
      );
      return;
    }

    if (req.method === "POST" && req.url === "/knowledge-graph/personal/project-brief") {
      const parsedIn = contracts.BuildPersonalProjectBriefIn.parse(JSON.parse(rawBody));
      recordedBriefRequests.push(parsedIn);

      if (parsedIn.purpose === "project_preview") {
        assert.equal(parsedIn.selectedProjectIds.length, 1);
        assert.equal(parsedIn.selectedProjectIds[0], parsedIn.targetProjectId);
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            purpose: "project_preview",
            targetProjectId: "proj-xinghe",
            dataAsOf: "2027-01-02T11:05:00+08:00",
            inferenceLocation: {
              mode: "local",
              modelId: "qwen3.5:4b-mlx",
              degradedReason: null,
            },
            coveredProjectIds: ["proj-xinghe"],
            unprocessedProjectIds: [],
            excludedScopes: [],
            degradedChannels: [],
            omissions: [],
            topActions: [
              {
                rank: 1,
                category: "due_commitment",
                summary: "「星河项目」有效事项：星河客户验收改至周四 15:00–16:00。",
                isSuggestion: false,
                citationRefCodes: ["A2"],
              },
            ],
            timeConflicts: [],
            unverifiedItems: [],
            completedTasks: [
              {
                refCode: "T1",
                taskId: "task-t1",
                projectId: "proj-xinghe",
                title: "提交验收清单",
              },
            ],
            previewDraftText:
              "客户验收改为周四 15:00–16:00，验收清单已提交。会上请确认验收结论由谁记录（建议）。",
            citations: [
              {
                refCode: "A2",
                kind: "claim",
                id: "clm-a2",
                projectId: "proj-xinghe",
                projectName: "星河项目",
                statement: "星河客户验收改至周四 15:00–16:00。",
                triState: "confirmed",
                claimKind: "decision",
                anchor: null,
              },
            ],
          }),
        );
        return;
      }

      res.statusCode = 200;
      res.end(
        JSON.stringify({
          purpose: "personal_brief",
          targetProjectId: null,
          dataAsOf: "2027-01-02T11:05:00+08:00",
          inferenceLocation: {
            mode: "local",
            modelId: "qwen3.5:4b-mlx",
            degradedReason: null,
          },
          coveredProjectIds: ["proj-xinghe", "proj-shanmu"],
          unprocessedProjectIds: ["proj-overflow"],
          excludedScopes: [{ scopeLabel: "我的长期记忆", reason: "MEMORY_PAUSED" }],
          degradedChannels: ["vector", "graph"],
          omissions: [
            {
              ref: "unprocessed:1",
              reason: "budget",
              compliance: false,
              explain: "还有 1 个已选授权项目超出单次预算未纳入比较。",
            },
          ],
          topActions: [
            {
              rank: 1,
              category: "verified_conflict",
              summary: "时段重叠 30 分钟（15:30–16:00）：优先保留星河验收，协商杉木访谈改期。",
              isSuggestion: true,
              citationRefCodes: ["A2", "B1"],
            },
          ],
          timeConflicts: [
            {
              overlapStartAt: "2027-01-07T15:30:00+08:00",
              overlapEndAt: "2027-01-07T16:00:00+08:00",
              overlapMinutes: 30,
              ownerUserId: "u-me",
              leftRefCode: "A2",
              rightRefCode: "B1",
              goalRefCode: null,
              recommendedOption: "优先保留星河客户验收。",
              alternativeOption: "协调杉木同事代为主持。",
              missingConfirmation: "杉木受访者尚未确认能否改期。",
            },
          ],
          unverifiedItems: [],
          completedTasks: [
            {
              refCode: "T1",
              taskId: "task-t1",
              projectId: "proj-xinghe",
              title: "提交验收清单",
            },
          ],
          previewDraftText: null,
          citations: [
            {
              refCode: "A2",
              kind: "claim",
              id: "clm-a2",
              projectId: "proj-xinghe",
              projectName: "星河项目",
              statement: "星河客户验收改至周四 15:00–16:00。",
              triState: "confirmed",
              claimKind: "decision",
              anchor: null,
            },
            {
              refCode: "B1",
              kind: "claim",
              id: "clm-b1",
              projectId: "proj-shanmu",
              projectName: "杉木项目",
              statement: "周四 15:30–16:30 主持杉木访谈。",
              triState: "pending",
              claimKind: "todo",
              anchor: null,
            },
          ],
        }),
      );
      return;
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ message: "not found" }));
  });
});

await new Promise((res) => server.listen(0, "127.0.0.1", res));
const port = server.address().port;
const baseUrl = `http://127.0.0.1:${port}`;

try {
  const scopeRaw = await fetch(`${baseUrl}/knowledge-graph/personal/project-scope`).then((r) =>
    r.json(),
  );
  const scope = contracts.KgPersonalProjectScope.parse(scopeRaw);
  assert.equal(scope.projects.length, 2);

  const personalBriefRaw = await fetch(`${baseUrl}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      purpose: "personal_brief",
      selectedProjectIds: scope.selectedProjectIds,
      targetProjectId: null,
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  }).then((r) => r.json());
  const personalBrief = contracts.BuildPersonalProjectBriefOut.parse(personalBriefRaw);
  assert.equal(personalBrief.topActions.length, 1);
  assert.equal(personalBrief.completedTasks.length, 1);

  const previewRaw = await fetch(`${baseUrl}/knowledge-graph/personal/project-brief`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      purpose: "project_preview",
      selectedProjectIds: ["proj-xinghe"],
      targetProjectId: "proj-xinghe",
      windowStartAt: "2027-01-05T00:00:00+08:00",
      windowEndAt: "2027-01-12T00:00:00+08:00",
      timezone: "Asia/Shanghai",
    }),
  }).then((r) => r.json());
  const preview = contracts.BuildPersonalProjectBriefOut.parse(previewRaw);
  assert.equal(preview.previewDraftText?.includes("建议"), true);
  assert.equal(JSON.stringify(preview).includes("杉木"), false);

  // 在断网沙箱内同步重跑 Vitest 组件套件，确保 UI 行为 100% 离线可复现
  const vitestRun = spawnSync(
    "npx",
    ["vitest", "run", "tests/brain/pb17-weekly-brief-card.test.tsx"],
    {
      cwd: join(ROOT, "apps", "web"),
      encoding: "utf8",
    },
  );
  assert.equal(vitestRun.status, 0, `离线沙箱内 Vitest 失败:\n${vitestRun.stderr || vitestRun.stdout}`);

  const nonLoopback = inspectNonLoopbackSockets([process.pid]);
  assert.deepEqual(nonLoopback, []);

  const report = {
    issue: "#9030",
    item: "PB17",
    title: "在大脑页打开周会准备卡",
    startedAt,
    completedAt: new Date().toISOString(),
    sandboxKernelOffline: preflightChecks,
    nonLoopbackSocketCount: nonLoopback.length,
    contractRoundtrip: {
      scopeProjectsLoaded: scope.projects.length,
      briefRequestsValidated: recordedBriefRequests.length,
      personalBriefTopActions: personalBrief.topActions.length,
      completedTasksFolded: personalBrief.completedTasks.length,
      previewSingleProjectOnly: true,
      previewZeroOtherProjectLeak: !JSON.stringify(preview).includes("杉木"),
      previewContainsSuggestionTag: preview.previewDraftText?.includes("建议") ?? false,
    },
    offlineUiTestSuite: {
      spec: "apps/web/tests/brain/pb17-weekly-brief-card.test.tsx",
      exitCode: vitestRun.status,
      verifiedAnchors: [
        "home-prepare-weekly-btn",
        "brain-tab-my-projects",
        "brief-scope-selector",
        "brief-reauth-badge",
        "brief-inference-location",
        "brief-memory-paused-badge",
        "brief-channel-status",
        "brief-collapse-toggle",
        "brief-top-actions",
        "brief-completed-tasks",
        "brief-citation-A2",
        "brief-audience-switch",
        "brief-mode-personal",
        "brief-mode-project-preview",
        "brief-preview-lock-banner",
        "brief-copy-preview-btn",
      ],
    },
  };

  if (values.output) {
    await mkdir(dirname(resolve(values.output)), { recursive: true });
    await writeFile(resolve(values.output), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }
  console.log(JSON.stringify(report, null, 2));
} finally {
  server.close();
}
