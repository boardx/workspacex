import { describe, expect, it, vi } from "vitest";
import {
  computeCanonicalSha256,
  pullCloudAidtWorkshopsToLocal,
  syncLocalAidtWorkshopsToCloud,
} from "@/features/aidt/lib/aidt-studio-cloud-sync";

const SYNTHETIC_TOKEN = "syn_tok_9f8e7d6c5b4a3210";
const SYNTHETIC_ORG = "syn-org-cloud-1";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function headersToRecord(init?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {};
  new Headers(init).forEach((value, key) => {
    out[key.toLowerCase()] = value;
  });
  return out;
}

describe("aidt-studio-cloud-sync", () => {
  it("is a strict no-op with zero network calls when unauthenticated or using forbidden placeholder token", async () => {
    const fetchMock = vi.fn();

    for (const badAuth of [
      { sessionToken: undefined, orgId: SYNTHETIC_ORG },
      { sessionToken: "", orgId: SYNTHETIC_ORG },
      { sessionToken: "session-cookie", orgId: SYNTHETIC_ORG },
      { sessionToken: SYNTHETIC_TOKEN, orgId: undefined },
      { sessionToken: SYNTHETIC_TOKEN, orgId: "   " },
    ]) {
      const pushRes = await syncLocalAidtWorkshopsToCloud({
        ...badAuth,
        fetchImpl: fetchMock as unknown as typeof fetch,
      });
      expect(pushRes.skipped).toBe(true);
      expect(pushRes.reason).toBe("unauthenticated");

      const pullRes = await pullCloudAidtWorkshopsToLocal({
        ...badAuth,
        fetchImpl: fetchMock as unknown as typeof fetch,
      });
      expect(pullRes.skipped).toBe(true);
      expect(pullRes.reason).toBe("unauthenticated");
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("computes deterministic canonical SHA-256 regardless of object key order", async () => {
    const hashA = await computeCanonicalSha256({
      b: 2,
      a: 1,
      nested: { z: "last", a: "first" },
    });
    const hashB = await computeCanonicalSha256({
      nested: { a: "first", z: "last" },
      a: 1,
      b: 2,
    });
    expect(hashA).toMatch(/^[a-f0-9]{64}$/);
    expect(hashA).toBe(hashB);
  });

  it("reads local /_aidt/api/workshops, hashes canonically, and posts to /sync/claim-local-bundle with real auth headers only", async () => {
    const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const headers = headersToRecord(init?.headers);
      const body = typeof init?.body === "string" ? init.body : undefined;
      calls.push({ url, method, headers, body });

      if (url === "/_aidt/api/workshops" && method === "GET") {
        return jsonResponse({
          workshops: [{ id: "syn-ws-101", title: "Synthetic Workshop 101" }],
        });
      }
      if (url === "/_aidt/api/workshops/syn-ws-101" && method === "GET") {
        return jsonResponse({
          workshop: {
            id: "syn-ws-101",
            title: "Synthetic Workshop 101",
            teamName: "Synthetic Team",
            members: "Alex Synthetic",
            updatedAt: "2026-12-15T12:00:00.000Z",
            steps: [{ idx: 0, title: "Empathize" }],
            artifacts: { canvas: { cards: 3 } },
            report: { markdown: "# Synthetic Report" },
          },
        });
      }
      if (url === "https://api.synthetic.local/sync/claim-local-bundle" && method === "POST") {
        const parsed = JSON.parse(body ?? "{}");
        return jsonResponse({
          ok: true,
          acceptedOpIds: parsed.entries.map((e: { clientOpId: string }) => e.clientOpId),
          skippedDuplicateOpIds: [],
          conflicts: [],
          syncedAt: "2026-12-15T12:00:05.000Z",
        });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    const result = await syncLocalAidtWorkshopsToCloud({
      sessionToken: SYNTHETIC_TOKEN,
      orgId: SYNTHETIC_ORG,
      guestDeviceId: "syn-desktop-01",
      cloudApiBase: "https://api.synthetic.local",
      knownRevisions: { "syn-ws-101": 2 },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(result.skipped).toBe(false);
    expect(result.storageAuthority).toBe("cloud-authoritative");
    expect(result.localCleanupPerformed).toBe(false);
    expect(result.localCleanupRequiresUserAuthorization).toBe(true);
    expect(result.entriesSubmitted).toBe(1);
    expect(result.syncedCount).toBe(1);
    expect(result.syncedAt).toBe("2026-12-15T12:00:05.000Z");

    // Verify local requests never received cloud session token and never auto-deleted local files
    const localCalls = calls.filter((c) => c.url.startsWith("/_aidt/api/"));
    expect(localCalls).toHaveLength(2);
    for (const c of localCalls) {
      expect(c.method).toBe("GET");
      expect(c.headers.authorization).toBeUndefined();
      expect(c.url).not.toContain(SYNTHETIC_TOKEN);
    }

    // Verify cloud request used real Authorization header and never leaked token into URL
    const cloudCall = calls.find((c) => c.url.endsWith("/sync/claim-local-bundle"));
    expect(cloudCall).toBeDefined();
    expect(cloudCall?.url).not.toContain(SYNTHETIC_TOKEN);
    expect(cloudCall?.headers.authorization).toBe(`Bearer ${SYNTHETIC_TOKEN}`);
    expect(cloudCall?.headers["x-org-id"]).toBe(SYNTHETIC_ORG);

    const submitted = JSON.parse(cloudCall?.body ?? "{}");
    expect(submitted.targetOrgId).toBe(SYNTHETIC_ORG);
    expect(submitted.entries).toHaveLength(1);
    expect(submitted.entries[0].entityKind).toBe("aidt_studio_workshop");
    expect(submitted.entries[0].baseVersion).toBe(2);
    expect(submitted.entries[0].payload.baseRevision).toBe(2);
    expect(submitted.entries[0].payload.contentSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("pulls synced workshops from GET /sync/aidt-workshops and hydrates only missing local workshops", async () => {
    const hydratedBodies: unknown[] = [];
    const shaExisting = "1".repeat(64);
    const shaMissing = "2".repeat(64);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const headers = headersToRecord(init?.headers);

      if (url.startsWith("https://api.synthetic.local/sync/aidt-workshops") && method === "GET") {
        expect(url).not.toContain(SYNTHETIC_TOKEN);
        expect(headers.authorization).toBe(`Bearer ${SYNTHETIC_TOKEN}`);
        expect(headers["x-org-id"]).toBe(SYNTHETIC_ORG);
        return jsonResponse({
          ok: true,
          orgId: SYNTHETIC_ORG,
          syncedAt: "2026-12-15T12:10:00.000Z",
          workshops: [
            {
              workshopId: "syn-ws-existing",
              orgId: SYNTHETIC_ORG,
              userId: "syn-user-1",
              title: "Already Local",
              teamName: "Team 1",
              members: "Alice",
              revision: 1,
              contentSha256: shaExisting,
              payload: {
                workshopId: "syn-ws-existing",
                title: "Already Local",
                teamName: "Team 1",
                members: "Alice",
                updatedAt: "2026-12-15T12:00:00.000Z",
                steps: [],
                artifacts: {},
                report: null,
                baseRevision: null,
                contentSha256: shaExisting,
              },
              isConflictCopy: false,
              conflictOfWorkshopId: null,
              sourceDeviceId: "syn-dev-a",
              updatedAt: "2026-12-15T12:00:00.000Z",
              syncedAt: "2026-12-15T12:10:00.000Z",
            },
            {
              workshopId: "syn-ws-new-device",
              orgId: SYNTHETIC_ORG,
              userId: "syn-user-1",
              title: "Hydrated From Cloud",
              teamName: "Team 2",
              members: "Bob",
              revision: 3,
              contentSha256: shaMissing,
              payload: {
                workshopId: "syn-ws-new-device",
                title: "Hydrated From Cloud",
                teamName: "Team 2",
                members: "Bob",
                updatedAt: "2026-12-15T12:05:00.000Z",
                steps: [{ idx: 1, name: "Define" }],
                artifacts: { hmw: ["How might we sync offline?"] },
                report: { summary: "Cloud summary" },
                baseRevision: 2,
                contentSha256: shaMissing,
              },
              isConflictCopy: false,
              conflictOfWorkshopId: null,
              sourceDeviceId: "syn-dev-a",
              updatedAt: "2026-12-15T12:05:00.000Z",
              syncedAt: "2026-12-15T12:10:00.000Z",
            },
          ],
        });
      }

      if (url === "/_aidt/api/workshops" && method === "GET") {
        expect(headers.authorization).toBeUndefined();
        return jsonResponse({
          workshops: [{ id: "syn-ws-existing", title: "Already Local" }],
        });
      }

      if (url === "/_aidt/api/workshops" && method === "POST") {
        expect(headers.authorization).toBeUndefined();
        hydratedBodies.push(JSON.parse(String(init?.body ?? "{}")));
        return jsonResponse({ ok: true });
      }

      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    const result = await pullCloudAidtWorkshopsToLocal({
      sessionToken: SYNTHETIC_TOKEN,
      orgId: SYNTHETIC_ORG,
      cloudApiBase: "https://api.synthetic.local",
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(result.skipped).toBe(false);
    expect(result.storageAuthority).toBe("cloud-authoritative");
    expect(result.workshops).toHaveLength(2);
    expect(result.existingLocalCount).toBe(1);
    expect(result.hydratedCount).toBe(1);
    expect(hydratedBodies).toHaveLength(1);
    expect(hydratedBodies[0]).toMatchObject({
      workshopId: "syn-ws-new-device",
      title: "Hydrated From Cloud",
      teamName: "Team 2",
    });
  });

  it("overwrites stale existing local workshops via PUT /_aidt/api/workshops/:id when overwriteStaleLocal is true", async () => {
    const localMutations: Array<{ method: string; url: string; body: Record<string, unknown> }> = [];
    const shaUpToDate = "3".repeat(64);
    const shaStale = "4".repeat(64);

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const headers = headersToRecord(init?.headers);

      if (url.startsWith("https://api.synthetic.local/sync/aidt-workshops") && method === "GET") {
        return jsonResponse({
          ok: true,
          orgId: SYNTHETIC_ORG,
          syncedAt: "2026-12-16T01:00:00.000Z",
          workshops: [
            {
              workshopId: "syn-ws-current",
              orgId: SYNTHETIC_ORG,
              userId: "syn-user-1",
              title: "Up To Date",
              teamName: "Team 1",
              members: "Alice",
              revision: 2,
              contentSha256: shaUpToDate,
              payload: {
                workshopId: "syn-ws-current",
                title: "Up To Date",
                teamName: "Team 1",
                members: "Alice",
                updatedAt: "2026-12-16T00:00:00.000Z",
                steps: [],
                artifacts: {},
                report: null,
                baseRevision: 1,
                contentSha256: shaUpToDate,
              },
              isConflictCopy: false,
              conflictOfWorkshopId: null,
              sourceDeviceId: "syn-dev-a",
              updatedAt: "2026-12-16T00:00:00.000Z",
              syncedAt: "2026-12-16T01:00:00.000Z",
            },
            {
              workshopId: "syn-ws-stale",
              orgId: SYNTHETIC_ORG,
              userId: "syn-user-1",
              title: "Newer Cloud Rev 5",
              teamName: "Team 2",
              members: ["Bob", "Carol"],
              revision: 5,
              contentSha256: shaStale,
              payload: {
                workshopId: "syn-ws-stale",
                title: "Newer Cloud Rev 5",
                teamName: "Team 2",
                members: ["Bob", "Carol"],
                updatedAt: "2026-12-16T00:45:00.000Z",
                steps: [{ idx: 2, name: "Ideate" }],
                artifacts: {},
                report: null,
                baseRevision: 4,
                contentSha256: shaStale,
              },
              isConflictCopy: false,
              conflictOfWorkshopId: null,
              sourceDeviceId: "syn-dev-b",
              updatedAt: "2026-12-16T00:45:00.000Z",
              syncedAt: "2026-12-16T01:00:00.000Z",
            },
          ],
        });
      }

      if (url === "/_aidt/api/workshops" && method === "GET") {
        expect(headers.authorization).toBeUndefined();
        return jsonResponse({
          workshops: [
            {
              id: "syn-ws-current",
              title: "Up To Date",
              updatedAt: "2026-12-16T00:00:00.000Z",
              revision: 2,
            },
            {
              id: "syn-ws-stale",
              title: "Old Local Rev 3",
              updatedAt: "2026-12-15T20:00:00.000Z",
              revision: 3,
            },
          ],
        });
      }

      if (url.startsWith("/_aidt/api/workshops") && (method === "PUT" || method === "POST")) {
        expect(headers.authorization).toBeUndefined();
        localMutations.push({
          method,
          url,
          body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
        });
        return jsonResponse({ ok: true });
      }

      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });

    const result = await pullCloudAidtWorkshopsToLocal({
      sessionToken: SYNTHETIC_TOKEN,
      orgId: SYNTHETIC_ORG,
      cloudApiBase: "https://api.synthetic.local",
      overwriteStaleLocal: true,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(result.existingLocalCount).toBe(2);
    expect(result.hydratedCount).toBe(1);
    expect(localMutations).toHaveLength(1);
    expect(localMutations[0]?.method).toBe("PUT");
    expect(localMutations[0]?.url).toBe("/_aidt/api/workshops/syn-ws-stale");
    expect(localMutations[0]?.body).toMatchObject({
      workshopId: "syn-ws-stale",
      title: "Newer Cloud Rev 5",
      members: "Bob, Carol",
      updatedAt: "2026-12-16T00:45:00.000Z",
    });
  });
});
