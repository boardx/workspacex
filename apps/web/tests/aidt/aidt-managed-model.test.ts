// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { listenForManagedAidtRequests, managedAidtRequest } from "@/features/aidt/lib/aidt-managed-model";

const studio = document.createElement("iframe");
document.body.append(studio);
const source = studio.contentWindow!;
const authorizationBinding = { userId: "u1", modelId: "workspacex-cloud", provider: "WorkspaceX" };
const cloud = {
  ...authorizationBinding, authorizationBinding, enabled: true, selectionMode: "explicit-user",
  explicitUserCloudConsent: true, explicitPrivacyOverride: false,
};
const path = "/_aidt/api/workshops/ws-001/steps/0/message";

function request(url = path, override: object = {}, extra: MessageEventInit = {}) {
  return new MessageEvent("message", {
    origin: location.origin, source, ports: [{ postMessage: vi.fn(), close: vi.fn() } as unknown as MessagePort],
    data: { type: "wsx:aidt-managed-request", path: url, body: JSON.stringify({ cloud: { ...cloud, ...override } }) },
    ...extra,
  });
}

afterEach(() => vi.unstubAllGlobals());

it("only accepts same-studio requests for the explicitly selected signed-in model", () => {
  const accept = (event: MessageEvent) => managedAidtRequest(event, source, "u1", false);
  expect(accept(request())?.path).toBe(path);
  expect(accept(request(path.replace("0/message", "5/action")))).not.toBeNull();
  expect(accept(request("/_aidt/api/workshops/ws-001/report/generate"))).not.toBeNull();
  for (const url of [`https://untrusted.invalid${path}`, path.replace("ws-001", ".."), "/api/copilotkit", path + "?redirect=1"]) {
    expect(accept(request(url))).toBeNull();
  }
  expect(accept(request(path, {}, { origin: "https://untrusted.invalid" }))).toBeNull();
  expect(accept(request(path, {}, { source: window }))).toBeNull();
  expect(accept(request(path, { explicitUserCloudConsent: false }))).toBeNull();
  expect(accept(request(path, { explicitPrivacyOverride: true }))).toBeNull();
  expect(accept(request(path, { modelId: "byok" }))).toBeNull();
  expect(managedAidtRequest(request(), source, "another-user", false)).toBeNull();
});

it("uses the bearer only on a same-origin POST without redirects, then revokes the listener", async () => {
  const fetch = vi.fn(async (_path: string, _init: RequestInit) => Response.json({ ok: true }));
  vi.stubGlobal("fetch", fetch);
  const stop = listenForManagedAidtRequests(source, "u1", "synthetic", false);
  const event = request();
  try {
    window.dispatchEvent(event);
    expect(fetch).toHaveBeenCalledWith(path, expect.objectContaining({
      method: "POST", redirect: "error", mode: "same-origin",
      headers: expect.objectContaining({ Authorization: "Bearer synthetic" }),
    }));
    expect(fetch.mock.calls[0]?.[1].body).not.toContain("synthetic");
    await vi.waitFor(() => expect(event.ports[0]?.postMessage).toHaveBeenCalledWith({
      status: 200, body: '{"ok":true}',
    }));
  } finally {
    stop();
  }
  window.dispatchEvent(request());
  expect(fetch).toHaveBeenCalledTimes(1);
});

