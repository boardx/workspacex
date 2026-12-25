import { describe, expect, it, vi } from "vitest";
import { UPTIME_HOUSEKEEPING_EVERY, UPTIME_RETENTION_DAYS } from "../../src/application/system/record-service-uptime-check";
import type { ServiceStatusObserver, ServiceUptimeProbe, ServiceUptimeRepository } from "../../src/application/system/uptime-ports";
import { HttpServiceUptimeProbe } from "../../src/infrastructure/system/http-service-uptime-probe";
import { serviceStatusTargets, serviceUptimeConfig } from "../../src/infrastructure/system/service-uptime-config";
import { ServiceUptimePollWorker, SERVICE_UPTIME_POLL_INTERVAL_MS } from "../../src/infrastructure/system/service-uptime-poll-worker";

const env = {
  APP_PUBLIC_URL: "https://app.example.org/",
  KERNEL_DEEP_AGENT_BASE_URL: "http://agent:8000/",
};

describe("service status targets", () => {
  it("keeps the existing Web history exactly once and targets this deployment's API even with a Web override", () => {
    expect(serviceStatusTargets(env)).toEqual([
      { id: "web", service: "public_app", url: env.APP_PUBLIC_URL },
      { id: "api", service: "public_api", url: "https://app.example.org/api/healthz" },
      { id: "agent", service: "agent_runtime", url: "http://agent:8000/healthz" },
    ]);
    expect(serviceStatusTargets({ ...env, DEV_APP_UPTIME_URL: " https://dev.example.org " })).toEqual([
      { id: "web", service: "dev_app", url: "https://dev.example.org" },
      ...serviceStatusTargets(env).slice(1),
    ]);
    expect(serviceStatusTargets({ APP_PUBLIC_URL: " ", KERNEL_DEEP_AGENT_BASE_URL: "" })).toEqual([]);
  });
});

describe("HttpServiceUptimeProbe", () => {
  it("follows redirects only on the Web path and requires the right JSON marker on machine endpoints", async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("<html>OK</html>"))
      .mockResolvedValueOnce(Response.json({ trustworthy: true }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    const probe = new HttpServiceUptimeProbe(request);
    for (const target of serviceStatusTargets(env)) {
      expect(await probe.check(target.url, 10_000, target.id)).toMatchObject({ isUp: true, error: null });
      expect(request).toHaveBeenLastCalledWith(target.url, expect.objectContaining({
        redirect: target.id === "web" ? "follow" : "manual",
      }));
    }
  });

  it.each([
    ["api", Response.json({ ok: true, trustworthy: false }), "unhealthy"],
    ["api", Response.json({ trustworthy: "true" }), "unhealthy"],
    ["agent", Response.json({ trustworthy: true }), "unhealthy"],
    ["agent", new Response("<html>Login</html>"), "invalid_json"],
    ["agent", Response.json({ ok: true }, { status: 503 }), "http_503"],
    ["api", new Response(null, { status: 302 }), "http_302"],
  ] as const)("handles an unhealthy %s response (%s) as a failed sample", async (id, response, error) => {
    const probe = new HttpServiceUptimeProbe(async () => response);
    expect(await probe.check("https://example.org/healthz", 1000, id)).toMatchObject({ isUp: false, error });
  });

  it("classifies timeouts and does not store arbitrary provider errors", async () => {
    const probe = new HttpServiceUptimeProbe(vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new DOMException("deadline", "TimeoutError"))
      .mockRejectedValueOnce(new Error("internal address")));
    expect(await probe.check("https://example.org", 1000)).toMatchObject({ isUp: false, error: "timeout" });
    expect(await probe.check("https://example.org", 1000)).toMatchObject({ isUp: false, error: "network" });
  });
});

function setup() {
  const logger = { info: vi.fn(), error: vi.fn() };
  const repo = {
    record: vi.fn<ServiceUptimeRepository["record"]>().mockResolvedValue(undefined),
    listSince: vi.fn<ServiceUptimeRepository["listSince"]>(),
    sweepExpired: vi.fn<ServiceUptimeRepository["sweepExpired"]>().mockResolvedValue(undefined),
  };
  const observer = { observe: vi.fn<ServiceStatusObserver["observe"]>().mockResolvedValue(undefined) };
  const probe = { check: vi.fn<ServiceUptimeProbe["check"]>().mockResolvedValue({ isUp: true, latencyMs: 3, error: null }) };
  const worker = new ServiceUptimePollWorker(serviceUptimeConfig(env), probe, repo, logger, serviceStatusTargets(env), observer);
  return { logger, repo, observer, probe, worker };
}

describe("ServiceUptimePollWorker", () => {
  it("notifies only after successful persistence and does not drop independent services when one fails", async () => {
    const { worker, observer, repo, probe } = setup();
    repo.record.mockRejectedValueOnce(new Error("Web sample not stored"));
    probe.check.mockResolvedValueOnce({ isUp: true, latencyMs: 2, error: null })
      .mockResolvedValueOnce({ isUp: false, latencyMs: 10, error: "timeout" });
    observer.observe.mockRejectedValueOnce(new Error("API observer unavailable"));
    await worker.runOnce();
    expect(repo.record).toHaveBeenCalledTimes(3);
    expect(observer.observe.mock.calls).toEqual([
      [{ service: "api", checkedAt: repo.record.mock.calls[1]![0].checkedAt, isUp: false }],
      [{ service: "agent", checkedAt: repo.record.mock.calls[2]![0].checkedAt, isUp: true }],
    ]);
    await worker.runOnce();
    expect(observer.observe).toHaveBeenCalledTimes(5);
  });

  it("prevents overlap per component without waiting for a different component's notification to finish", async () => {
    const { worker, observer, probe } = setup();
    let finish!: () => void;
    observer.observe.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    const inFlight = worker.runOnce();
    await vi.waitFor(() => expect(observer.observe).toHaveBeenCalledTimes(3));
    await worker.runOnce();
    expect(probe.check.mock.calls.map((call) => call[2])).toEqual(["web", "api", "agent", "api", "agent"]);
    finish();
    await inFlight;
  });

  it("sweeps once per retention interval and still observes persisted samples if cleanup fails", async () => {
    const { worker, observer, repo } = setup();
    repo.sweepExpired.mockRejectedValueOnce(new Error("retention failed"));
    const rounds = Math.ceil(UPTIME_HOUSEKEEPING_EVERY / serviceStatusTargets(env).length);
    for (let i = 0; i < rounds; i++) await worker.runOnce();
    expect(repo.sweepExpired).toHaveBeenCalledTimes(1);
    expect(repo.sweepExpired).toHaveBeenCalledWith(UPTIME_RETENTION_DAYS);
    expect(observer.observe).toHaveBeenCalledTimes(rounds * serviceStatusTargets(env).length);
  });

  it("starts immediately, polls every minute and stops on destruction", async () => {
    vi.useFakeTimers();
    const { worker, probe } = setup();
    try {
      worker.onModuleInit();
      worker.onModuleInit();
      expect(probe.check).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(SERVICE_UPTIME_POLL_INTERVAL_MS);
      expect(probe.check).toHaveBeenCalledTimes(6);
      worker.onModuleDestroy();
      await vi.advanceTimersByTimeAsync(SERVICE_UPTIME_POLL_INTERVAL_MS);
      expect(probe.check).toHaveBeenCalledTimes(6);
    } finally {
      worker.onModuleDestroy();
      vi.useRealTimers();
    }
  });
});
