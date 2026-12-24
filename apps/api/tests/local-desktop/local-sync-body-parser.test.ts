import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { NextFunction, Request, Response } from "express";
import { afterAll, beforeAll, expect, it } from "vitest";
import { toOrgId } from "../../src/domain/org-id";
import type { Principal } from "../../src/domain/principal";
import { LocalSyncController } from "../../src/interface/controllers/local-sync.controller";
import { LOCAL_SYNC_CLAIM_BODY_MAX_BYTES, registerLocalSyncBodyParser } from "../../src/interface/middleware/local-sync-body-parser";

@Module({ controllers: [LocalSyncController] })
class LocalSyncTestModule {}

let app: NestExpressApplication;
let base: string;
const path = "/sync/claim-local-bundle";
const principal = { userId: "synthetic-user", orgId: toOrgId("synthetic-org") };

beforeAll(async () => {
  app = await NestFactory.create<NestExpressApplication>(LocalSyncTestModule, {
    logger: false, abortOnError: false,
  });
  registerLocalSyncBodyParser(app.getHttpAdapter().getInstance());
  // Synthetic identity for the controller. No cloud services or user credentials.
  app.use((req: Request & { principal?: Principal }, _res: Response, next: NextFunction) => {
    if (req.headers["x-test-principal"] === "present") req.principal = principal;
    next();
  });
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
});

afterAll(async () => { await app?.close(); });

async function post(url: string, body: string, signedIn = true) {
  const res = await fetch(base + url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-test-principal": signedIn ? "present" : "absent" },
    body,
  });
  return { status: res.status, data: await res.json() };
}

const updatedAt = "2026-01-01T00:00:00Z";
const workshopId = "synthetic-workshop";
const report = { markdown: "测试报告".repeat(10000) };
const bundle = {
  guestDeviceId: "synthetic-device", targetOrgId: principal.orgId,
  entries: [{
    clientOpId: "synthetic-upload", entityKind: "aidt_studio_workshop",
    entityId: workshopId, operation: "upsert", conflictPolicy: "lww-with-copy",
    baseVersion: null, createdAt: updatedAt,
    payload: {
      workshopId, title: "Synthetic workshop", updatedAt, report,
      steps: [{ boardPhotos: [{ dataUrl: "data:image/png;base64," + "A".repeat(1024 * 1024) }] }],
      contentSha256: "a".repeat(64),
    },
  }],
};

it("claims and reads back a multi-step workshop larger than the default JSON budget", async () => {
  const body = JSON.stringify(bundle);
  const claim = await post(path, body);
  expect(claim.status).toBe(200);
  expect(claim.data.acceptedOpIds).toEqual(["synthetic-upload"]);
  const read = await fetch(base + "/sync/aidt-workshops/" + workshopId, {
    headers: { "x-test-principal": "present" },
  });
  expect(read.status).toBe(200);
  expect((await read.json()).workshop.payload.report).toEqual(report);
  expect((await post(path, body)).data.skippedDuplicateOpIds).toEqual(["synthetic-upload"]);
});

it("retains authentication, tenant checks and contract validation on larger bodies", async () => {
  expect((await post(path, JSON.stringify(bundle), false)).status).toBe(401);
  expect((await post(path, JSON.stringify({ ...bundle, targetOrgId: "other-org" }))).status).toBe(403);
  expect((await post(path, JSON.stringify({ ...bundle, guestDeviceId: "" }))).status).toBe(400);
});

it("does not expand JSON limits on sibling routes", async () => {
  const atLimit = JSON.stringify({ a: "x".repeat(100 * 1024 - 8) });
  expect((await post("/sync/claim-status", atLimit)).status).toBe(404);
  expect((await post("/sync/claim-status", atLimit + " ")).status).toBe(413);
});

it("still rejects claim bodies above the byte budget before validation", async () => {
  const body = JSON.stringify({ text: "中".repeat(Math.ceil(LOCAL_SYNC_CLAIM_BODY_MAX_BYTES / 3)) });
  expect(body.length).toBeLessThan(LOCAL_SYNC_CLAIM_BODY_MAX_BYTES);
  expect((await post(path, body)).status).toBe(413);
});
