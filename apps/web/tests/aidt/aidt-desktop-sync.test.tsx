// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AidtStudioFrame } from "@/features/aidt/components/aidt-studio-frame";
import { buildAidtWorkshopSyncPayload } from "@/features/aidt/lib/aidt-studio-cloud-sync";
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
  id: "ws-demo", title: "Demo", confirmedCount: 1, reportConfirmed: true,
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
      return Response.json({ workshops: [{ id: "skipped", title: "Guest" }, ...(state.localExists ? [local] : [])] });
    }
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer synthetic");
    if (url.includes("/sync/claim-local-bundle")) {
      const { entries } = JSON.parse(String(init?.body));
      state.uploads.push(...entries);
      if (state.status !== 200) return new Response(null, { status: state.status });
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
  fireEvent.click(await screen.findByText("Demo"));
  const upload = await screen.findByText("仅上传所选项目");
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
  fireEvent.click(await screen.findByText("Demo"));
  fireEvent.click(await screen.findByText("仅上传所选项目"));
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
