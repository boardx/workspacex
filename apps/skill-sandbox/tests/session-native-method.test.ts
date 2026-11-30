import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { handleSessionRequest } from "../src/session/http.js";
import { SessionManager } from "../src/session/manager.js";
import { mountedNativePackageDigests, nativeMethodArguments, type SessionMethodAuthorizer } from "../src/session/native-method.js";
import { createHttpNativeMethodAuthorizer } from "../src/session/native-method-proof.js";
import type { SessionMethodExecutionInput } from "../src/session/provider.js";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
const hash = (value: Buffer) => createHash("sha256").update(value).digest("hex");
const script = Buffer.from("import json,sys\nprint(json.dumps({'total':sum(json.load(sys.stdin)['groups'])}))\n");
const scriptPath = "/skills/synthetic-report/scripts/sum.py";
const scriptSha256 = hash(script);
const mounted = [
  { path: "/skills/synthetic-report/SKILL.md", bytes: Buffer.from("# Synthetic report") },
  { path: scriptPath, bytes: script },
  { path: "/skills/synthetic-report/references/native-methods.json", bytes: Buffer.from(JSON.stringify({
    version: 1, methods: [{ methodId: "sum-groups", scriptPath: "scripts/sum.py", scriptSha256 }],
  })) },
];
const executionId = "11111111-1111-4111-8111-111111111111";
const input = Buffer.from('{"groups":[7,11]}');
const requestBody = {
  executionId, stableName: "synthetic-report", versionId: "report-v1", methodId: "sum-groups",
  packageSha256: mountedNativePackageDigests(mounted).get("synthetic-report")!, scriptSha256,
  inputBase64: input.toString("base64"), admissionProof: "controlled-proof",
};

async function setup(authorize?: SessionMethodAuthorizer) {
  const root = await mkdtemp(join(tmpdir(), "wx-method-"));
  roots.push(root);
  const execute = vi.fn(async () => { throw new Error("Shell must not execute"); });
  const executeMethod = vi.fn(async (run: SessionMethodExecutionInput) => {
    const { groups } = JSON.parse(run.stdin.toString("utf8")) as { groups: number[] };
    const total = groups.reduce((sum, value) => sum + value, 0);
    return { executionId: run.executionId, exitCode: 0, output: JSON.stringify({ total }),
      timedOut: false, cancelled: false, truncated: false };
  });
  const manager = new SessionManager({ probe: async () => true, execute, executeMethod }, root, undefined, authorize);
  const session = await manager.create(mounted.map(file => ({ path: file.path, contentBase64: file.bytes.toString("base64") })),
    undefined, undefined, "trusted-owner");

  async function request(payload: unknown, token = session.token, operation = "method-executions") {
    const req = Readable.from([Buffer.from(JSON.stringify(payload))]) as IncomingMessage;
    req.method = "POST";
    req.url = `/sessions/${session.sessionId}/${operation}`;
    req.headers = { authorization: `Bearer ${token}` };
    let status = 0;
    let body: any;
    const res = Object.assign(new EventEmitter(), { writeHead: (code: number) => { status = code; },
      end: (raw: string) => { body = JSON.parse(raw); } }) as unknown as ServerResponse;
    await handleSessionRequest(req, res, manager);
    return { status, body };
  }

  return { manager, session, execute, executeMethod, request };
}