describe("managed cloud plan confirmation", () => {
  const endpoint = "/v1/runtime/aidt/plan";
  const plan = { id: "proposal-1", steps: ["逐段核对访谈", "整理 <b>建议</b>"], constraints: ["只使用本次访谈"] };
  const noPlan = () => new Response(null, { status: 204 });
  let stop: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    Object.assign(HTMLDialogElement.prototype, {
      showModal(this: HTMLDialogElement) { this.open = true; },
      close(this: HTMLDialogElement) { this.open = false; },
    });
  });

  afterEach(() => {
    stop?.();
    vi.useRealTimers();
  });

  function start() {
    let finish!: (response: Response) => void;
    const main = new Promise<Response>((resolve) => { finish = resolve; });
    const read = vi.fn(async () => Response.json(plan));
    const decide = vi.fn(async () => noPlan());
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      if (url === path) return main;
      if (url !== endpoint) throw new Error("Unexpected destination");
      return init.method === "GET" ? read() : decide();
    });
    vi.stubGlobal("fetch", fetch);
    stop = listenForManagedAidtRequests(source, "u1", "synthetic", false);
    const event = request();
    window.dispatchEvent(event);
    return { fetch, read, decide, finish, event };
  }

  function settle(jobId: string, overrides: MessageEventInit = {}) {
    window.dispatchEvent(new MessageEvent("message", {
      source, origin: location.origin,
      data: { type: "wsx:aidt-managed-job-settled", jobId },
      ...overrides,
    }));
  }

  it("continues checking for a second plan after the studio starts an async summary", async () => {
    const { read, decide, finish, event, fetch } = start();
    finish(Response.json({ jobId: "summary", async: true }));
    await vi.advanceTimersByTimeAsync(1500);
    expect(event.ports[0]!.postMessage).toHaveBeenCalledWith({
      status: 200, body: '{"jobId":"summary","async":true}',
    });
    screen.getByRole("button", { name: "仅确认本次" }).click();
    await vi.advanceTimersByTimeAsync(0);
    read.mockImplementation(async () => Response.json({ ...plan, id: "backfill", steps: ["自动提取并回填字段"] }));
    settle("summary", { origin: "https://invalid.example" });
    settle("summary", { source: window });
    settle("unknown");
    await vi.advanceTimersByTimeAsync(1500);
    expect(screen.getByText("自动提取并回填字段")).toBeVisible();
    expect(decide).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([path, endpoint, endpoint, endpoint]);
    settle("summary");
    await vi.advanceTimersByTimeAsync(3000);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(read).toHaveBeenCalledTimes(2);
    expect(decide).toHaveBeenCalledTimes(1);
  });

  it("keeps one watcher across overlapping POSTs and jobs until all work settles", async () => {
    const { read, fetch, finish } = start();
    fetch.mockResolvedValueOnce(Response.json({ jobId: "top3", status: "running" }, { status: 202 }));
    window.dispatchEvent(request(path.replace("0/message", "3/action")));
    fetch.mockResolvedValueOnce(Response.json({ jobId: "slides", status: "running" }, { status: 202 }));
    window.dispatchEvent(request(path.replace("0/message", "4/action")));
    await vi.advanceTimersByTimeAsync(1500);
    settle("top3");
    settle("top3");
    await vi.advanceTimersByTimeAsync(1500);
    expect(read).toHaveBeenCalledTimes(2);
    finish(Response.json({ ok: true }));
    await vi.advanceTimersByTimeAsync(1500);
    expect(read).toHaveBeenCalledTimes(3);
    settle("slides");
    await vi.advanceTimersByTimeAsync(1500);
    expect(read).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each(["timeout", "pagehide", "dispose"])("releases an orphaned job on %s", async (reason) => {
    const { finish, read, fetch } = start();
    // Hold one read open to check cancellation without issuing 1,200 requests.
    read.mockImplementation(() => new Promise<Response>(() => {}));
    finish(Response.json({ jobId: "summary" }));
    await vi.advanceTimersByTimeAsync(1500);
    const signal = fetch.mock.calls[1]?.[1].signal;
    expect(signal?.aborted).toBe(false);
    if (reason === "timeout") {
      await vi.advanceTimersByTimeAsync(1_800_000 - 1501);
      expect(signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
    } else if (reason === "dispose") stop();
    else window.dispatchEvent(new Event("pagehide"));
    expect(signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    { status: 500, result: { jobId: "server-error" } },
    { status: 200, result: { jobId: "failed", ok: false } },
    { status: 202, result: { jobId: "../invalid" } },
  ])("does not keep a plan watcher for an invalid start $result.jobId", async ({ status, result }) => {
    const { finish, read } = start();
    finish(Response.json(result, { status }));
    await vi.advanceTimersByTimeAsync(3000);
    expect(read).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ignores a late job acknowledgement after the user changes account", async () => {
    const { finish, event, read } = start();
    stop();
    finish(Response.json({ jobId: "late-job" }));
    await vi.advanceTimersByTimeAsync(3000);
    expect(read).not.toHaveBeenCalled();
    expect(event.ports[0]!.postMessage).not.toHaveBeenCalled();
    expect(event.ports[0]!.close).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["仅确认本次", "拒绝", "Escape"])("sends exactly the reviewed plan decision on %s", async (action) => {
    const { fetch, read, decide, finish, event } = start();
    read.mockResolvedValueOnce(noPlan());
    await vi.advanceTimersByTimeAsync(1500);
    expect(read).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    await vi.advanceTimersByTimeAsync(3000);
    const dialog = screen.getByRole("dialog", { name: "确认 AIDT 云端执行计划" });
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([...plan.steps, ...plan.constraints]);
    expect(dialog.querySelector("b")).toBeNull();
    expect(dialog.outerHTML).not.toContain("synthetic");
    expect(decide).not.toHaveBeenCalled();
    if (action === "Escape") {
      dialog.dispatchEvent(new Event("cancel", { cancelable: true }));
    } else {
      const button = screen.getByRole("button", { name: action });
      button.click();
      button.click();
    }
    await vi.advanceTimersByTimeAsync(3000);
    expect(decide).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    const posts = fetch.mock.calls.filter(([url, init]) => url === endpoint && init.method === "POST");
    expect(posts).toHaveLength(1);
    expect(JSON.parse(String(posts[0]![1].body))).toEqual({
      id: plan.id, decision: action === "仅确认本次" ? "once" : "deny",
    });
    for (const [url, init] of fetch.mock.calls) {
      expect(init).toMatchObject({
        mode: "same-origin", credentials: "omit", redirect: "error",
        headers: { Authorization: "Bearer synthetic" },
      });
      expect(url).not.toContain("synthetic");
      expect(String(init.body)).not.toContain("synthetic");
    }
    finish(Response.json({ ok: true }));
    await vi.advanceTimersByTimeAsync(3000);
    expect(event.ports[0]!.postMessage).toHaveBeenCalledWith({ status: 200, body: '{"ok":true}' });
    expect(read).toHaveBeenCalledTimes(5);
  });

  it.each(["dispose", "pagehide", "complete"])("closes the dialog and stops polling on %s", async (reason) => {
    const { read, decide, finish } = start();
    await vi.advanceTimersByTimeAsync(1500);
    const once = screen.getByRole("button", { name: "仅确认本次" });
    if (reason === "complete") finish(Response.json({ ok: true }));
    else if (reason === "dispose") stop();
    else window.dispatchEvent(new Event("pagehide"));
    await vi.advanceTimersByTimeAsync(3000);
    once.click();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
    expect(decide).not.toHaveBeenCalled();
  });

  it("does not show an empty plan, act on a superseded dialog or silently retry a failed POST", async () => {
    const { read, decide } = start();
    read.mockResolvedValueOnce(Response.json({ ...plan, steps: [] }));
    await vi.advanceTimersByTimeAsync(1500);
    expect(screen.queryByRole("dialog")).toBeNull();
    await vi.advanceTimersByTimeAsync(1500);
    const first = screen.getByRole("button", { name: "仅确认本次" });
    read.mockImplementation(async () => Response.json({ ...plan, id: "proposal-2", steps: ["新计划"] }));
    await vi.advanceTimersByTimeAsync(1500);
    first.click();
    expect(decide).not.toHaveBeenCalled();
    expect(screen.getByText("新计划")).toBeVisible();
    decide.mockRejectedValueOnce(new Error("offline"));
    screen.getByRole("button", { name: "仅确认本次" }).click();
    await vi.advanceTimersByTimeAsync(3000);
    expect(screen.getByRole("alert")).toHaveTextContent("未能提交选择");
    expect(decide).toHaveBeenCalledTimes(1);
    screen.getByRole("button", { name: "拒绝" }).click();
    await vi.advanceTimersByTimeAsync(0);
    expect(decide).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
