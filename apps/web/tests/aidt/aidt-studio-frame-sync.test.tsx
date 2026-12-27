// @vitest-environment jsdom
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BROWSER_STAGING_NAMESPACE_PREFIX } from "@/features/aidt/lib/aidt-offline-staging";
import {
  AidtStudioFrame,
  DEFAULT_AIDT_CLOUD_MODELS,
} from "@/features/aidt/components/aidt-studio-frame";

const SYNTHETIC_TOKEN = "syn_tok_frame_9988776655";
const SYNTHETIC_ORG = "syn-org-frame-1";
const SYNTHETIC_SHA = "d".repeat(64);

const navState = vi.hoisted(() => ({ search: "" }));
const sessionState = vi.hoisted(() => ({
  value: null as {
    status: "loading" | "anonymous" | "authenticated" | "dependency-failed";
    session: {
      sessionToken: string;
      userId: string;
      orgIds: readonly string[];
      currentOrgId: string;
      expiresAt: string;
    } | null;
  } | null,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(navState.search) }));
vi.mock("@/components/session/session-provider", () => ({ useOptionalSession: () => sessionState.value }));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function setAuthenticatedSession() {
  sessionState.value = {
    status: "authenticated",
    session: {
      sessionToken: SYNTHETIC_TOKEN,
      userId: "syn-user-frame",
      orgIds: [SYNTHETIC_ORG],
      currentOrgId: SYNTHETIC_ORG,
      expiresAt: "2027-01-01T00:00:00.000Z",
    },
  };
}

function makeCloudWorkshop(params: {
  workshopId: string;
  title: string;
  revision?: number;
  baseRevision?: number | null;
  isConflictCopy?: boolean;
  conflictOfWorkshopId?: string | null;
  updatedAt?: string;
  syncedAt?: string;
  steps?: unknown[];
}) {
  const updatedAt = params.updatedAt ?? "2026-12-16T09:00:00.000Z";
  const syncedAt = params.syncedAt ?? "2026-12-16T09:01:00.000Z";
  return {
    workshopId: params.workshopId,
    orgId: SYNTHETIC_ORG,
    userId: "syn-user-frame",
    title: params.title,
    teamName: "Team Frame",
    members: "Synthetic Member",
    revision: params.revision ?? 1,
    contentSha256: SYNTHETIC_SHA,
    payload: {
      workshopId: params.workshopId,
      title: params.title,
      teamName: "Team Frame",
      members: "Synthetic Member",
      updatedAt,
      steps: params.steps ?? [],
      artifacts: {},
      report: null,
      baseRevision: params.baseRevision ?? null,
      contentSha256: SYNTHETIC_SHA,
    },
    storageAuthority: "cloud-authoritative" as const,
    isConflictCopy: params.isConflictCopy ?? false,
    conflictOfWorkshopId: params.conflictOfWorkshopId ?? null,
    sourceDeviceId: "syn-dev-1",
    updatedAt,
    syncedAt,
  };
}

function listStagedLocalStorageKeys(): string[] {
  const keys: string[] = [];
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const k = window.localStorage.key(i);
    if (k?.startsWith(BROWSER_STAGING_NAMESPACE_PREFIX)) keys.push(k);
  }
  return keys;
}

function expectOfflineMarker() {
  const keys = listStagedLocalStorageKeys();
  expect(keys).toHaveLength(1);
  const staged = window.localStorage.getItem(keys[0]!);
  expect(JSON.parse(staged!)).toMatchObject({
    tenantId: SYNTHETIC_ORG,
    userId: "syn-user-frame",
    storageAuthority: "offline-recovery-staging",
    workshopId: "__aidt_offline_recovery_marker__",
  });
  expect(staged).not.toContain(SYNTHETIC_TOKEN);
}

function requestCloudAccess(origin = window.location.origin, source?: Window) {
  const iframe = screen.getByTestId("aidt-studio-iframe") as HTMLIFrameElement;
  fireEvent(window, new MessageEvent("message", {
    origin,
    source: source ?? iframe.contentWindow,
    data: { type: "wsx:aidt-cloud-access" },
  }));
}

