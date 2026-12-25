import "reflect-metadata";
import { GUARDS_METADATA, HEADERS_METADATA } from "@nestjs/common/constants";
import { systemUptime as C } from "@repo/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getServiceStatus } from "../../src/application/system/get-service-status";
import type { ServiceUptimeCheckRecord, ServiceUptimeRepository } from "../../src/application/system/uptime-ports";
import { toOrgId } from "../../src/domain/org-id";
import { SystemUptimeController } from "../../src/interface/controllers/system-uptime.controller";
import { PlatformOperatorGuard } from "../../src/interface/guards/platform-operator.guard";

const now = new Date("2026-12-25T00:01:00Z");
const web = { id: "web", service: "internal-web", url: "http://internal.example/" } as const;
const api = { id: "api", service: "internal-api", url: "http://internal.example/healthz" } as const;
const actor = { userId: "member", orgId: toOrgId("test-org") };
const at = (seconds: number) => new Date(now.getTime() + seconds * 1000);
const sample = (seconds: number, isUp: boolean, service = web.service as string): ServiceUptimeCheckRecord => ({
  checkedAt: at(seconds), service, isUp, latencyMs: 8, error: isUp ? null : "internal-error",
});

function setup(records: ServiceUptimeCheckRecord[] = []) {
  const listSince = vi.fn<ServiceUptimeRepository["listSince"]>(async (key) =>
    records.filter(({ service }) => key === service));
  const repo = { record: vi.fn(), sweepExpired: vi.fn(), listSince };
  const controller = new SystemUptimeController(repo, { info: vi.fn() }, [web]);
  return { controller, repo };
}

describe("getServiceStatus", () => {
  it("uses exactly 30 UTC dates and computes sample-weighted availability without exposing raw data", async () => {
    const { repo } = setup([
      sample(1, false), sample(-60, true), sample(-61, false), sample(-86400 * 29 - 60, true),
      sample(-86400 * 29 - 61, false), sample(0, true),
    ]);
    const result = C.operations.getServiceStatus.out.parse(await getServiceStatus(repo, [web, api], now));
    expect(repo.listSince).toHaveBeenCalledWith(web.service, new Date("2026-11-26T00:00:00.000Z"));
    expect(repo.listSince).toHaveBeenCalledWith(api.service, new Date("2026-11-26T00:00:00.000Z"));
    const [website, backend] = result.services;
    expect(website).toMatchObject({
      id: "web", status: "up", availability: 75, checkedAt: now.toISOString(), latencyMs: 8,
    });
    expect(website?.days).toHaveLength(30);
    expect(website?.days[0]).toEqual({ date: "2026-11-26", checks: 1, downChecks: 0 });
    expect(website?.days.slice(-2)).toEqual([
      { date: "2026-12-24", checks: 1, downChecks: 1 },
      { date: "2026-12-25", checks: 2, downChecks: 0 },
    ]);
    expect(backend).toMatchObject({ id: "api", status: "unknown", availability: null, checkedAt: null, latencyMs: null });
    expect(backend?.days.every((day) => !day.checks && !day.downChecks)).toBe(true);
    expect(result.incidents).toEqual([]);
    expect(JSON.stringify(result)).not.toContain("internal");
  });

  it.each([
    [[-10], "degraded"], [[-20, -10], "degraded"], [[-101, -10], "degraded"],
    [[-70, -10], "down"], [[-240, -180], "down"], [[-241, -181], "unknown"],
  ] as const)("distinguishes transient, concurrent, missed, confirmed and stale samples %j", async (times, status) => {
    const { repo } = setup(times.map((t) => sample(t, false)));
    const result = await getServiceStatus(repo, [web], now);
    expect(result.services[0]).toMatchObject({ status, availability: 0 });
    expect(result.incidents).toHaveLength(status === "degraded" ? 0 : 1);
  });

  it("closes each outage at the first success and keeps unresolved incidents before the newest resolved ones", async () => {
    const records = Array.from({ length: 22 }, (_, i) => {
      const sec = -i * 240;
      return [sample(sec, true), sample(sec - 60, false), sample(sec - 120, false), sample(sec - 180, false)];
    }).flat();
    const { repo } = setup([...records, sample(-6000, false, api.service), sample(-5940, false, api.service)]);
    const result = await getServiceStatus(repo, [web, api], now);
    expect(result.services[0]?.status).toBe("up");
    expect(result.incidents).toHaveLength(20);
    expect(result.incidents[0]).toEqual({ service: "api", startedAt: at(-6000).toISOString(), resolvedAt: null });
    expect(result.incidents[1]).toEqual({ service: "web", startedAt: at(-180).toISOString(), resolvedAt: now.toISOString() });
    expect(result.incidents.at(-1)?.resolvedAt).toBe(at(-18 * 240).toISOString());
  });
});

describe("SystemUptimeController", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("retains the operator guard on raw uptime and requires a principal even on a warm private summary", async () => {
    const { controller } = setup();
    expect(Reflect.getMetadata(GUARDS_METADATA, controller.get)).toContain(PlatformOperatorGuard);
    expect(Reflect.getMetadata(GUARDS_METADATA, controller.status)).toBeUndefined();
    expect(Reflect.getMetadata(HEADERS_METADATA, controller.status)).toContainEqual({
      name: "Cache-Control", value: "private, no-store",
    });
    await controller.status(actor);
    await expect(controller.status({ ...actor, userId: "" })).rejects.toThrow("principal is empty");
  });

  it("coalesces reads for 30s, retries a failed refresh, and expires at midnight UTC", async () => {
    vi.useFakeTimers().setSystemTime(now);
    const { controller, repo } = setup();
    await Promise.all([controller.status(actor), controller.status({ ...actor, userId: "other" })]);
    vi.setSystemTime(at(29));
    await controller.status(actor);
    expect(repo.listSince).toHaveBeenCalledTimes(1);
    vi.setSystemTime(at(30));
    repo.listSince.mockRejectedValueOnce(new Error("unavailable"));
    await expect(controller.status(actor)).rejects.toThrow("unavailable");
    await controller.status(actor);
    expect(repo.listSince).toHaveBeenCalledTimes(3);
    vi.setSystemTime(new Date("2026-12-25T23:59:59Z"));
    await controller.status(actor);
    vi.setSystemTime(new Date("2026-12-26T00:00:00Z"));
    const fresh = await controller.status(actor);
    expect(fresh.services[0]?.days.at(-1)?.date).toBe("2026-12-26");
  });

  it("expires a healthy snapshot as soon as the newest sample is older than 180 seconds", async () => {
    vi.useFakeTimers().setSystemTime(now);
    const { controller } = setup([sample(-180, true)]);
    expect((await controller.status(actor)).services[0]?.status).toBe("up");
    vi.setSystemTime(at(1));
    expect((await controller.status(actor)).services[0]?.status).toBe("unknown");
  });
});
