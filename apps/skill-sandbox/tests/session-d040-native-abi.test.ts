import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { describe, expect, it } from "vitest";
import { SessionManager } from "../src/session/manager.js";
import { createSandboxServer } from "../src/server.js";
import { createHttpNativeMethodAuthorizer } from "../src/session/native-method-proof.js";
import { executeScript } from "../src/execute-script.js";
import { mountedNativePackageDigests, decodeSessionMethod, resolveNativeMethod } from "../src/session/native-method.js";

const workspace = new URL("../../../", import.meta.url);
const evidence = new URL("docs/testing/work-stack-effects-2026-10-01/cloud-20261130/chat-d040-native-abi/", workspace);
const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

async function listen(server: Server) {
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("missing loopback fixture");
  return `http://127.0.0.1:${address.port}`;
}

async function close(server: Server) {
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
}

async function candidate(stableName: string, versionId: string, methodId: string, adapter: string, source: string, exactSha256: string) {
  const script = await readFile(new URL(adapter, evidence));
  const core = await readFile(new URL(source, workspace));
  expect(hash(core)).toBe(exactSha256);
  const coreName = source.split("/").at(-1)!;
  const manifest = Buffer.from(JSON.stringify({ version: 1, methods: [
    { methodId, scriptPath: `scripts/${adapter}`, scriptSha256: hash(script) },
  ] }));
  const mounted = [
    { path: `/skills/${stableName}/scripts/${adapter}`, bytes: script },
    { path: `/skills/${stableName}/scripts/${coreName}`, bytes: core },
    { path: `/skills/${stableName}/references/native-methods.json`, bytes: manifest },
  ];
  const packageSha256 = mountedNativePackageDigests(mounted).get(stableName)!;
  return async (input: unknown) => {
    const payload = { executionId: randomUUID(), stableName, versionId, methodId, packageSha256,
      scriptSha256: hash(script), inputBase64: Buffer.from(JSON.stringify(input)).toString("base64"),
      admissionProof: "fixture-only",
    };
    const request = decodeSessionMethod(payload);
    expect(resolveNativeMethod(manifest, request.identity)).toBe(mounted[0]!.path);
    const caller = [
      'const { readFileSync } = require("node:fs");',
      'const { join } = require("node:path");',
      'const { pathToFileURL } = require("node:url");',
      'const root = process.env.SKILL_SANDBOX_INPUT_DIR;',
      `(async () => { const { run } = await import(pathToFileURL(join(root, ${JSON.stringify(adapter)})).href);`,
      'const data = JSON.parse(readFileSync(join(root, "fixture.json"), "utf8"));',
      'process.stdout.write(JSON.stringify(run(data))); })().catch(error => { console.error(error.message); process.exitCode = 1; });',
    ].join("\n");

    const root = await mkdtemp(join(tmpdir(), "wx-d040-typed-"));
    let boundSessionId: string | undefined;
    const decisions: boolean[] = [];
    const verifier = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const bytes of req) chunks.push(bytes);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const { executionId, ...method } = request.identity;
      const allowed = req.url === "/internal/native-sessions/method-proof/verify" &&
        body.sessionId === boundSessionId && body.proof === payload.admissionProof &&
        body.executionId === executionId && Object.keys(body.method).length === Object.keys(method).length &&
        Object.entries(method).every(([key, value]) => body.method[key] === value);
      decisions.push(allowed);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ allowed }));
    });
    let server: Server | undefined;
    try {
      const authorize = createHttpNativeMethodAuthorizer(await listen(verifier));
      const manager = new SessionManager({
        probe: async () => true,
        execute: async () => { throw new Error("generic shell path must not run"); },
        executeMethod: async run => {
          expect(run.scriptPath).toBe(mounted[0]!.path);
          // The controlled provider is the real repo L2 worker. Its mounted fixture
          // matches the verified route; no container or bwrap execution is claimed.
          const scriptBytes = await readFile(join(run.skills, stableName, "scripts", adapter));
          const coreBytes = await readFile(join(run.skills, stableName, "scripts", coreName));
          expect(hash(scriptBytes)).toBe(payload.scriptSha256);
          expect(hash(coreBytes)).toBe(exactSha256);
          const result = await executeScript({
            script: caller, timeoutMs: 10_000, signal: run.signal, inputFiles: [
              { name: adapter, contentBase64: scriptBytes.toString("base64") },
              { name: coreName, contentBase64: coreBytes.toString("base64") },
              { name: "fixture.json", contentBase64: run.stdin.toString("base64") },
            ],
          });
          return { executionId: run.executionId, exitCode: result.exitCode, timedOut: result.timedOut,
            output: result.exitCode === 0 ? result.stdout : result.stderr, truncated: false, cancelled: false };
        },
      }, root, undefined, authorize);
      const session = await manager.create(mounted.map(file => ({
        path: file.path, contentBase64: file.bytes.toString("base64"),
      })));
      boundSessionId = session.sessionId;
      server = createSandboxServer({ sessionManager: manager, sessionsOnly: true });
      const response = await fetch(`${await listen(server)}/sessions/${boundSessionId}/method-executions`, {
        method: "POST", headers: { authorization: `Bearer ${session.token}`, "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      expect(response.status).toBe(200);
      const result = await response.json() as {
        method: unknown; exitCode: number | null; timedOut: boolean; output: string;
      };
      expect(result.method).toEqual(request.identity);
      expect(decisions).toEqual([true, true, true]);
      if (result.exitCode !== 0 || result.timedOut) throw new Error(result.output);
      return JSON.parse(result.output);
    } finally {
      if (server) await close(server);
      await close(verifier);
      await rm(root, { recursive: true, force: true });
    }
  };
}

describe("D040 versioned typed method adapters", () => {
  it("accepts the fixed Node CLI shape over stdin/stdout for the installed adapter", async () => {
    const root = await mkdtemp(join(tmpdir(), "wx-d040-stdin-"));
    try {
      const adapter = join(root, "design-method.mjs");
      const core = await readFile(new URL("skills/work-kpi-design/kpi-design/scripts/design.cjs", workspace));
      expect(hash(core)).toBe("2e27edde253dc98cbdd8915115bb5d9b67885d25881b43f80e759400362b597e");
      await writeFile(adapter, await readFile(new URL("design-method.mjs", evidence)));
      await writeFile(join(root, "design.cjs"), core);
      const args = { syntheticOnly: true, mode: "design-new", objective: "total", reviewCadence: "day",
        parent: { kpiId: "total", unit: "orders", grain: "day" },
        children: [{ kpiId: "east", unit: "orders", grain: "day" }], tolerance: 0 };
      const result = spawnSync(process.execPath, ["--permission", `--allow-fs-read=${root}`, adapter],
        { input: JSON.stringify(args), encoding: "utf8", timeout: 5_000, env: {} });
      expect(result.status, result.stderr).toBe(0);
      expect(JSON.parse(result.stdout).decompositionChecks[0]).toMatchObject({ parent: "total", children: ["east"] });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("runs exact unchanged S162 and S158 behavior through the restricted worker", async () => {
    const design = await candidate("kpi-design", "S162-1.0.1-d040-native-test.1", "design-kpi", "design-method.mjs",
      "skills/work-kpi-design/kpi-design/scripts/design.cjs", "2e27edde253dc98cbdd8915115bb5d9b67885d25881b43f80e759400362b597e");
    const recompute = await candidate("data-validation", "S158-2.0.0-d040-native-test.1", "recompute-kpi", "recompute-method.mjs",
      "skills/work-data-validation-recompute/data-validation/scripts/recompute.cjs", "1ec0a3074289006ca051b54656fddaa48748bcd8d98f85cd6a3f18e108f2e3de");
    const grain = "day";
    const unit = "orders";
    const window = ["2026-01-01", "2026-01-02"];
    const node = (kpiId: string) => ({ kpiId, unit, grain, intent: "Count orders" });
    const designerInput = { syntheticOnly: true, mode: "design-new", objective: "Count combined orders",
      reviewCadence: grain, parent: node("total"), children: [node("east"), node("west")], tolerance: 0 };
    const designed = await design(designerInput);
    expect(designed.decompositionChecks).toMatchObject([{ parent: "total", children: ["east", "west"], relation: "sum", tolerance: 0 }]);
    expect(designed.handoff).toBe("definitions-and-observations-required");
    const check = designed.decompositionChecks[0];
    const definition = { status: "synthetic-fixture", ref: check.checkId, unit, window, groups: check.children };
    const snapshot = { ref: "frozen-observations", unit, window, rows: [[check.children[0], 7], [check.children[1], 11]] };
    const sha256 = hash(JSON.stringify([snapshot.ref, snapshot.unit, snapshot.window, snapshot.rows]));
    const data = (value: number) => ({ syntheticOnly: true, definition, snapshot: { ...snapshot, sha256 },
      claim: { value, definitionRef: definition.ref, unit, window } });
    await expect(recompute(data(18))).resolves.toMatchObject({ status: "match", recomputedValue: 18, difference: 0 });
    await expect(recompute(data(19))).resolves.toMatchObject({ status: "mismatch", recomputedValue: 18, difference: 1 });
    await expect(recompute({ ...data(18), snapshot: { ...snapshot, sha256: "0".repeat(64) } }))
      .resolves.toMatchObject({ status: "unverifiable", reason: "snapshot-mismatch", recomputedValue: null });
    await expect(design({ ...designerInput, syntheticOnly: false })).rejects.toThrow("SYNTHETIC_DESIGN_REQUIRED");
  });
});
