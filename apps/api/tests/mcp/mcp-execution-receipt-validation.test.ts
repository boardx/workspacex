import { expect, it, vi } from "vitest";
import { MCP_EXECUTION_LIMITS } from "@repo/contracts/mcp-execution-snapshot";
import { toOrgId } from "../../src/domain/org-id";
import { PgMcpExecutionSnapshot } from "../../src/infrastructure/mcp/pg-mcp-execution-snapshot";
import { mcpExecutionDigest } from "../../src/infrastructure/mcp/mcp-execution-digest";

const request = {
  orgId: toOrgId("synthetic-org"), attemptId: "run:0", leaseEpoch: 1, toolCallId: "tool-call",
  toolName: "mcp__crm-readonly__lookup_account", toolArgs: { accountRef: "synthetic-account" },
};
const policyOutput = {
  type: "object",
  properties: { accountRef: { type: "string" }, version: { type: "integer" } },
  required: ["accountRef", "version"],
  additionalProperties: false,
};
const valid = { content: [], structuredContent: { accountRef: "synthetic-account", version: 3 } };

type SnapshotConstructor = ConstructorParameters<typeof PgMcpExecutionSnapshot>;

function fixture(result: unknown, prior?: unknown) {
  const runtime = {
    name: request.toolName, canonicalName: "mcp:crm-readonly.lookup_account", description: "Synthetic lookup",
    schemaFingerprint: "v2:" + "1".repeat(64), inputSchema: { type: "object" }, outputSchema: policyOutput,
  };
  const frozen = {
    runtime,
    tool: { fullName: runtime.canonicalName, signature: "lookup_account", description: "", serverId: "crm-readonly",
      schemaFingerprint: runtime.schemaFingerprint, authScope: "全体成员", sideEffect: "只读" },
    whitelistEntry: { toolFullName: runtime.canonicalName, state: "在授权范围内", elevationDecision: null },
    reviewId: "0377f2f9-6183-4c4c-b0c6-5252d194daf4", endpoint: "https://example.invalid",
  };
  const facts = { agent_id: "agent", agent_version_id: "version", requester_id: "member" };
  const snapshot = { ...facts, tools: [frozen] };
  const queries: string[] = [];
  const query = vi.fn(async (sql: string) => {
    queries.push(sql);
    if (sql.startsWith("SELECT tool_name")) return { rows: prior === undefined ? [] : [{
      tool_name: request.toolName, args_digest: mcpExecutionDigest(request.toolArgs), status: "succeeded", result: prior,
    }] };
    if (sql.startsWith("SELECT count")) return { rows: [{ n: "0" }] };
    if (sql.startsWith("SELECT isolation_request_id")) return { rows: [{ status: "pending", isolation_request_id: null }] };
    if (sql.includes("RETURNING tool_call_id")) return { rows: [{ tool_call_id: request.toolCallId }] };
    return { rows: [] };
  });
  const db = { withTenant: async (_org: unknown, consume: (session: { query: typeof query }) => unknown) => consume({ query }) };
  const execute = vi.fn(async () => result);
  const service = new PgMcpExecutionSnapshot(db as unknown as SnapshotConstructor[0],
    { withSnapshot: async (_context: unknown, consume: (state: unknown) => unknown) =>
      consume({ active: true, leaseValid: true, attemptId: request.attemptId }) } as SnapshotConstructor[1],
    { check: async () => ({ allowed: true }) } as unknown as SnapshotConstructor[2],
    {} as SnapshotConstructor[3], execute as SnapshotConstructor[4]);
  // Scope admission is covered by the real DB suite; this uses only the run receipt state machine.
  Object.assign(service, { facts: async () => facts, stored: async () => snapshot,
    view: () => undefined, eligible: async () => [frozen], recheck: async () => undefined });
  return { service, execute, queries };
}

it("persists validated structured results and serves a valid existing receipt without transport", async () => {
  const fresh = fixture(valid);
  await expect(fresh.service.invoke("run", request)).resolves.toEqual(valid);
  expect(fresh.execute).toHaveBeenCalledTimes(1);
  expect(fresh.queries.some(sql => sql.includes("SET status='succeeded'"))).toBe(true);
  const existing = fixture(valid, valid);
  await expect(existing.service.invoke("run", request)).resolves.toEqual(valid);
  expect(existing.execute).not.toHaveBeenCalled();
});

it.each([
  { id: "tool-declared-error", value: { ...valid, isError: true } },
  { id: "incompatible-structured-output", value: { content: [], structuredContent: { accountRef: "synthetic-account", version: "invalid" } } },
  { id: "missing-structured-output", value: { content: [] } },
  { id: "unbounded-multibyte-output", value: { ...valid, content: ["界".repeat(Math.ceil(MCP_EXECUTION_LIMITS.maxResultBytes / 3))] } },
])("keeps $id unconfirmed and refuses cached replay", async ({ value }) => {
  const fresh = fixture(value);
  await expect(fresh.service.invoke("run", request)).rejects.toThrow("mcp_execution_unconfirmed");
  expect(fresh.queries.some(sql => sql.includes("SET status='succeeded'"))).toBe(false);
  expect(fresh.queries.some(sql => sql.includes("SET status='unconfirmed'"))).toBe(true);
  const prior = fixture(valid, value);
  await expect(prior.service.invoke("run", request)).rejects.toThrow("mcp_execution_unconfirmed");
  expect(prior.execute).not.toHaveBeenCalled();
});
