import "reflect-metadata";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { PgDatabase } from "../../src/infrastructure/db/pg-database";
import { appConfig } from "../../src/infrastructure/db/pg-config";
import { assertNativeAgentPins } from "../aidt-run-context/support/assert-native-agent";
import { AidtStagesController } from "../../src/interface/controllers/aidt-stages.controller";
import { AidtStagesService } from "../../src/application/aidt-stages/service";
import { AidtStageError } from "../../src/domain/aidt-stages/errors";
import { toOrgId } from "../../src/domain/org-id";
import type { AidtGuideStage } from "@repo/contracts/aidt-workshop/guide";
import { ensureDatabase, migrateOnce } from "../support/db";

let db: PgDatabase;
beforeAll(async () => { ensureDatabase(); await migrateOnce(); db = new PgDatabase(appConfig()); });
afterAll(async () => { await db?.close(); });

it("publishes real selectable step agents pinned to the authorized thread's exact Skill, idempotently and tenant-isolated", async () => {
  await assertNativeAgentPins(db);
});

it("never initializes an Agent before project/entity authorization, and maps the report entry to logical step seven", async () => {
  const service: AidtStagesService = Object.create(AidtStagesService.prototype);
  const lookup = vi.spyOn(service, "entityThread").mockRejectedValue(new AidtStageError("AIDT_STAGE_READONLY"));
  const ensure = vi.fn(async (_actor: { orgId: string; userId: string }, _input: { threadId: string; stageId: AidtGuideStage }) => "published-aidt-agent");
  const controller = new AidtStagesController(service, undefined, { ensure, accepts: async () => true });
  const principal = { orgId: toOrgId("org-controller"), userId: "student" };
  const entity = "00000000-0000-4000-8000-000000000001";
  await expect(controller.entityThread(principal, "p", "1", entity, { purpose: "stage" })).rejects.toMatchObject({ status: 403 });
  expect(ensure).not.toHaveBeenCalled();
  lookup.mockResolvedValue({ threadId: "authorized-report-thread" });
  await expect(controller.entityThread(principal, "p", "6", "group-report", { purpose: "report" })).resolves.toEqual({ threadId: "authorized-report-thread", defaultAgentId: "published-aidt-agent" });
  expect(ensure).toHaveBeenCalledWith(principal, { threadId: "authorized-report-thread", stageId: 7 });
});
