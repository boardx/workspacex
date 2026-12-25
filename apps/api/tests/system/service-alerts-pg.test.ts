import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { TransactionalMailError, type TransactionalMailMessage } from "../../src/application/notifications/transactional-mail-ports";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { ConfiguredServiceAlerts } from "../../src/infrastructure/system/configured-service-alerts";
import { PgServiceAlerts } from "../../src/infrastructure/system/pg-service-alerts";
import { asOwner, ensureDatabase, migrateOnce } from "../support/db";

const origin = `https://${randomUUID()}.example.test`;
let db: PgDatabase;
beforeAll(async () => {
  ensureDatabase();
  await migrateOnce();
  db = new PgDatabase(appConfig());
});
afterAll(async () => {
  await db?.close();
  await asOwner(c => c.query("DELETE FROM service_alert_settings WHERE origin=$1", [origin]));
  await asOwner(c => c.query("DELETE FROM service_alert_states WHERE origin=$1", [origin]));
});

it("persists per-address leases across replicas and restarts without leaking URL details", async () => {
  const sent: TransactionalMailMessage[] = [];
  const logger = { info: vi.fn(), error: vi.fn() };
  let fail = true;
  const mail = { send: async (message: TransactionalMailMessage) => {
    if (message.to === "b@example.test" && fail) throw new TransactionalMailError("timeout");
    sent.push(message);
    return {};
  } };
  const sample = (second: number, isUp = false) => new PgServiceAlerts(db, mail, logger).observe({
    origin: origin + "/healthz?secret=never-email", service: "web", isUp,
    checkedAt: new Date(second * 1000), recipients: ["a@example.test", "b@example.test", "A@example.test"],
  });
  await sample(0);
  await Promise.all([sample(60), sample(60), sample(60)]);
  expect(sent.map(m => m.to)).toEqual(["a@example.test"]);
  expect(logger.error).toHaveBeenCalledTimes(1);
  await sample(120, true);
  expect(sent.map(m => m.to)).toEqual(["a@example.test", "a@example.test"]);
  expect(sent[1]?.subject).toContain("已恢复");
  await sample(180);
  await sample(240);
  fail = false;
  await sample(300);
  await sample(360);
  expect(sent.slice(2).map(m => m.to)).toEqual(["a@example.test", "b@example.test"]);
  await Promise.all([sample(420, true), sample(420, true)]);
  expect(sent.slice(4).map(m => m.to).sort()).toEqual(["a@example.test", "b@example.test"]);
  expect(JSON.stringify(sent)).not.toContain("never-email");
});

it("resets removed recipients without interrupting subscribers or leaking between sites", async () => {
  const sent: TransactionalMailMessage[] = [];
  const mail = { send: async (message: TransactionalMailMessage) => { sent.push(message); return {}; } };
  const alerts = new PgServiceAlerts(db, mail, { info: vi.fn(), error: vi.fn() });
  const profile = { accountId: "test", apiToken: "test", mailFrom: "sender@example.test", requestTimeoutMs: 500 };
  const config = new ConfiguredServiceAlerts(db, alerts, profile, origin);
  const sample = (second: number, isUp: boolean) => config.observe({
    service: "agent", isUp, checkedAt: new Date(second * 1000),
  });
  const users = ["one@example.test", "two@example.test"];
  await config.set(users);
  expect((await new ConfiguredServiceAlerts(db, alerts, profile, origin + ".other").get()).recipients).toEqual([]);
  await sample(0, false);
  await sample(60, false);
  expect(sent.length).toBe(2);
  await config.set([users[1]!]);
  await sample(120, true);
  await config.set(users);
  await sample(180, true);
  expect(sent.slice(2).map(m => m.to)).toEqual([users[1]]);
  await config.set([]);
  await sample(240, false);
  await sample(300, false);
  expect(sent.length).toBe(3);
  expect((await config.get()).lastObservedAt).toBeNull();
});