describe("AidtStudioFrame cloud-authoritative sync", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    navState.search = "";
    sessionState.value = null;
    window.localStorage.clear();
    vi.unstubAllEnvs();
    vi.stubEnv("NEXT_PUBLIC_EDITION", "cloud");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.synthetic.local");
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    globalThis.fetch = originalFetch;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("ignores cloud access requests from other origins or windows", () => {
    render(<AidtStudioFrame />);
    requestCloudAccess("https://other.example");
    expect(screen.queryByTestId("aidt-studio-model-policy-panel")).toBeNull();
    requestCloudAccess(window.location.origin, window);
    expect(screen.queryByTestId("aidt-studio-model-policy-panel")).toBeNull();
    requestCloudAccess();
    expect(screen.getByText("工作坊云端授权")).toBeVisible();
  });

  it("requires explicit authorization for hosted group models and permits revocation", () => {
    setAuthenticatedSession();
    document.documentElement.dataset.edition = "cloud";
    try {
      render(<AidtStudioFrame groupScope={{ projectId: "p1", groupId: "ws-a" }} />);
      expect(screen.getByTestId("aidt-studio-iframe")).toHaveAttribute("src", "/_aidt/index.html?groupId=ws-a&imageService=workspace");
      const header = screen.getByTestId("aidt-studio-topbar");
      expect(header).toHaveAttribute("data-aidt-execution-mode", "template");
      requestCloudAccess();
      fireEvent.change(screen.getByLabelText("选择 AIDT 模型"), { target: { value: "workspacex-cloud" } });
      fireEvent.click(screen.getByRole("checkbox"));
      fireEvent.click(screen.getByRole("button", { name: "确认使用云端模型" }));
      expect(header).toHaveAttribute("data-aidt-execution-mode", "explicit-cloud");
      expect(header).toHaveAttribute("data-aidt-cloud-model", "workspacex-cloud");
      fireEvent.click(screen.getByRole("button", { name: "关闭工作坊云端授权" }));
      expect(screen.queryByTestId("aidt-studio-model-policy-panel")).toBeNull();
      expect(header).toHaveAttribute("data-aidt-execution-mode", "explicit-cloud");
      requestCloudAccess();
      expect(screen.getByText("已授权模型 · workspacex-cloud")).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "切回模板引导" }));
      expect(header).toHaveAttribute("data-aidt-execution-mode", "template");
    } finally {
      delete document.documentElement.dataset.edition;
    }
  });

  it("keeps group inference local under preset A", () => {
    setAuthenticatedSession();
    document.documentElement.dataset.edition = "local";
    try {
      globalThis.fetch = vi.fn(async () => new Response("", { status: 503 }));
      render(<AidtStudioFrame groupScope={{ projectId: "p1", groupId: "ws-a", hasGroupEngine: true }} />);
      expect(screen.getByTestId("aidt-studio-iframe")).toHaveAttribute("src", "/_aidt/index.html?groupId=ws-a");
      expect(screen.getByTestId("aidt-studio-topbar")).toHaveAttribute("data-aidt-execution-mode", "local");
      requestCloudAccess();
      expect(screen.queryByLabelText("选择 AIDT 模型")).toBeNull();
      expect(screen.getByTestId("aidt-studio-model-policy-panel")).toHaveTextContent("A 模式仅使用本机引擎");
    } finally {
      delete document.documentElement.dataset.edition;
    }
  });

  it("renders local mode with zero cloud fetches and clean iframe src when unauthenticated", () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<AidtStudioFrame />);

    const topbar = screen.getByTestId("aidt-studio-topbar");
    expect(topbar).toHaveAttribute("data-sync-phase", "unauthenticated");
    expect(topbar).toHaveAttribute("data-aidt-execution-mode", "local");
    expect(topbar).toHaveAttribute("data-storage-authority", "offline-recovery-staging");
    expect(screen.queryByTestId("aidt-desktop-sync")).toBeNull();

    const iframe = screen.getByTestId("aidt-studio-iframe");
    expect(iframe).toHaveAttribute("src", "/_aidt/index.html");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["cloud", "local"])("syncs one workshop with a scoped bearer only on cloud requests (%s)", async (edition) => {
    vi.stubEnv("NEXT_PUBLIC_EDITION", edition);
    setAuthenticatedSession();

    const claims: Array<{ entityId: string; payload: { contentSha256: string } }> = [];
    const recordedCalls: Array<{ url: string; method: string; auth?: string; orgId?: string }> = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const headers = new Headers(init?.headers);
      recordedCalls.push({
        url,
        method,
        auth: headers.get("authorization") ?? undefined,
        orgId: headers.get("x-org-id") ?? undefined,
      });

      if (url === (edition === "local" ? "/_aidt/api/workshops?createDefault=false" : "/_aidt/api/workshops") && method === "GET") {
        return jsonResponse({
          workshops: [{ id: "syn-ws-frame-1", title: "Synthetic Frame Workshop" }],
        });
      }
      if (url === "/_aidt/api/workshops/syn-ws-frame-1" && method === "GET") {
        return jsonResponse({
          workshop: {
            id: "syn-ws-frame-1", title: "Synthetic Frame Workshop", teamName: "Team Frame",
            members: "Synthetic Member", updatedAt: "2026-12-15T12:30:00.000Z", steps: [], artifacts: {}, report: null,
          },
        });
      }
      if (url === "https://api.synthetic.local/sync/claim-local-bundle" && method === "POST") {
        const parsed = JSON.parse(String(init?.body ?? "{}"));
        claims.push(...parsed.entries);
        return jsonResponse({
          ok: true,
          acceptedOpIds: parsed.entries.map((e: { clientOpId: string }) => e.clientOpId),
          skippedDuplicateOpIds: [],
          conflicts: [],
          syncedAt: "2026-12-15T12:30:05.000Z",
        });
      }
      if (
        url === `https://api.synthetic.local/sync/aidt-workshops?targetOrgId=${SYNTHETIC_ORG}` &&
        method === "GET"
      ) {
        return jsonResponse({
          ok: true,
          orgId: SYNTHETIC_ORG,
          storageAuthority: "cloud-authoritative",
          syncedAt: "2026-12-15T12:30:05.000Z",
          workshops: claims.map(({ entityId, payload }) => ({
            ...makeCloudWorkshop({
              workshopId: entityId,
              title: "Synthetic Frame Workshop",
              updatedAt: "2026-12-15T12:30:00.000Z",
              syncedAt: "2026-12-15T12:30:05.000Z",
            }),
            contentSha256: payload.contentSha256,
            payload,
          })),
        });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<AidtStudioFrame />);

    const topbar = screen.getByTestId("aidt-studio-topbar");
    expect(topbar).toHaveAttribute("data-storage-authority", "cloud-authoritative");
    if (edition === "local") {
      // Desktop requires an explicit project selection before it can make a claim.
      expect(recordedCalls).toHaveLength(0);
      const syncButton = screen.getByTestId("aidt-desktop-sync");
      expect(syncButton).toBeVisible();
      fireEvent.click(syncButton);
      fireEvent.click(await screen.findByText("Synthetic Frame Workshop"));
      const upload = await screen.findByRole("button", { name: "仅上传所选小组" });
      expect(claims).toHaveLength(0);
      fireEvent.click(upload);
      expect(await screen.findByText(/与云端一致/)).toBeVisible();
    } else {
      await waitFor(() => expect(topbar).toHaveAttribute("data-sync-phase", "synced"));
    }
    expect(claims).toMatchObject([{
      entityId: "syn-ws-frame-1",
      payload: { workshopId: "syn-ws-frame-1", title: "Synthetic Frame Workshop" },
    }]);

    const iframe = screen.getByTestId("aidt-studio-iframe");
    const src = iframe.getAttribute("src") ?? "";
    expect(src).toBe("/_aidt/index.html");
    expect(src).not.toContain(SYNTHETIC_TOKEN);

    const cloudCalls = recordedCalls.filter((c) => c.url.startsWith("https://api.synthetic.local"));
    expect(cloudCalls.map((c) => c.method)).toEqual(
      edition === "local" ? ["GET", "GET", "GET", "POST", "GET"] : ["POST", "GET"],
    );
    for (const c of cloudCalls) {
      expect(c.auth).toBe(`Bearer ${SYNTHETIC_TOKEN}`);
      expect(c.orgId).toBe(SYNTHETIC_ORG);
      expect(c.url).not.toContain(SYNTHETIC_TOKEN);
    }
    const localCalls = recordedCalls.filter((c) => c.url.startsWith("/_aidt/api/"));
    expect(localCalls.some((c) => c.url === "/_aidt/api/workshops/syn-ws-frame-1")).toBe(true);
    for (const c of localCalls) {
      expect(c.auth).toBeUndefined();
      expect(c.url).not.toContain(SYNTHETIC_TOKEN);
    }
  });

  it("shows offline-staged status when cloud sync fails while authenticated", async () => {
    setAuthenticatedSession();

    const fetchMock = vi.fn(async () => {
      throw new Error("Synthetic offline network failure");
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<AidtStudioFrame />);

    await waitFor(() => {
      expect(screen.getByTestId("aidt-studio-topbar")).toHaveAttribute("data-sync-phase", "offline-staged");
    });
    expectOfflineMarker();
  });

  it("enforces Preset A fail-closed in model policy panel when unauthenticated and never switches to cloud silently", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/v1/runtime/policy") {
        return new Response("Service Unavailable", { status: 503 });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<AidtStudioFrame />);

    const header = screen.getByTestId("aidt-studio-topbar");
    expect(header).toHaveAttribute("data-model-visibility", "local-default");
    expect(fetchMock).not.toHaveBeenCalled();

    requestCloudAccess();
    expect(screen.getByTestId("aidt-studio-model-policy-panel")).toBeVisible();
    expect(screen.getByTestId("aidt-visibility-badge")).toHaveTextContent("本地默认（零外发）");

    const select = screen.getByLabelText("选择 AIDT 模型");
    fireEvent.change(select, { target: { value: "qwen-max" } });

    const confirmBtn = screen.getByRole("button", { name: "确认使用云端模型" }) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);
    expect(screen.getByTestId("aidt-cloud-policy-reason")).toHaveAttribute(
      "data-policy-reason",
      "PRESET_A_EXPLICIT_CONSENT_REQUIRED",
    );

    fireEvent.click(screen.getByRole("checkbox"));
    expect(confirmBtn.disabled).toBe(true);
    expect(screen.getByTestId("aidt-cloud-policy-reason")).toHaveAttribute(
      "data-policy-reason",
      "CLOUD_AUTH_REQUIRED",
    );

    expect(header).toHaveAttribute("data-model-visibility", "local-default");
    expect(screen.getByTestId("aidt-studio-iframe")).toHaveAttribute("src", "/_aidt/index.html");
  });

  it("updates host model badge only after explicit consent + auth confirmation without leaking token to iframe", async () => {
    setAuthenticatedSession();

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url === "/v1/runtime/policy" && method === "GET") {
        return new Response("Offline", { status: 503 });
      }
      if (url === "/_aidt/api/workshops" && method === "GET") {
        return jsonResponse({ workshops: [] });
      }
      if (
        url === `https://api.synthetic.local/sync/aidt-workshops?targetOrgId=${SYNTHETIC_ORG}` &&
        method === "GET"
      ) {
        return jsonResponse({
          ok: true,
          orgId: SYNTHETIC_ORG,
          storageAuthority: "cloud-authoritative",
          syncedAt: null,
          workshops: [],
        });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<AidtStudioFrame />);

    const header = screen.getByTestId("aidt-studio-topbar");
    expect(header).toHaveAttribute("data-model-visibility", "local-default");

    requestCloudAccess();
    const select = screen.getByLabelText("选择 AIDT 模型");
    fireEvent.change(select, { target: { value: "qwen-max" } });

    const confirmBtn = screen.getByRole("button", { name: "确认使用云端模型" }) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);
    expect(screen.getByTestId("aidt-cloud-policy-reason")).toHaveAttribute(
      "data-policy-reason",
      "PRESET_A_EXPLICIT_CONSENT_REQUIRED",
    );

    fireEvent.click(screen.getByRole("checkbox"));
    expect(confirmBtn.disabled).toBe(false);

    expect(header).toHaveAttribute("data-model-visibility", "local-default");
    fireEvent.click(confirmBtn);

    expect(screen.getByTestId("aidt-studio-model-policy-panel")).toHaveTextContent(
      "云端 · 已显式授权云端（覆盖策略 A 本地默认）",
    );
    expect(header).toHaveAttribute("data-model-visibility", "explicit-cloud-overriding-preset-a");

    const iframeSrc = screen.getByTestId("aidt-studio-iframe").getAttribute("src") ?? "";
    expect(iframeSrc).toBe("/_aidt/index.html");
    expect(iframeSrc).not.toContain(SYNTHETIC_TOKEN);
  });

  it("switches to Dec 2026 cloud models (qwen4-max and claude-opus-5-5), dynamically aligns authorizationBinding under Preset A, and exposes clean topbar attributes", async () => {
    setAuthenticatedSession();

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url === "/v1/runtime/policy" && method === "GET") {
        return new Response("Offline", { status: 503 });
      }
      if (url === "/_aidt/api/workshops" && method === "GET") {
        return jsonResponse({ workshops: [] });
      }
      if (
        url === `https://api.synthetic.local/sync/aidt-workshops?targetOrgId=${SYNTHETIC_ORG}` &&
        method === "GET"
      ) {
        return jsonResponse({
          ok: true,
          orgId: SYNTHETIC_ORG,
          storageAuthority: "cloud-authoritative",
          syncedAt: null,
          workshops: [],
        });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<AidtStudioFrame />);

    const topbar = screen.getByTestId("aidt-studio-topbar");
    expect(topbar).toHaveAttribute("data-aidt-execution-mode", "local");
    expect(topbar).toHaveAttribute("data-aidt-cloud-model", "");

    requestCloudAccess();

    const select = screen.getByLabelText("选择 AIDT 模型") as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.value)).toEqual([
      "",
      ...DEFAULT_AIDT_CLOUD_MODELS.map((m) => m.id),
    ]);

    fireEvent.change(select, { target: { value: "qwen4-max" } });
    const confirmBtn = screen.getByRole("button", { name: "确认使用云端模型" }) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);
    expect(screen.getByTestId("aidt-cloud-policy-reason")).toHaveAttribute(
      "data-policy-reason",
      "PRESET_A_EXPLICIT_CONSENT_REQUIRED",
    );

    fireEvent.click(screen.getByRole("checkbox"));
    expect(confirmBtn.disabled).toBe(false);
    fireEvent.click(confirmBtn);

    expect(topbar).toHaveAttribute("data-aidt-execution-mode", "explicit-cloud");
    expect(topbar).toHaveAttribute("data-aidt-cloud-model", "qwen4-max");

    fireEvent.change(select, { target: { value: "claude-opus-5-5" } });
    expect(confirmBtn.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(confirmBtn.disabled).toBe(false);
    fireEvent.click(confirmBtn);

    expect(topbar).toHaveAttribute("data-aidt-execution-mode", "explicit-cloud");
    expect(topbar).toHaveAttribute("data-aidt-cloud-model", "claude-opus-5-5");

    for (const attr of Array.from(topbar.attributes)) {
      expect(attr.value).not.toContain(SYNTHETIC_TOKEN);
    }

    fireEvent.click(screen.getByRole("button", { name: "切回本地默认" }));
    expect(topbar).toHaveAttribute("data-aidt-execution-mode", "local");
    expect(topbar).toHaveAttribute("data-aidt-cloud-model", "");
  });

  it("renders aidt-sync-auth-expired fail-closed without auto-retry loop when cloud returns HTTP 401", async () => {
    setAuthenticatedSession();

    let cloudCalls = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url === "/_aidt/api/workshops" && method === "GET") {
        return jsonResponse({ workshops: [] });
      }
      if (
        url === `https://api.synthetic.local/sync/aidt-workshops?targetOrgId=${SYNTHETIC_ORG}` &&
        method === "GET"
      ) {
        cloudCalls += 1;
        return jsonResponse({ error: "Unauthorized" }, 401);
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<AidtStudioFrame />);

    await waitFor(() => {
      expect(screen.getByTestId("aidt-sync-auth-expired")).toBeVisible();
    });
    expect(screen.getByTestId("aidt-sync-auth-expired")).toHaveTextContent(
      "授权已失效",
    );
    expect(screen.getByTestId("aidt-studio-topbar")).toHaveAttribute(
      "data-sync-phase",
      "auth-expired",
    );
    expect(cloudCalls).toBe(1);

    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(cloudCalls).toBe(1);
  });

  it("stages offline marker on network failure and automatically recovers to synced on window online event", async () => {
    setAuthenticatedSession();

    let isNetworkOnline = false;
    const recoveredIds: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (!isNetworkOnline) {
        throw new Error("Network offline: connection refused");
      }
      if (url === "/_aidt/api/workshops" && method === "GET") {
        return jsonResponse({
          workshops: [{ id: "syn-ws-reconnect-1", title: "Reconnect Workshop" }],
        });
      }
      if (url === "/_aidt/api/workshops/syn-ws-reconnect-1" && method === "GET") {
        return jsonResponse({
          workshop: {
            id: "syn-ws-reconnect-1", title: "Reconnect Workshop", teamName: "Team Frame",
            members: "Alice", updatedAt: "2026-12-16T08:00:00.000Z", steps: [], artifacts: {}, report: null,
          },
        });
      }
      if (url === "https://api.synthetic.local/sync/claim-local-bundle" && method === "POST") {
        const parsed = JSON.parse(String(init?.body ?? "{}"));
        recoveredIds.push(...parsed.entries.map((entry: { entityId: string }) => entry.entityId));
        return jsonResponse({
          ok: true,
          acceptedOpIds: parsed.entries.map((e: { clientOpId: string }) => e.clientOpId),
          skippedDuplicateOpIds: [],
          conflicts: [],
          syncedAt: "2026-12-16T08:01:00.000Z",
        });
      }
      if (
        url === `https://api.synthetic.local/sync/aidt-workshops?targetOrgId=${SYNTHETIC_ORG}` &&
        method === "GET"
      ) {
        return jsonResponse({
          ok: true,
          orgId: SYNTHETIC_ORG,
          storageAuthority: "cloud-authoritative",
          syncedAt: "2026-12-16T08:01:00.000Z",
          workshops: [
            makeCloudWorkshop({
              workshopId: "syn-ws-reconnect-1",
              title: "Reconnect Workshop",
              revision: 1,
            }),
          ],
        });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<AidtStudioFrame />);

    await waitFor(() => {
      expect(screen.getByTestId("aidt-studio-topbar")).toHaveAttribute(
        "data-sync-phase",
        "offline-staged",
      );
    });
    expectOfflineMarker();

    isNetworkOnline = true;
    await act(async () => { window.dispatchEvent(new Event("online")); });

    await waitFor(() => {
      expect(screen.getByTestId("aidt-studio-topbar")).toHaveAttribute(
        "data-sync-phase",
        "synced",
      );
    });
    expect(recoveredIds).toEqual(["syn-ws-reconnect-1"]);
    expect(listStagedLocalStorageKeys().length).toBe(0);
  });

  it("renders 3-way conflict banner and resolves keep-cloud via PUT /_aidt/api/workshops/:id with zero bearer token leaked to loopback", async () => {
    setAuthenticatedSession();

    const recordedPutCalls: Array<{
      url: string;
      auth: string | null;
      body: Record<string, unknown>;
    }> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      const headers = new Headers(init?.headers);

      if (url === "/_aidt/api/workshops" && method === "GET") {
        return jsonResponse({
          workshops: [{ id: "syn-ws-conflict-1", title: "Local Stale Draft" }],
        });
      }
      if (url === "/_aidt/api/workshops/syn-ws-conflict-1" && method === "GET") {
        return jsonResponse({
          workshop: {
            id: "syn-ws-conflict-1", title: "Local Stale Draft", teamName: "Team Frame",
            members: "Bob", updatedAt: "2026-12-16T09:00:00.000Z", steps: [{ step: 1, note: "local" }], artifacts: {}, report: null,
          },
        });
      }
      if (url === "/_aidt/api/workshops/syn-ws-conflict-1" && method === "PUT") {
        recordedPutCalls.push({
          url,
          auth: headers.get("authorization"),
          body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
        });
        return jsonResponse({ ok: true });
      }
      if (url === "https://api.synthetic.local/sync/claim-local-bundle" && method === "POST") {
        const parsed = JSON.parse(String(init?.body ?? "{}"));
        return jsonResponse({
          ok: true,
          acceptedOpIds: [],
          skippedDuplicateOpIds: [],
          conflicts: [
            {
              clientOpId: parsed.entries[0]?.clientOpId ?? "aidt-op-conflict-1",
              entityId: "syn-ws-conflict-1",
              resolution: "kept-copy",
              reason: "Base revision mismatch: current revision 3",
            },
          ],
          syncedAt: "2026-12-16T09:05:00.000Z",
        });
      }
      if (
        url === `https://api.synthetic.local/sync/aidt-workshops?targetOrgId=${SYNTHETIC_ORG}` &&
        method === "GET"
      ) {
        return jsonResponse({
          ok: true,
          orgId: SYNTHETIC_ORG,
          storageAuthority: "cloud-authoritative",
          syncedAt: "2026-12-16T09:05:00.000Z",
          workshops: [
            makeCloudWorkshop({
              workshopId: "syn-ws-conflict-1",
              title: "Cloud Authoritative v3",
              revision: 3,
              baseRevision: 2,
              steps: [{ step: 1, note: "cloud-v3" }],
            }),
          ],
        });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<AidtStudioFrame />);

    await waitFor(() => {
      expect(screen.getByTestId("aidt-sync-conflict-banner")).toBeVisible();
    });
    expect(screen.getByTestId("aidt-studio-topbar")).toHaveAttribute(
      "data-sync-phase",
      "conflict",
    );
    expect(screen.getByTestId("aidt-conflict-keep-cloud")).toHaveTextContent("采用云端版本");
    expect(screen.getByTestId("aidt-conflict-apply-local")).toHaveTextContent("提交本地为新修订");
    expect(screen.getByTestId("aidt-conflict-keep-copy")).toHaveTextContent("保留冲突副本");

    fireEvent.click(screen.getByTestId("aidt-conflict-keep-cloud"));

    await waitFor(() => {
      expect(screen.getByTestId("aidt-studio-topbar")).toHaveAttribute(
        "data-sync-phase",
        "synced",
      );
    });
    expect(screen.queryByTestId("aidt-sync-conflict-banner")).toBeNull();
    expect(recordedPutCalls).toHaveLength(1);
    expect(recordedPutCalls[0]?.url).toBe("/_aidt/api/workshops/syn-ws-conflict-1");
    expect(recordedPutCalls[0]?.auth).toBeNull();
    expect(recordedPutCalls[0]?.body.title).toBe("Cloud Authoritative v3");
  });

  it("supports apply-local-as-new-revision and keep-copy conflict resolution strategies non-destructively", async () => {
    setAuthenticatedSession();

    const submittedBaseVersions: Array<number | null> = [];
    let localHasCopy = false;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (url === "/_aidt/api/workshops" && method === "GET") {
        return jsonResponse({
          workshops: localHasCopy
            ? [
                { id: "syn-ws-conflict-2", title: "Local Revision Candidate" },
                { id: "syn-ws-conflict-2-copy", title: "Local Revision Candidate (Copy)" },
              ]
            : [{ id: "syn-ws-conflict-2", title: "Local Revision Candidate" }],
        });
      }
      if (url === "/_aidt/api/workshops" && method === "POST") {
        localHasCopy = true;
        return jsonResponse({ ok: true });
      }
      if (url.startsWith("/_aidt/api/workshops/") && method === "GET") {
        return jsonResponse({
          workshop: {
            id: "syn-ws-conflict-2", title: "Local Revision Candidate", teamName: "Team Frame",
            members: "Carol", updatedAt: "2026-12-16T10:00:00.000Z", steps: [], artifacts: {}, report: null,
          },
        });
      }
      if (url === "https://api.synthetic.local/sync/claim-local-bundle" && method === "POST") {
        const parsed = JSON.parse(String(init?.body ?? "{}"));
        const firstEntry = parsed.entries[0] as {
          clientOpId: string;
          baseVersion: number | null;
        };
        submittedBaseVersions.push(firstEntry.baseVersion);
        if (firstEntry.baseVersion === 4) {
          return jsonResponse({
            ok: true,
            acceptedOpIds: [firstEntry.clientOpId],
            skippedDuplicateOpIds: [],
            conflicts: [],
            syncedAt: "2026-12-16T10:06:00.000Z",
          });
        }
        return jsonResponse({
          ok: true,
          acceptedOpIds: [],
          skippedDuplicateOpIds: [],
          conflicts: [
            {
              clientOpId: firstEntry.clientOpId,
              entityId: "syn-ws-conflict-2",
              resolution: "kept-copy",
              reason: "Base revision mismatch: current revision 4",
            },
          ],
          syncedAt: "2026-12-16T10:05:00.000Z",
        });
      }
      if (
        url === `https://api.synthetic.local/sync/aidt-workshops?targetOrgId=${SYNTHETIC_ORG}` &&
        method === "GET"
      ) {
        return jsonResponse({
          ok: true,
          orgId: SYNTHETIC_ORG,
          storageAuthority: "cloud-authoritative",
          syncedAt: "2026-12-16T10:05:00.000Z",
          workshops: [
            makeCloudWorkshop({
              workshopId: "syn-ws-conflict-2",
              title: "Cloud v4",
              revision: 4,
              baseRevision: 3,
            }),
            makeCloudWorkshop({
              workshopId: "syn-ws-conflict-2-copy",
              title: "Local Revision Candidate (Copy)",
              revision: 1,
              isConflictCopy: true,
              conflictOfWorkshopId: "syn-ws-conflict-2",
            }),
          ],
        });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { unmount } = render(<AidtStudioFrame />);

    await waitFor(() => {
      expect(screen.getByTestId("aidt-sync-conflict-banner")).toBeVisible();
    });

    fireEvent.click(screen.getByTestId("aidt-conflict-apply-local"));

    await waitFor(() => {
      expect(screen.getByTestId("aidt-studio-topbar")).toHaveAttribute(
        "data-sync-phase",
        "synced",
      );
    });
    expect(submittedBaseVersions).toEqual([null, 4]);
    unmount();

    localHasCopy = false;
    submittedBaseVersions.length = 0;
    render(<AidtStudioFrame />);

    await waitFor(() => {
      expect(screen.getByTestId("aidt-sync-conflict-banner")).toBeVisible();
    });

    fireEvent.click(screen.getByTestId("aidt-conflict-keep-copy"));

    await waitFor(() => {
      expect(screen.getByTestId("aidt-studio-topbar")).toHaveAttribute(
        "data-sync-phase",
        "synced",
      );
    });
    expect(screen.queryByTestId("aidt-sync-conflict-banner")).toBeNull();
    expect(localHasCopy).toBe(true);
  });

  it("posts sanitized wsx:aidt-cloud-policy (zero sessionToken/apiKey) to embedded iframe on confirmation, wsx:aidt-bridge-ready, and local reset", async () => {
    setAuthenticatedSession();

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url === "/v1/runtime/policy" && method === "GET") {
        return new Response("Offline", { status: 503 });
      }
      if (url === "/_aidt/api/workshops" && method === "GET") {
        return jsonResponse({ workshops: [] });
      }
      if (
        url === `https://api.synthetic.local/sync/aidt-workshops?targetOrgId=${SYNTHETIC_ORG}` &&
        method === "GET"
      ) {
        return jsonResponse({
          ok: true,
          orgId: SYNTHETIC_ORG,
          storageAuthority: "cloud-authoritative",
          syncedAt: null,
          workshops: [],
        });
      }
      throw new Error(`Unexpected fetch: ${method} ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<AidtStudioFrame />);

    const iframe = screen.getByTestId("aidt-studio-iframe") as HTMLIFrameElement;
    expect(iframe.contentWindow).not.toBeNull();
    const postMessageSpy = vi.spyOn(iframe.contentWindow!, "postMessage");

    // Load and bridge-ready both deliver the WorkspaceX indicator and the separate AIDT policy.
    // The jsdom loopback host starts with WorkspaceX preset A.
    const indicator = {
      type: "wsx:model-policy-sync",
      preset: "local-only",
      label: "A",
      model: "qwen3.5:4b",
    };
    fireEvent.load(iframe);
    expect(postMessageSpy).toHaveBeenCalledTimes(2);
    expect(postMessageSpy).toHaveBeenNthCalledWith(1, indicator, window.location.origin);
    expect(postMessageSpy).toHaveBeenLastCalledWith(
      {
        type: "wsx:aidt-cloud-policy",
        mode: "local",
        cloud: null,
      },
      window.location.origin,
    );

    // 2. Confirm explicit cloud selection (qwen4-max under Preset A)
    requestCloudAccess();
    const select = screen.getByLabelText("选择 AIDT 模型") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "qwen4-max" } });
    fireEvent.click(screen.getByRole("checkbox"));
    const confirmBtn = screen.getByRole("button", { name: "确认使用云端模型" }) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(false);

    postMessageSpy.mockClear();
    fireEvent.click(confirmBtn);

    const expectedCloudMessage = {
      type: "wsx:aidt-cloud-policy",
      mode: "explicit-cloud",
      cloud: {
        enabled: true,
        preset: "local-only",
        slotId: "chat.reasoning",
        selectionMode: "explicit-user",
        modelId: "qwen4-max",
        provider: "Alibaba Cloud",
        explicitUserCloudConsent: true,
        explicitPrivacyOverride: false,
        authorizationBinding: {
          userId: "syn-user-frame",
          modelId: "qwen4-max",
          provider: "Alibaba Cloud",
        },
        modeBadge: "explicit-cloud-overriding-preset-a",
      },
    };

    expect(postMessageSpy).toHaveBeenCalledTimes(1);
    expect(postMessageSpy).toHaveBeenLastCalledWith(expectedCloudMessage, window.location.origin);

    for (const [postedPayload] of postMessageSpy.mock.calls) {
      const serialized = JSON.stringify(postedPayload);
      expect(serialized).not.toContain(SYNTHETIC_TOKEN);
      expect(serialized).not.toContain("sessionToken");
      expect(serialized).not.toContain("apiKey");
      expect(serialized).not.toContain("cookie");
    }

    // 3. Cross-origin wsx:aidt-bridge-ready is ignored, same-origin from iframe.contentWindow triggers re-post
    postMessageSpy.mockClear();
    window.dispatchEvent(
      new MessageEvent("message", {
        origin: "https://evil.example",
        source: iframe.contentWindow,
        data: { type: "wsx:aidt-bridge-ready" },
      }),
    );
    expect(postMessageSpy).not.toHaveBeenCalled();

    window.dispatchEvent(
      new MessageEvent("message", {
        origin: window.location.origin,
        source: iframe.contentWindow,
        data: { type: "wsx:aidt-bridge-ready" },
      }),
    );
    expect(postMessageSpy).toHaveBeenCalledTimes(2);
    expect(postMessageSpy).toHaveBeenNthCalledWith(1, indicator, window.location.origin);
    expect(postMessageSpy).toHaveBeenLastCalledWith(expectedCloudMessage, window.location.origin);

    // 4. Switching back to local posts { mode: "local", cloud: null }
    postMessageSpy.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "切回本地默认" }));
    expect(postMessageSpy).toHaveBeenCalledTimes(1);
    expect(postMessageSpy).toHaveBeenLastCalledWith(
      {
        type: "wsx:aidt-cloud-policy",
        mode: "local",
        cloud: null,
      },
      window.location.origin,
    );
  });
});
