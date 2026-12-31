import { Transformer } from "@napi-rs/image";
import { imageSize } from "image-size";
import { AidtCover } from "@repo/contracts/aidt-groups";
import { IMAGE_GENERATE_LIMITS } from "@repo/contracts/standard-image-tools";
import type { AidtImageService } from "../../application/aidt-groups/service";
import { ModelCallError, type TokenUsageMeterPort } from "../../application/agent-run/ports";
import { currentCreditSubject } from "../../application/billing/credit-execution-context";
import { sniffKind } from "../../domain/files/mime-sniff";
import { createGeneratedImageDownloader } from "../agent-run/generated-image-downloader";
import { selectImageProvider } from "../agent-run/select-image-provider";

export function aidtImages(
  identity: AidtImageService["identity"], meter: TokenUsageMeterPort, env = process.env,
): AidtImageService {
  const selected = selectImageProvider(env, undefined, {
    async startAuxiliary(request) {
      const actor = currentCreditSubject();
      if (!actor || !meter.startRequest || request.quantity !== 1n) throw new Error("IMAGE_ACCOUNTING_CONTEXT_REQUIRED");
      const { orgId, userId } = actor;
      const { requestId, modelId, modelProvider, quantity, maximumTokens, tokenBoundRequired } = request;
      const shared = { userId, runId: null, projectId: null, modelId, modelProvider, callPurpose: "auxiliary" } as const;
      const startedAt = new Date().toISOString();
      await meter.startRequest(orgId, { ...shared, requestId, startedAt, executionAttemptId: null,
        nativeMaximum: { unit: "image", quantity }, maximumTokens, tokenBoundRequired });
      return {
        async terminal({ endedAt, outcome, quantity: count, usage }) {
          await meter.record(orgId, { ...shared, eventId: requestId, requestStartedAt: startedAt, requestEndedAt: endedAt,
            outcome, totalSource: usage?.total === undefined ? "not-applicable" : "reported",
            tokensTotal: usage?.total ?? 0, promptTokens: usage?.prompt ?? null, completionTokens: usage?.completion ?? null,
            nativeUsage: { unit: "image", quantity: count, source: count === null ? "unknown" : "reported" } });
        },
      };
    },
  });
  const downloader = createGeneratedImageDownloader();
  return {
    identity,
    async generate(prompt, format) {
      if (!selected) throw new ModelCallError("MODEL_PROVIDER_NOT_CONFIGURED", "image_generation_unavailable");
      const signal = AbortSignal.timeout(IMAGE_GENERATE_LIMITS.deadlineMs);
      const result = await selected.provider.generateImage(prompt, signal);
      const bytes = result.delivery === "url" ? (await downloader.download(result.url, signal)).bytes : result.bytes;
      const kind = sniffKind(bytes);
      if (!bytes.length || bytes.length > IMAGE_GENERATE_LIMITS.maxBytes || (kind !== "png" && kind !== "jpeg")) {
        throw new Error("generated_image_invalid");
      }
      const { width, height } = imageSize(bytes);
      if (!width || !height || width > 2048 || height > 2048) throw new Error("generated_image_size");
      // Saved cards and storyboard versions can embed the same JPEG several times.
      const landscape = format !== "portrait";
      for (const side of landscape ? [832, 640, 416] : [480, 384, 256]) {
        const jpeg = await new Transformer(Buffer.from(bytes))
          .resize(side, landscape ? side * 9 / 16 : side).jpeg(82, signal);
        const thumbnail = AidtCover.safeParse("data:image/jpeg;base64," + jpeg.toString("base64"));
        if (thumbnail.success) return thumbnail.data;
      }
      throw new Error("generated_image_size");
    },
  };
}
