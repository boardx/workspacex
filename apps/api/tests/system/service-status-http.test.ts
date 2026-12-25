import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { systemUptime } from "@repo/contracts";
import { SERVICE_STATUS_OBSERVER, type ServiceStatusObserver } from "../../src/application/system/uptime-ports";
import { addCredential, asOwner, ensureDatabase, migrateOnce } from "../support/db";

const id = randomUUID();
const operator = `operator-${id}`;
const member = `member-${id}`;
const email = `${operator}@example.test`;
const site = createServer((_req, res) => res.end(JSON.stringify({ trustworthy: true, ok: true })));
const settings = systemUptime.operations.getServiceAlertSettings.path;
const status = systemUptime.operations.getServiceStatus.path;
let app: NestExpressApplication;
let origin: string;
let base: string;
const request = (path: string, user?: string, recipients?: string[]) => fetch(base + path, {
  headers: { ...(user && { "x-kernel-test-principal": `${user}:org-${id}` }), "Content-Type": "application/json" },
  ...(recipients && { method: "PUT", body: JSON.stringify({ recipients }) }),
});

beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
  site.listen(0, "127.0.0.1");
  await once(site, "listening");
  const addr = site.address();
  if (!addr || typeof addr === "string") throw new Error("Test listener failed");
  origin = `http://127.0.0.1:${addr.port}`;
  vi.stubEnv("KERNEL_ALLOW_TEST_PRINCIPAL", "1");
  vi.stubEnv("KERNEL_QUIET", "1");
  vi.stubEnv("APP_PUBLIC_URL", origin);
  vi.stubEnv("DEV_APP_UPTIME_URL", "");
  vi.stubEnv("KERNEL_DEEP_AGENT_BASE_URL", origin);
  vi.stubEnv("PLATFORM_SUPERUSER_EMAILS", email);
  await addCredential(operator, email, "Service status test operator");
  const { createApp } = await import("../../src/main");
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
}, 180_000);

afterAll(async () => {
  await app?.close();
  site.close();
  vi.unstubAllEnvs();
  if (origin) await asOwner(async c => {
    await c.query("DELETE FROM service_alert_states WHERE origin=$1", [origin]);
    await c.query("DELETE FROM service_alert_settings WHERE origin=$1", [origin]);
  });
});

it("keeps recipients and diagnostics behind the operator guard, even with a warm cache", async () => {
  expect((await request(settings, member)).status).toBe(403);
  expect((await request(settings, member, [])).status).toBe(403);
  expect((await request("/system/uptime", member)).status).toBe(403);
  expect((await request(settings, operator, ["invalid"])).status).toBe(400);
  const recipients = ["one@example.test", "two@example.test"];
  const saved = await request(settings, operator, [...recipients, "ONE@example.test"]);
  expect(saved.status).toBe(200);
  expect(await saved.json()).toMatchObject({ recipients, monitoringConfigured: true });
  const observer = app.get<ServiceStatusObserver>(SERVICE_STATUS_OBSERVER);
  await observer.observe({ service: "web", checkedAt: new Date(), isUp: true });
  const read = await request(settings, operator);
  expect(read.headers.get("cache-control")).toContain("no-store");
  expect(await read.json()).toMatchObject({ recipients, lastObservedAt: expect.any(String), pendingRetries: 0 });

  const response = await request(status, member);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  const summary = systemUptime.ServiceStatus.parse(await response.json());
  expect(summary.services.map(s => s.id)).toEqual(["web", "api", "agent"]);
  expect(JSON.stringify(summary)).not.toMatch(/127\.0\.0|example\.test|recipients|mailConfigured|target/);
  expect((await request(status)).status).toBe(401);
  expect((await request(settings)).status).toBe(401);
  expect(await (await request(settings, operator, [])).json()).toMatchObject({ recipients: [] });
});