describe("private typed method execution", () => {
  it("selects only fixed Python or restricted Node argv for a canonical mounted script", () => {
    expect(nativeMethodArguments(scriptPath)).toEqual(["/usr/bin/python3", "-I", "-B", scriptPath]);
    const js = "/skills/synthetic-report/scripts/sum.mjs";
    expect(nativeMethodArguments(js)).toEqual([
      "/usr/local/bin/node", "--permission", "--allow-fs-read=/skills/synthetic-report", js,
    ]);
    for (const path of [
      "/workspace/other.py", "/skills/synthetic-report/../scripts/sum.py",
      scriptPath + " --other", scriptPath + "\n", "/skills/synthetic-report/scripts/sum.cjs",
    ]) expect(() => nativeMethodArguments(path)).toThrow("INVALID_SESSION_METHOD");
  });

  it("cannot execute with a session bearer alone or another session's token", async () => {
    const { manager, executeMethod, request } = await setup();
    const other = await manager.create();
    await expect(request(requestBody, other.token)).resolves.toMatchObject({ status: 404 });
    await expect(request(requestBody)).resolves.toMatchObject({ status: 503, body: { error: "SESSION_METHOD_UNAVAILABLE" } });
    expect(executeMethod).not.toHaveBeenCalled();
  });

  it("authorizes the precise mounted method and input, returns one complete receipt and caches that invocation", async () => {
    const authorize = vi.fn<SessionMethodAuthorizer>().mockResolvedValue(true);
    const { session, execute, executeMethod, request } = await setup(authorize);
    const result = await request(requestBody);
    expect(result).toMatchObject({ status: 200, body: { executionId, exitCode: 0, output: '{"total":18}',
      timedOut: false, cancelled: false, truncated: false, method: {
        executionId, versionId: "report-v1", methodId: "sum-groups", inputSha256: hash(input), scriptSha256,
      } } });
    expect(JSON.stringify(result)).not.toContain(requestBody.admissionProof);
    const scope = { ...result.body.method, sessionId: session.sessionId, owner: "trusted-owner", admissionProof: "controlled-proof" };
    expect(authorize).toHaveBeenCalledTimes(3);
    expect(authorize.mock.calls.map(([value]) => value)).toEqual([scope, scope, scope]);
    expect(execute).not.toHaveBeenCalled();
    expect(executeMethod).toHaveBeenCalledWith(expect.objectContaining({ executionId, scriptPath, stdin: input }));
    expect(executeMethod.mock.calls[0]![0]).not.toHaveProperty("command");
    await expect(request(requestBody)).resolves.toEqual(result);
    expect(executeMethod).toHaveBeenCalledTimes(1);
    const otherInput = Buffer.from('{"groups":[7,12]}').toString("base64");
    await expect(request({ ...requestBody, inputBase64: otherInput })).resolves.toMatchObject({ status: 409 });
    expect(executeMethod).toHaveBeenCalledTimes(1);

    authorize.mockResolvedValue(false);
    await expect(request(requestBody)).resolves.toMatchObject({ status: 403 });
    expect(executeMethod).toHaveBeenCalledTimes(1);
  });

  it("revalidates the exact proof and invocation over bounded HTTP before returning the result", async () => {
    let granted = true;
    const seen: unknown[] = [];
    const listener = createServer(async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      seen.push(body);
      const allowed = granted && req.url === "/internal/native-sessions/method-proof/verify"
        && req.method === "POST" && !req.headers.authorization && body.proof === "controlled-proof";
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ allowed }));
    });
    await new Promise<void>(resolve => listener.listen(0, "127.0.0.1", resolve));
    try {
      const address = listener.address();
      if (!address || typeof address === "string") throw new Error("missing controlled verifier");
      const { session, executeMethod, request } = await setup(createHttpNativeMethodAuthorizer(`http://127.0.0.1:${address.port}`));
      await expect(request(requestBody)).resolves.toMatchObject({ status: 200, body: { output: '{"total":18}' } });
      expect(seen).toHaveLength(3);
      expect(seen[0]).toMatchObject({ proof: "controlled-proof", sessionId: session.sessionId, executionId,
        method: { stableName: requestBody.stableName, methodId: requestBody.methodId, inputSha256: hash(input) } });
      granted = false;
      await expect(request(requestBody)).resolves.toMatchObject({ status: 403 });
      expect(executeMethod).toHaveBeenCalledTimes(1);
    } finally {
      listener.closeAllConnections();
      await new Promise<void>(resolve => listener.close(() => resolve()));
    }
  });

  it("reads only an already successful cached result through the same exact grant", async () => {
    const authorize = vi.fn<SessionMethodAuthorizer>().mockResolvedValue(true);
    const { session, executeMethod, request } = await setup(authorize);
    const { inputBase64: _, ...rest } = requestBody;
    const receipt = { ...rest, inputSha256: hash(input) };
    const read = (body = receipt) => request(body, session.token, "method-results");
    await expect(read()).resolves.toMatchObject({ status: 404 });
    expect(executeMethod).not.toHaveBeenCalled();
    const execution = await request(requestBody);
    await expect(read()).resolves.toEqual(execution);
    await expect(read({ ...receipt, inputSha256: "0".repeat(64) })).resolves.toMatchObject({ status: 409 });
    authorize.mockResolvedValue(false);
    await expect(read()).resolves.toMatchObject({ status: 403 });
    expect(executeMethod).toHaveBeenCalledTimes(1);
  });

  it("rejects a foreign package, arbitrary shell text, different script, and pre-dispatch revocation", async () => {
    const authorize = vi.fn<SessionMethodAuthorizer>().mockResolvedValue(true);
    const { executeMethod, request } = await setup(authorize);
    await expect(request({ ...requestBody, packageSha256: "0".repeat(64) })).resolves.toMatchObject({ status: 403 });
    expect(authorize).not.toHaveBeenCalled();
    for (const value of [
      { ...requestBody, command: "echo bypass" },
      { ...requestBody, scriptSha256: "0".repeat(64) },
      { ...requestBody, stableName: "synthetic-report\n" },
    ]) await expect(request(value)).resolves.toMatchObject({ status: 400 });
    authorize.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await expect(request(requestBody)).resolves.toMatchObject({ status: 403 });
    expect(executeMethod).not.toHaveBeenCalled();
  });
});
