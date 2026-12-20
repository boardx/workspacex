import { EventEmitter } from "node:events";
import type { Response } from "express";
import { interview } from "@repo/contracts";
import { describe, expect, it, vi } from "vitest";
import type { ModelCallPort } from "../../src/application/agent-run/ports";
import { CreditConsumptionError } from "../../src/application/billing/credit-consumption";
import { InterviewNameSuggester, type SuggestNamesInput } from "../../src/application/interview/suggest-interview-names";
import { toOrgId } from "../../src/domain/org-id";
import { DigitalInterviewStudioController } from "../../src/interface/controllers/digital-interview-studio.controller";
import { ZodBodyPipe } from "../../src/interface/pipes/zod-body.pipe";

const actor = { userId: "creator", orgId: toOrgId("org-1") };
const input = { topic: "德国企业如何审批采购？", locale: "zh-CN", projectId: "proj-1" } as const;
const result = { names: ["德国企业采购流程", "采购审批中的决策人", "德国采购决策链"] };
const operation = interview.operations.suggestInterviewNames;

function setup(provider = "test") {
  const scope = {
    orgMembershipOf: vi.fn(async () => ({ orgRole: "consultant" as string | null, teamId: null })),
    projectIdsOf: vi.fn(async () => ["proj-1"]),
  };
  const complete = vi.fn<ModelCallPort["complete"]>().mockResolvedValue({ text: JSON.stringify(result) });
  const service = new InterviewNameSuggester(scope, { complete }, { provider, modelId: "test-model" });
  const store = { list: vi.fn(), get: vi.fn(), save: vi.fn() };
  const controller = new DigitalInterviewStudioController(store, { next: () => "decision" }, service);
  const response = new EventEmitter() as Response;
  const invoke = (raw: unknown = input) => {
    const body = new ZodBodyPipe(operation.in).transform(raw);
    return controller.suggestNames(actor, body as SuggestNamesInput, response);
  };
  return { complete, store, response, invoke, ...scope };
}

describe("pre-creation interview name suggestions", () => {
  it("sends only the topic and never reads or creates an interview", async () => {
    const { complete, invoke, projectIdsOf, orgMembershipOf, store, response } = setup();
    await expect(invoke()).resolves.toEqual(result);
    expect(orgMembershipOf).toHaveBeenCalledWith(actor.orgId, actor.userId);
    expect(projectIdsOf).toHaveBeenCalledWith(actor.orgId, actor.userId);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete).toHaveBeenCalledWith(expect.objectContaining({
      user: JSON.stringify({ topic: input.topic }),
      executionMode: "text-only", durableMemoryDisabled: true, thinkingMode: "off",
    }));
    for (const method of Object.values(store)) expect(method).not.toHaveBeenCalled();
    expect(response.listenerCount("close")).toBe(0);
  });

  it("supports standalone interviews and the English locale", async () => {
    const { complete, invoke, projectIdsOf } = setup();
    const names = ["Procurement Approval", "Vendor Selection", "Buying Decisions"];
    complete.mockResolvedValueOnce({ text: JSON.stringify({ names }) });
    await expect(invoke({ ...input, locale: "en", projectId: null })).resolves.toEqual({ names });
    expect(complete.mock.calls[0]![0].system).toContain("English");
    expect(projectIdsOf).not.toHaveBeenCalled();
  });

  it("limits the naming projection without splitting an emoji or changing the source", () => {
    const prefix = "字".repeat(7999);
    const topic = prefix + "📌正文";
    const body = operation.in.parse({ ...input, topic });
    expect(body.topic).toBe(prefix);
    expect(operation.in.parse(body)).toEqual(body);
  });

  it("rejects empty, oversized and out-of-contract input before dispatch", () => {
    const { invoke, complete } = setup();
    for (const patch of [{ topic: " " }, { topic: "a".repeat(65_537) }, { actorId: "x" }, { projectId: "" }]) {
      expect(() => invoke({ ...input, ...patch })).toThrow("validation_failed");
    }
    expect(complete).not.toHaveBeenCalled();
  });

  it("rejects non-members and discards results if project access is lost", async () => {
    const { complete, invoke, projectIdsOf, orgMembershipOf } = setup();
    orgMembershipOf.mockResolvedValueOnce({ orgRole: null, teamId: null });
    await expect(invoke({ ...input, projectId: null })).rejects.toMatchObject({ status: 404 });
    await expect(invoke({ ...input, projectId: "other" })).rejects.toMatchObject({ status: 404 });
    expect(complete).not.toHaveBeenCalled();
    projectIdsOf.mockResolvedValueOnce(["proj-1"]).mockResolvedValueOnce([]);
    await expect(invoke()).rejects.toMatchObject({ status: 404 });
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("propagates disconnects to the provider and discards late results", async () => {
    const { complete, response, invoke } = setup();
    complete.mockImplementationOnce(async ({ signal }) => {
      response.emit("close");
      return { text: JSON.stringify(result), cancelled: signal?.aborted };
    });
    await expect(invoke()).rejects.toMatchObject({ status: 503 });
    expect(complete.mock.calls[0]![0].signal?.aborted).toBe(true);
  });

  it("returns retriable failures for incomplete, duplicate or invalid names without leaking provider output", async () => {
    const { complete, invoke } = setup();
    const unavailable = { status: 503, response: { reasonCode: "AI_GENERATION_UNAVAILABLE" } };
    for (const names of [[], ["A", "B", "Ａ"], ["", "B", "C"], ["a\nb", "B", "C"], ["a".repeat(61), "B", "C"]]) {
      complete.mockResolvedValueOnce({ text: JSON.stringify({ names }) });
      await expect(invoke()).rejects.toMatchObject(unavailable);
    }
    complete.mockResolvedValueOnce({ text: JSON.stringify(result), truncated: true });
    await expect(invoke()).rejects.toMatchObject(unavailable);
    complete.mockRejectedValueOnce(new Error("private provider detail"));
    await expect(invoke()).rejects.toMatchObject(unavailable);
    await expect(invoke()).resolves.toEqual(result);
  });

  it("does not invent names when unconfigured or suppress billing guidance", async () => {
    const unconfigured = setup("");
    await expect(unconfigured.invoke()).rejects.toMatchObject({ status: 503 });
    expect(unconfigured.complete).not.toHaveBeenCalled();
    const { complete, invoke } = setup();
    const denial = new CreditConsumptionError("credit_required", "user", actor.userId);
    complete.mockRejectedValueOnce(denial);
    await expect(invoke()).rejects.toBe(denial);
  });
});
