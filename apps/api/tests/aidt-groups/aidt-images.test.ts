import { Transformer } from "@napi-rs/image";
import { imageSize } from "image-size";
import { afterEach, expect, it, vi } from "vitest";
import { AidtCover } from "@repo/contracts/aidt-groups";
import { aidtImages } from "../../src/infrastructure/aidt-groups/aidt-images";
import { withCreditSubject } from "../../src/application/billing/credit-execution-context";
import { CreditConsumptionError } from "../../src/application/billing/credit-consumption";
import { toOrgId } from "../../src/domain/org-id";

const actor = { orgId: toOrgId("org-images"), userId: "user-images" };
const identity = { findOrganization: async () => null, findOrgMembership: async () => null };
const env = { KERNEL_IMAGE_PROVIDER: "openai", KERNEL_OPENAI_API_KEY: "fixture",
  KERNEL_OPENAI_IMAGE_BASE_URL: "https://fixture.invalid", WORKSPACEX_EDITION: "cloud" };

afterEach(() => { vi.unstubAllGlobals(); });

it.each(["portrait", "cover", "storyboard"] as const)("meters the signed-in principal and encodes a bounded %s", async format => {
  const pixels = new Uint8Array(1024 * 1024 * 4).fill(210);
  const png = await Transformer.fromRgbaPixels(pixels, 1024, 1024).png();
  const startRequest = vi.fn(async () => {}), record = vi.fn(async () => {});
  const fetch = vi.fn(async () => {
    expect(startRequest).toHaveBeenCalledTimes(1);
    return Response.json({ data: [{ b64_json: png.toString("base64") }], usage: { image_count: 1 } });
  });
  vi.stubGlobal("fetch", fetch);
  const images = aidtImages(identity, { startRequest, record }, env);
  const image = await withCreditSubject(actor, () => images.generate("小学", format));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(AidtCover.parse(image)).toBe(image);
  const { width, height, type } = imageSize(Buffer.from(image.split(",")[1]!, "base64"));
  expect(type).toBe("jpg");
  expect(width / height).toBe(format === "portrait" ? 1 : 16 / 9);
  expect(startRequest).toHaveBeenCalledWith(actor.orgId, expect.objectContaining({
    userId: actor.userId, callPurpose: "auxiliary", runId: null, nativeMaximum: { unit: "image", quantity: 1n },
  }));
  expect(record).toHaveBeenCalledWith(actor.orgId, expect.objectContaining({
    userId: actor.userId, outcome: "succeeded", nativeUsage: { unit: "image", quantity: 1n, source: "reported" },
  }));
});

it("never dispatches without a subject, on local edition, with unsupported quota, or after a rejected charge", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const meter = { startRequest: vi.fn(async () => {
    throw new CreditConsumptionError("credit_required", "user", actor.userId);
  }), record: vi.fn() };
  await expect(aidtImages(identity, meter, env).generate("test", "cover")).rejects.toThrow();
  for (const extra of [{ WORKSPACEX_EDITION: "local" }, { KERNEL_AI_PRODUCT_QUOTA_ENABLED: "1" }]) {
    await expect(withCreditSubject(actor, () => aidtImages(identity, meter, { ...env, ...extra }).generate("test", "portrait")))
      .rejects.toThrow();
  }
  await expect(withCreditSubject(actor, () => aidtImages(identity, meter, env).generate("test", "cover")))
    .rejects.toThrow("credit_required");
  expect(meter.startRequest).toHaveBeenCalledTimes(1);
  expect(fetch).not.toHaveBeenCalled();
  expect(meter.record).not.toHaveBeenCalled();
});

it("does not return or retry invalid provider bytes", async () => {
  const fetch = vi.fn(async () => Response.json({ data: [{ b64_json: "SGVsbG8=" }] }));
  vi.stubGlobal("fetch", fetch);
  const images = aidtImages(identity, { startRequest: vi.fn(), record: vi.fn() }, env);
  await expect(withCreditSubject(actor, () => images.generate("test", "portrait"))).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(1);
});
