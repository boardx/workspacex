// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AidtStudioFrame } from "@/features/aidt/components/aidt-studio-frame";
import { buildAidtWorkshopSyncPayload, compactDesktopWorkshop, pullCloudAidtWorkshopsToLocal } from "@/features/aidt/lib/aidt-studio-cloud-sync";
import { desktopAidtSync } from "@/features/aidt/lib/aidt-desktop-sync";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/session/session-provider", () => ({
  useOptionalSession: () => ({
    status: "authenticated",
    session: { currentOrgId: "org", userId: "user", sessionToken: "synthetic" },
  }),
}));

const auth = { tenantId: "org", userId: "user", sessionToken: "synthetic", syncAuthorized: true };
const local = {
  id: "ws-demo", title: "Demo", teamName: "Group A", confirmedCount: 1, reportConfirmed: true,
  steps: [{ confirmed: true, interviews: [{ transcript: "模拟" }] }],
  artifacts: { saved: ["ok"] }, report: { confirmed: true, markdown: "# Report" },
};
const time = "2026-12-23T00:00:00Z";

function server() {
  const state = {
    revision: 0, status: 200, localExists: true, tampered: false, remoteTitle: local.title,
    uploads: [] as { entityId: string; baseVersion: number }[], reads: [] as string[],
  };
  const request: typeof fetch = async (input, init) => {
    const url = String(input);
    if (url.startsWith("/_aidt/")) {
      expect(new Headers(init?.headers).has("Authorization")).toBe(false);
      if (url.endsWith("/ws-demo")) {
        state.reads.push(url);
        return state.localExists ? Response.json({ workshop: local }) : new Response(null, { status: 404 });
      }
      if (init?.method === "POST") {
        expect(JSON.parse(String(init.body))).toMatchObject({ workshopId: local.id, steps: local.steps });
        state.localExists = true;
      }
      return Response.json({ workshops: [{ id: "skipped", title: "Demo", teamName: "Group B" }, ...(state.localExists ? [local] : [])] });
    }
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer synthetic");
    if (url.includes("/sync/claim-local-bundle")) {
      const { entries } = JSON.parse(String(init?.body));
      state.uploads.push(...entries);
      if (state.status !== 200) return new Response("private upstream error", { status: state.status });
      state.revision++;
      return Response.json({
        ok: true, conflicts: [], skippedDuplicateOpIds: [], acceptedOpIds: [entries[0].clientOpId], syncedAt: time,
      });
    }
    if (!url.includes("/sync/aidt-workshops")) return new Response(null, { status: 404 });
    expect(init?.cache).toBe("no-store");
    const payload = await buildAidtWorkshopSyncPayload({ ...local, title: state.remoteTitle });
    const cloud = {
      ...payload, orgId: "org", userId: "user", revision: state.revision, syncedAt: time,
      payload: state.tampered ? { ...payload, steps: [] } : payload,
    };
    return Response.json({ ok: true, orgId: "org", syncedAt: time, workshops: state.revision ? [cloud] : [] });
  };
  vi.stubGlobal("fetch", request);
  return state;
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_EDITION", "local");
  vi.stubGlobal("crypto", webcrypto);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("never auto-claims on desktop login or reconnect, then verifies just the chosen project", async () => {
  const state = server();
  render(<AidtStudioFrame />);
  window.dispatchEvent(new Event("online"));
  fireEvent.click(screen.getByTestId("aidt-desktop-sync"));
  expect(await screen.findByText("Group B")).toBeVisible();
  expect(screen.getAllByText("Demo")).toHaveLength(2);
  expect(screen.getByText(/项目级名单、封面和标签保留在本机/)).toBeVisible();
  fireEvent.click(screen.getByText("Group A"));
  const upload = await screen.findByText("仅上传所选小组");
  expect(state.uploads).toEqual([]);
  fireEvent.click(upload);
  expect(await screen.findByText(/与云端一致/)).toBeVisible();
  expect(screen.getByText(/云端 · r1 · 1\/6 · 报告已归档/)).toBeVisible();
  fireEvent.click(screen.getByText("刷新云端数据"));
  expect(await screen.findByText(/与云端一致/)).toBeVisible();
  expect(state.uploads).toMatchObject([{ entityId: local.id, baseVersion: 0 }]);
  expect(state.reads.every((url) => url.endsWith("/ws-demo"))).toBe(true);
});

it("does not show success when cloud registration rejects a large payload", async () => {
  const state = server();
  state.status = 413;
  render(<AidtStudioFrame />);
  fireEvent.click(screen.getByTestId("aidt-desktop-sync"));
  fireEvent.click(await screen.findByText("Group A"));
  fireEvent.click(await screen.findByText("仅上传所选小组"));
  expect(await screen.findByRole("alert")).toHaveTextContent("超过云端上传限制");
});

it("refuses stale revisions and detects altered cloud data even when the receipt hash matches", async () => {
  const state = server();
  const sync = desktopAidtSync(auth, "/api");
  state.revision = 3;
  await sync.sync(local.id, 3);
  expect(state.uploads).toEqual([]);
  state.remoteTitle = "Updated elsewhere";
  await expect(sync.sync(local.id, 2)).rejects.toThrow("conflict");
  state.tampered = true;
  await expect(sync.check(local.id, await sync.list())).rejects.toThrow("invalid");
  expect(state.uploads).toEqual([]);
});

it("restores a missing cloud project without overwriting existing local edits", async () => {
  const state = server();
  const sync = desktopAidtSync(auth, "/api");
  state.revision = 1;
  await expect(sync.restore(local.id, 1)).rejects.toThrow("conflict");
  state.localExists = false;
  await sync.restore(local.id, 1);
  expect((await sync.check(local.id, await sync.list())).matches).toBe(true);
  expect(state.uploads).toEqual([]);
});

it("reports an unexpected HTTP status without exposing the upstream response body", async () => {
  const state = server();
  state.status = 502;
  render(<AidtStudioFrame />);
  fireEvent.click(screen.getByTestId("aidt-desktop-sync"));
  fireEvent.click(await screen.findByText("Group A"));
  fireEvent.click(await screen.findByText("仅上传所选小组"));
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("HTTP 502");
  expect(alert).not.toHaveTextContent("private upstream error");
});

// ~103 KiB UTF-8 but far fewer UTF-16 code units.
const html = "<p>" + "访谈记录".repeat(4350) + "</p>";
const large = {
  ...local,
  updatedAt: time,
  artifacts: { saved: [html, "saved", null], drafts: [html, "draft", null], canvasMarkdown: { 0: "# Note" } },
};

it("uploads only one compact record, then reads and restores the original across both sync paths", async () => {
  const full = await buildAidtWorkshopSyncPayload(large);
  expect(new TextEncoder().encode(JSON.stringify(full)).length).toBeGreaterThan(100 * 1024);
  let present = true;
  let remote: typeof full | undefined;
  const uploads: string[] = [];
  const restored: unknown[] = [];
  const request: typeof fetch = async (url, init) => {
    if (String(url).startsWith("/_aidt/")) {
      if (init?.method === "POST") {
        restored.push(JSON.parse(String(init.body)));
        return Response.json({ ok: true });
      }
      if (url === "/_aidt/api/workshops?createDefault=false") return Response.json({ workshops: present ? [local] : [] });
      return present ? Response.json({ workshop: large }) : new Response(null, { status: 404 });
    }
    if (init?.method === "POST") {
      uploads.push(String(init.body));
      const { entries } = JSON.parse(String(init.body));
      expect(entries).toHaveLength(1);
      remote = entries[0].payload;
      return Response.json({ ok: true, acceptedOpIds: [entries[0].clientOpId], skippedDuplicateOpIds: [], conflicts: [], syncedAt: time });
    }
    return Response.json({
      ok: true, orgId: "org", syncedAt: time,
      workshops: remote ? [{ ...remote, orgId: "org", userId: "user", revision: 1, syncedAt: time, payload: remote }] : [],
    });
  };
  const sync = desktopAidtSync(auth, "/api", request);
  await sync.sync(local.id, 0);
  expect(new TextEncoder().encode(uploads[0]).length).toBeLessThan(100 * 1024);
  expect(remote).toEqual({
    ...full, baseRevision: 0, artifacts: { ...large.artifacts, drafts: [null, "draft", null] },
  });
  expect((await sync.check(local.id, await sync.list())).matches).toBe(true);
  await sync.sync(local.id, 1);
  expect(uploads).toHaveLength(1);
  present = false;
  await sync.restore(local.id, 1);
  expect(restored).toMatchObject([{ artifacts: large.artifacts, steps: large.steps, report: large.report }]);
  const web = await pullCloudAidtWorkshopsToLocal({
    sessionToken: "synthetic", orgId: "org", cloudApiBase: "/api", hydrateLocal: false, fetchImpl: request,
  });
  expect(web.workshops[0]?.payload).toEqual({ ...full, baseRevision: 0 });
  expect(large.artifacts.drafts[0]).toBe(html);
});

it("leaves small and ambiguous legacy drafts untouched", async () => {
  const small = await buildAidtWorkshopSyncPayload({ ...local, artifacts: { drafts: ["x"], saved: ["x"] } });
  expect(compactDesktopWorkshop(small)).toBe(small);
  const ambiguous = await buildAidtWorkshopSyncPayload({
    ...large, artifacts: { saved: [html, "x", "y"], drafts: [html, "", null] },
  });
  expect(compactDesktopWorkshop(ambiguous)).toBe(ambiguous);
});

it("does not expand a valid legacy writeback or accept altered steps, report or metadata", async () => {
  const full = await buildAidtWorkshopSyncPayload({
    ...large, artifacts: { saved: [html, "second"], drafts: [html, null] },
  });
  const wire = compactDesktopWorkshop(full);
  expect(wire.artifacts).toEqual({ saved: [html, "second"], drafts: ["", null] });
  const record = {
    ...wire, orgId: "org", userId: "user", revision: 1, syncedAt: time, payload: wire,
  };
  let current = record;
  const sync = desktopAidtSync(auth, "/api", async (url) =>
    url === "/_aidt/api/workshops?createDefault=false" ? Response.json({ workshops: [] }) :
    String(url).startsWith("/_aidt/") ? new Response(null, { status: 404 }) :
      Response.json({ ok: true, orgId: "org", syncedAt: time, workshops: [current] }));
  expect((await sync.list()).cloud[0]?.payload).toEqual(full);
  const legacy = await buildAidtWorkshopSyncPayload(wire);
  current = { ...record, ...legacy, payload: legacy };
  expect((await sync.list()).cloud[0]?.payload).toEqual(legacy);
  for (const changed of [
    { ...record, payload: { ...wire, steps: [] } },
    { ...record, payload: { ...wire, report: null } },
    { ...record, payload: { ...wire, contentSha256: "f".repeat(64) } },
    { ...record, teamName: "Forged team" },
    { ...record, payload: { ...wire, artifacts: { saved: ["modified", "second"], drafts: ["", null] } } },
  ]) {
    current = changed;
    await expect(sync.restore(local.id, 1)).rejects.toThrow("invalid");
  }
});

it("expands a server-named conflict copy only under its verified original identity", async () => {
  const full = await buildAidtWorkshopSyncPayload(large);
  const wire = compactDesktopWorkshop(full);
  const copy = { ...wire, title: full.title + " (Conflict Copy)", workshopId: full.workshopId + "--conflict-op" };
  const record = {
    ...copy, orgId: "org", userId: "user", revision: 1, syncedAt: time, payload: copy,
    isConflictCopy: true, conflictOfWorkshopId: full.workshopId,
  };
  const sync = desktopAidtSync(auth, "/api", async (url) =>
    url === "/_aidt/api/workshops?createDefault=false" ? Response.json({ workshops: [] }) :
    String(url).startsWith("/_aidt/") ? new Response(null, { status: 404 }) :
      Response.json({ ok: true, orgId: "org", syncedAt: time, workshops: [record] }));
  const result = await sync.check(copy.workshopId, await sync.list());
  expect(result.remote?.payload.artifacts).toEqual(full.artifacts);
  expect(result.remote?.workshopId).toBe(copy.workshopId);
  record.conflictOfWorkshopId = "another-source";
  await expect(sync.restore(copy.workshopId, 1)).rejects.toThrow("invalid");
});
