import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import * as desktopLifecycle from "../../lib/desktop-model-lifecycle";
import {
  AIDT_PRESET_POLICY_LABELS,
  MODEL_CAPABILITY_SLOT_META,
  MULTIMODAL_CATEGORIES,
  MULTIMODAL_MODEL_CATALOG,
  applyPolicyUpdateLocally,
  cancelCoreModelPull,
  createDefaultPolicyForPreset,
  createDefaultSlotsForPreset,
  createModelLifecycleController,
  deleteCoreModel,
  evaluateAidtCloudSelection,
  evaluateModelActionPolicyGuard,
  fetchCoreModelsStatus,
  fetchCorePullStatus,
  normalizeCorePullProgress,
  normalizeModelDownloadErrorCode,
  normalizeValidSha256,
  parseDiskSpaceWarning,
  pauseCoreModelPull,
  pullCoreModel,
  resolveSlotPolicy,
  type ModelDownloadErrorCode,
  type ModelPolicyPreset,
} from "../../lib/model-routing-policy";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function textResponse(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/plain" },
  });
}

describe("model-routing-policy transport & policy closure (WP4-A v3 + v0.3.22 RC-03)", () => {
  describe("cancelCoreModelPull", () => {
    it("posts to /_core/models/pull/cancel and returns structured receipt on valid HTTP 200", async () => {
      const fetchMock = vi.fn<typeof fetch>(async () =>
        jsonResponse(
          {
            ok: true,
            modelId: "qwen3.5:4b",
            status: "cancelled",
          },
          200,
        ),
      );

      const result = await cancelCoreModelPull("qwen3.5:4b", {
        baseUrl: "http://127.0.0.1:4310/",
        fetchImpl: fetchMock,
      });

      expect(result).toEqual({
        ok: true,
        status: 200,
        receipt: {
          modelId: "qwen3.5:4b",
          status: "cancelled",
        },
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(
        "http://127.0.0.1:4310/_core/models/pull/cancel",
        expect.objectContaining({
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ modelId: "qwen3.5:4b" }),
        }),
      );
    });

    it("accepts status=not_running and cancelled=true receipts with matching modelId", async () => {
      const notRunningFetch = vi.fn<typeof fetch>(async () =>
        jsonResponse({ ok: true, modelId: "qwen3.5:2b", status: "not_running" }, 200),
      );
      expect(await cancelCoreModelPull("qwen3.5:2b", { fetchImpl: notRunningFetch })).toEqual({
        ok: true,
        status: 200,
        receipt: { modelId: "qwen3.5:2b", status: "not_running" },
      });

      const boolFetch = vi.fn<typeof fetch>(async () =>
        jsonResponse({ ok: true, modelId: "qwen3.5:2b", cancelled: true }, 200),
      );
      expect(await cancelCoreModelPull("qwen3.5:2b", { fetchImpl: boolFetch })).toEqual({
        ok: true,
        status: 200,
        receipt: { modelId: "qwen3.5:2b", status: "cancelled" },
      });
    });

    it("fails closed with INVALID_RECEIPT on bare HTTP 200 {}, non-JSON 200, or mismatched modelId", async () => {
      const emptyObjFetch = vi.fn<typeof fetch>(async () => jsonResponse({}, 200));
      const emptyObjRes = await cancelCoreModelPull("qwen3.5:4b", { fetchImpl: emptyObjFetch });
      expect(emptyObjRes.ok).toBe(false);
      expect(emptyObjRes.status).toBe(200);
      expect(emptyObjRes.errorCode).toBe("INVALID_RECEIPT");
      expect(emptyObjRes.receipt).toBeUndefined();

      const nonJsonFetch = vi.fn<typeof fetch>(async () => textResponse("OK", 200));
      const nonJsonRes = await cancelCoreModelPull("qwen3.5:4b", { fetchImpl: nonJsonFetch });
      expect(nonJsonRes.ok).toBe(false);
      expect(nonJsonRes.status).toBe(200);
      expect(nonJsonRes.errorCode).toBe("INVALID_RECEIPT");
      expect(nonJsonRes.receipt).toBeUndefined();

      const mismatchFetch = vi.fn<typeof fetch>(async () =>
        jsonResponse({ ok: true, modelId: "other-model", status: "cancelled" }, 200),
      );
      const mismatchRes = await cancelCoreModelPull("qwen3.5:4b", { fetchImpl: mismatchFetch });
      expect(mismatchRes.ok).toBe(false);
      expect(mismatchRes.status).toBe(200);
      expect(mismatchRes.errorCode).toBe("INVALID_RECEIPT");
      expect(mismatchRes.receipt).toBeUndefined();
    });

    it("fails closed on HTTP 200 { ok: false, error: 'busy' }", async () => {
      const busyFetch = vi.fn<typeof fetch>(async () =>
        jsonResponse({ ok: false, error: "busy" }, 200),
      );
      const result = await cancelCoreModelPull("qwen3.5:4b", { fetchImpl: busyFetch });
      expect(result).toEqual({
        ok: false,
        status: 200,
        errorCode: "UNKNOWN_ERROR",
        error: "busy",
      });
    });

    it("fails closed with INVALID_MODEL_ID and 0 fetch calls on empty or whitespace modelId", async () => {
      const fetchMock = vi.fn<typeof fetch>(async () =>
        jsonResponse({ ok: true, modelId: "qwen3.5:4b", status: "cancelled" }, 200),
      );

      for (const invalidId of ["", "   ", "\t\n"]) {
        const result = await cancelCoreModelPull(invalidId, { fetchImpl: fetchMock });
        expect(result.ok).toBe(false);
        expect(result.status).toBe(400);
        expect(result.errorCode).toBe("INVALID_MODEL_ID");
        expect(result.error).toBeTruthy();
      }

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("returns structured error on 404, 400, and 500 without throwing", async () => {
      const cases: ReadonlyArray<{
        status: number;
        body: Record<string, unknown>;
        expectedCode: ModelDownloadErrorCode;
        expectedError: string;
      }> = [
        {
          status: 404,
          body: { ok: false, errorCode: "MODEL_NOT_FOUND", error: "Active pull not found" },
          expectedCode: "MODEL_NOT_FOUND",
          expectedError: "Active pull not found",
        },
        {
          status: 400,
          body: { ok: false, error_code: "INVALID_MODEL_ID", message: "Bad model id" },
          expectedCode: "INVALID_MODEL_ID",
          expectedError: "Bad model id",
        },
        {
          status: 500,
          body: { ok: false, error: "Internal cancel failure" },
          expectedCode: "UNKNOWN_ERROR",
          expectedError: "Internal cancel failure",
        },
      ];

      for (const tc of cases) {
        const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(tc.body, tc.status));
        const result = await cancelCoreModelPull("qwen3-asr-0.6b-int8", {
          fetchImpl: fetchMock,
        });
        expect(result).toEqual({
          ok: false,
          status: tc.status,
          errorCode: tc.expectedCode,
          error: tc.expectedError,
        });
      }
    });

    it("fails closed with NETWORK_ERROR on network rejection", async () => {
      const fetchMock = vi.fn<typeof fetch>(async () => {
        throw new Error("ECONNREFUSED");
      });

      const result = await cancelCoreModelPull("qwen3.5:2b", { fetchImpl: fetchMock });
      expect(result).toEqual({
        ok: false,
        status: 0,
        errorCode: "NETWORK_ERROR",
        error: "ECONNREFUSED",
      });
    });
  });

  describe("deleteCoreModel", () => {
    it("posts to /_core/models/delete and returns structured receipt on valid HTTP 200", async () => {
      const targetModel = "hf.co/unsloth/Qwen3.5-9B-GGUF:Q4_K_M";
      const fetchMock = vi.fn<typeof fetch>(async () =>
        jsonResponse(
          {
            ok: true,
            modelId: targetModel,
            status: "deleted",
            removedBytes: 6_600_000_000,
          },
          200,
        ),
      );

      const result = await deleteCoreModel(targetModel, {
        baseUrl: "http://127.0.0.1:4310",
        fetchImpl: fetchMock,
      });

      expect(result).toEqual({
        ok: true,
        status: 200,
        receipt: {
          modelId: targetModel,
          status: "deleted",
          removedBytes: 6_600_000_000,
        },
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith(
        "http://127.0.0.1:4310/_core/models/delete",
        expect.objectContaining({
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ modelId: targetModel }),
        }),
      );
    });

    it("accepts deleted=true receipt with matching modelId", async () => {
      const fetchMock = vi.fn<typeof fetch>(async () =>
        jsonResponse({ ok: true, modelId: "qwen3.5:4b", deleted: true }, 200),
      );
      expect(await deleteCoreModel("qwen3.5:4b", { fetchImpl: fetchMock })).toEqual({
        ok: true,
        status: 200,
        receipt: { modelId: "qwen3.5:4b", status: "deleted" },
      });
    });

    it("fails closed with INVALID_RECEIPT on bare HTTP 200 {}, non-JSON 200, or mismatched modelId", async () => {
      const emptyObjFetch = vi.fn<typeof fetch>(async () => jsonResponse({}, 200));
      const emptyObjRes = await deleteCoreModel("qwen3.5:4b", { fetchImpl: emptyObjFetch });
      expect(emptyObjRes.ok).toBe(false);
      expect(emptyObjRes.status).toBe(200);
      expect(emptyObjRes.errorCode).toBe("INVALID_RECEIPT");
      expect(emptyObjRes.receipt).toBeUndefined();

      const nonJsonFetch = vi.fn<typeof fetch>(async () => textResponse("OK", 200));
      const nonJsonRes = await deleteCoreModel("qwen3.5:4b", { fetchImpl: nonJsonFetch });
      expect(nonJsonRes.ok).toBe(false);
      expect(nonJsonRes.status).toBe(200);
      expect(nonJsonRes.errorCode).toBe("INVALID_RECEIPT");
      expect(nonJsonRes.receipt).toBeUndefined();

      const mismatchFetch = vi.fn<typeof fetch>(async () =>
        jsonResponse({ ok: true, modelId: "other-model", status: "deleted" }, 200),
      );
      const mismatchRes = await deleteCoreModel("qwen3.5:4b", { fetchImpl: mismatchFetch });
      expect(mismatchRes.ok).toBe(false);
      expect(mismatchRes.status).toBe(200);
      expect(mismatchRes.errorCode).toBe("INVALID_RECEIPT");
      expect(mismatchRes.receipt).toBeUndefined();
    });

    it("fails closed on HTTP 200 { ok: false, error: 'busy' }", async () => {
      const busyFetch = vi.fn<typeof fetch>(async () =>
        jsonResponse({ ok: false, error: "busy" }, 200),
      );
      const result = await deleteCoreModel("qwen3.5:4b", { fetchImpl: busyFetch });
      expect(result).toEqual({
        ok: false,
        status: 200,
        errorCode: "UNKNOWN_ERROR",
        error: "busy",
      });
    });

    it("fails closed with INVALID_MODEL_ID and 0 fetch calls on empty or path-traversal modelId", async () => {
      const fetchMock = vi.fn<typeof fetch>(async () =>
        jsonResponse({ ok: true, modelId: "qwen3.5:4b", status: "deleted" }, 200),
      );

      const invalidIds = [
        "",
        "   ",
        "../secret",
        "models/../../etc/passwd",
        "/etc/passwd",
        "foo\\..\\bar",
        "model\0name",
      ];

      for (const invalidId of invalidIds) {
        const result = await deleteCoreModel(invalidId, { fetchImpl: fetchMock });
        expect(result.ok).toBe(false);
        expect(result.status).toBe(400);
        expect(result.errorCode).toBe("INVALID_MODEL_ID");
      }

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("returns structured 403 ISOLATED_MODE_BLOCKED, 404 MODEL_NOT_FOUND, and 501 OLLAMA_DELETE_UNSUPPORTED errors", async () => {
      const forbiddenFetch = vi.fn<typeof fetch>(async () =>
        jsonResponse(
          {
            ok: false,
            errorCode: "ISOLATED_MODE_BLOCKED",
            error: "Delete blocked in isolated mode",
          },
          403,
        ),
      );

      const forbiddenRes = await deleteCoreModel("flux2-klein-4b", {
        fetchImpl: forbiddenFetch,
      });
      expect(forbiddenRes).toEqual({
        ok: false,
        status: 403,
        errorCode: "ISOLATED_MODE_BLOCKED",
        error: "Delete blocked in isolated mode",
      });

      const notFoundFetch = vi.fn<typeof fetch>(async () =>
        jsonResponse(
          {
            ok: false,
            errorCode: "MODEL_NOT_FOUND",
            error: "Model is not installed",
          },
          404,
        ),
      );

      const notFoundRes = await deleteCoreModel("qwen3-tts-0.6b-customvoice", {
        fetchImpl: notFoundFetch,
      });
      expect(notFoundRes).toEqual({
        ok: false,
        status: 404,
        errorCode: "MODEL_NOT_FOUND",
        error: "Model is not installed",
      });

      const ollamaUnsupportedFetch = vi.fn<typeof fetch>(async () =>
        jsonResponse(
          {
            ok: false,
            errorCode: "OLLAMA_DELETE_UNSUPPORTED",
            error: "Ollama models are managed by ollama daemon",
          },
          501,
        ),
      );
      const ollamaRes = await deleteCoreModel("qwen3.5:4b", {
        fetchImpl: ollamaUnsupportedFetch,
      });
      expect(ollamaRes).toEqual({
        ok: false,
        status: 501,
        errorCode: "OLLAMA_DELETE_UNSUPPORTED",
        error: "Ollama models are managed by ollama daemon",
      });
    });

    it("fails closed with NETWORK_ERROR on network rejection", async () => {
      const fetchMock = vi.fn<typeof fetch>(async () => {
        throw new Error("socket hang up");
      });

      const result = await deleteCoreModel("qwen3.5:4b", { fetchImpl: fetchMock });
      expect(result).toEqual({
        ok: false,
        status: 0,
        errorCode: "NETWORK_ERROR",
        error: "socket hang up",
      });
    });
  });

  describe("fetchCoreModelsStatus & fetchCorePullStatus metadata parsing", () => {
    it("parses disk space, errorCode, sha256, ocr/runtime/vision categories, and runtimeId", async () => {
      const fetchMock = vi.fn<typeof fetch>(async (url) => {
        const urlStr = String(url);
        if (urlStr.endsWith("/_core/models/status")) {
          return jsonResponse({
            ok: true,
            ollama_running: true,
            available_disk_bytes: 2 * 1024 ** 3,
            required_disk_bytes: 6 * 1024 ** 3,
            error_code: "INSUFFICIENT_DISK_SPACE",
            runtime_id: "llama-cpp-metal",
            catalog: [
              {
                id: "llama-cpp-runtime-v1",
                installed: true,
                category: "runtime",
                runtime_id: "llama-cpp-metal",
                sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
              },
              {
                id: "pp-ocrv5-mobile",
                installed: true,
                category: "ocr",
                runtimeId: "onnxruntime",
              },
              {
                id: "qwen2.5-vl-3b",
                installed: false,
                category: "vision",
                runtimeId: "ollama-vision",
                availableDiskBytes: 2 * 1024 ** 3,
                requiredDiskBytes: 4 * 1024 ** 3,
                errorCode: "INSUFFICIENT_DISK_SPACE",
              },
            ],
            pulls: {
              "qwen2.5-vl-3b": {
                model: "qwen2.5-vl-3b",
                status: "error",
                error_code: "INSUFFICIENT_DISK_SPACE",
                available_disk_bytes: 2 * 1024 ** 3,
                required_disk_bytes: 4 * 1024 ** 3,
                category: "vision",
                runtime_id: "ollama-vision",
                error: "Not enough free disk space",
              },
            },
          });
        }
        if (urlStr.endsWith("/_core/models/pull/status")) {
          return jsonResponse({
            pulls: {
              "llama-cpp-runtime-v1": {
                model: "llama-cpp-runtime-v1",
                status: "error",
                errorCode: "SHA256_MISMATCH",
                sha256: "deadbeef",
                category: "runtime",
                runtimeId: "llama-cpp-metal",
                error: "SHA256 digest mismatch",
              },
              "pp-ocrv5-mobile": {
                model: "pp-ocrv5-mobile",
                status: "installed",
                category: "OCR",
                runtime_id: "onnxruntime",
              },
              "qwen2.5-vl-3b": {
                model: "qwen2.5-vl-3b",
                status: "error",
                error_code: "INSUFFICIENT_DISK_SPACE",
                available_disk_bytes: 1024 ** 3,
                required_disk_bytes: 5 * 1024 ** 3,
                category: "vision",
                runtime_id: "ollama-vision",
              },
            },
          });
        }
        return jsonResponse({ ok: false }, 404);
      });

      const status = await fetchCoreModelsStatus({ fetchImpl: fetchMock });
      expect(status).not.toBeNull();
      expect(status?.availableDiskBytes).toBe(2 * 1024 ** 3);
      expect(status?.requiredDiskBytes).toBe(6 * 1024 ** 3);
      expect(status?.errorCode).toBe("INSUFFICIENT_DISK_SPACE");
      expect(status?.runtimeId).toBe("llama-cpp-metal");
      expect(status?.catalog?.[0]?.category).toBe("runtime");
      expect(status?.catalog?.[0]?.runtimeId).toBe("llama-cpp-metal");
      expect(status?.catalog?.[0]?.sha256).toBe(
        "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      );
      expect(status?.catalog?.[1]?.category).toBe("ocr");
      expect(status?.catalog?.[1]?.runtimeId).toBe("onnxruntime");
      expect(status?.catalog?.[2]?.category).toBe("vision");
      expect(status?.catalog?.[2]?.runtimeId).toBe("ollama-vision");
      expect(status?.catalog?.[2]?.errorCode).toBe("INSUFFICIENT_DISK_SPACE");
      expect(status?.pulls?.["qwen2.5-vl-3b"]?.errorCode).toBe("INSUFFICIENT_DISK_SPACE");
      expect(status?.pulls?.["qwen2.5-vl-3b"]?.category).toBe("vision");
      expect(status?.pulls?.["qwen2.5-vl-3b"]?.runtimeId).toBe("ollama-vision");

      const pulls = await fetchCorePullStatus({ fetchImpl: fetchMock });
      expect(pulls["llama-cpp-runtime-v1"]?.errorCode).toBe("SHA256_MISMATCH");
      expect(pulls["llama-cpp-runtime-v1"]?.sha256).toBeUndefined();
      expect(pulls["llama-cpp-runtime-v1"]?.sha256Invalid).toBe(true);
      expect(pulls["llama-cpp-runtime-v1"]?.category).toBe("runtime");
      expect(pulls["llama-cpp-runtime-v1"]?.runtimeId).toBe("llama-cpp-metal");

      expect(pulls["pp-ocrv5-mobile"]?.category).toBe("ocr");
      expect(pulls["pp-ocrv5-mobile"]?.runtimeId).toBe("onnxruntime");

      expect(pulls["qwen2.5-vl-3b"]?.errorCode).toBe("INSUFFICIENT_DISK_SPACE");
      expect(pulls["qwen2.5-vl-3b"]?.availableDiskBytes).toBe(1024 ** 3);
      expect(pulls["qwen2.5-vl-3b"]?.requiredDiskBytes).toBe(5 * 1024 ** 3);
      expect(pulls["qwen2.5-vl-3b"]?.category).toBe("vision");
      expect(pulls["qwen2.5-vl-3b"]?.runtimeId).toBe("ollama-vision");
    });
  });

  describe("parseDiskSpaceWarning", () => {
    it("returns human-readable shortfall metadata when availableDiskBytes < requiredDiskBytes", () => {
      const warning = parseDiskSpaceWarning({
        availableDiskBytes: 2 * 1024 ** 3,
        requiredDiskBytes: 6 * 1024 ** 3,
      });

      expect(warning).not.toBeNull();
      expect(warning?.code).toBe("INSUFFICIENT_DISK_SPACE");
      expect(warning?.availableDiskBytes).toBe(2 * 1024 ** 3);
      expect(warning?.requiredDiskBytes).toBe(6 * 1024 ** 3);
      expect(warning?.shortfallBytes).toBe(4 * 1024 ** 3);
      expect(warning?.availableLabel).toBe("2.00 GB");
      expect(warning?.requiredLabel).toBe("6.00 GB");
      expect(warning?.shortfallLabel).toBe("4.00 GB");
      expect(warning?.message).toContain("2.00 GB");
      expect(warning?.message).toContain("6.00 GB");
      expect(warning?.message).toContain("4.00 GB");
    });

    it("triggers on errorCode === INSUFFICIENT_DISK_SPACE even without byte counts", () => {
      const warning = parseDiskSpaceWarning({
        errorCode: "INSUFFICIENT_DISK_SPACE",
        error: "Disk full on /models",
      });

      expect(warning).toEqual({
        code: "INSUFFICIENT_DISK_SPACE",
        message: "Disk full on /models",
      });
    });

    it("returns null when disk space is sufficient or input is unrelated/empty", () => {
      expect(
        parseDiskSpaceWarning({
          availableDiskBytes: 10 * 1024 ** 3,
          requiredDiskBytes: 6 * 1024 ** 3,
        }),
      ).toBeNull();
      expect(
        parseDiskSpaceWarning({
          availableDiskBytes: 6 * 1024 ** 3,
          requiredDiskBytes: 6 * 1024 ** 3,
        }),
      ).toBeNull();
      expect(
        parseDiskSpaceWarning({
          errorCode: "SHA256_MISMATCH",
          error: "Checksum mismatch",
        }),
      ).toBeNull();
      expect(parseDiskSpaceWarning(null)).toBeNull();
      expect(parseDiskSpaceWarning(undefined)).toBeNull();
    });
  });

  describe("evaluateModelActionPolicyGuard", () => {
    it("blocks pull and delete with ISOLATED_MODE_BLOCKED when isolatedMode is true", () => {
      const policy = createDefaultPolicyForPreset("local-only");

      const pullDecision = evaluateModelActionPolicyGuard(policy, {
        action: "pull",
        modelId: "qwen3.5:4b",
        isolatedMode: true,
      });
      expect(pullDecision.allowed).toBe(false);
      expect(pullDecision.errorCode).toBe("ISOLATED_MODE_BLOCKED");
      expect(pullDecision.presetLabel.code).toBe("A");

      const deleteDecision = evaluateModelActionPolicyGuard(policy, {
        action: "delete",
        modelId: "qwen3.5:4b",
        isolatedMode: true,
      });
      expect(deleteDecision.allowed).toBe(false);
      expect(deleteDecision.errorCode).toBe("ISOLATED_MODE_BLOCKED");
    });

    it("blocks pull with INSUFFICIENT_DISK_SPACE when preflight disk status has shortfall", () => {
      const policy = createDefaultPolicyForPreset("local-only");
      const decision = evaluateModelActionPolicyGuard(policy, {
        action: "pull",
        modelId: "flux2-klein-4b",
        diskStatus: {
          availableDiskBytes: 1 * 1024 ** 3,
          requiredDiskBytes: 6 * 1024 ** 3,
        },
      });
      expect(decision.allowed).toBe(false);
      expect(decision.errorCode).toBe("INSUFFICIENT_DISK_SPACE");
      expect(decision.diskSpaceWarning?.shortfallBytes).toBe(5 * 1024 ** 3);
    });

    it("fails closed on select-cloud with selectionMode='silent-fallback' across all presets A/B/C/D", () => {
      const presets: readonly ModelPolicyPreset[] = [
        "local-only",
        "hybrid-cn",
        "hybrid-flagship",
        "custom",
      ];

      for (const preset of presets) {
        const policy = createDefaultPolicyForPreset(preset);
        const decision = evaluateModelActionPolicyGuard(policy, {
          action: "select-cloud",
          slotId: "chat.fast",
          selectionMode: "silent-fallback",
          requestedCloudModelId: "gpt-6.3-astra",
          requestedCloudProvider: "openai",
          actorUserId: "user-1",
          authorizationBinding: {
            userId: "user-1",
            modelId: "gpt-6.3-astra",
            provider: "openai",
          },
          cloudAuthorized: true,
          explicitUserCloudConsent: true,
          hasLocalAttachment: false,
          isSensitiveDoc: false,
        });

        expect(decision.allowed).toBe(false);
        expect(decision.cloudDecision?.allowed).toBe(false);
        expect(decision.cloudDecision?.auditFlags.silentFallbackUsed).toBe(false);
        expect(decision.presetLabel.allowSilentCloudFallback).toBe(false);
      }
    });

    it("fails closed on select-cloud when hasLocalAttachment is undefined under privacy lock", () => {
      const policy = createDefaultPolicyForPreset("hybrid-flagship");
      const decision = evaluateModelActionPolicyGuard(policy, {
        action: "select-cloud",
        slotId: "chat.reasoning",
        selectionMode: "explicit-user",
        requestedCloudModelId: "claude-opus-5-5",
        requestedCloudProvider: "anthropic",
        actorUserId: "user-1",
        authorizationBinding: {
          userId: "user-1",
          modelId: "claude-opus-5-5",
          provider: "anthropic",
        },
        cloudAuthorized: true,
        explicitUserCloudConsent: true,
        hasLocalAttachment: undefined,
        isSensitiveDoc: false,
      });

      expect(decision.allowed).toBe(false);
      expect(decision.reason).toBe("PRIVACY_LOCK_ATTACHMENT_STATE_UNKNOWN");
      expect(decision.cloudDecision?.visibilityBadge).toBe("blocked-fail-closed");
      expect(decision.cloudDecision?.effectiveModelId).toBe("qwen3.5:4b");
    });

    it("allows Preset A select-cloud with explicit consent, verified auth, and matching binding (overridesPresetALocalOnly: true)", () => {
      const policy = createDefaultPolicyForPreset("local-only");
      const decision = evaluateModelActionPolicyGuard(policy, {
        action: "select-cloud",
        slotId: "chat.fast",
        selectionMode: "explicit-user",
        requestedCloudModelId: "deepseek-v4-pro",
        requestedCloudProvider: "deepseek",
        actorUserId: "user-42",
        authorizationBinding: {
          userId: "user-42",
          modelId: "deepseek-v4-pro",
          provider: "deepseek",
        },
        cloudAuthorized: true,
        explicitUserCloudConsent: true,
        hasLocalAttachment: false,
        isSensitiveDoc: false,
      });

      expect(decision.allowed).toBe(true);
      expect(decision.presetLabel.code).toBe("A");
      expect(decision.cloudDecision?.target).toBe("cloud");
      expect(decision.cloudDecision?.auditFlags.overridesPresetALocalOnly).toBe(true);
      expect(decision.cloudDecision?.auditFlags.silentFallbackUsed).toBe(false);
      expect(decision.cloudDecision?.effectiveModelId).toBe("deepseek-v4-pro");
    });
  });

  describe("createModelLifecycleController", () => {
    it("transitions idle -> pulling -> cancelled and installed -> deleted on valid receipts", async () => {
      const fetchMock = vi.fn<typeof fetch>(async (url) => {
        const urlStr = String(url);
        if (urlStr.endsWith("/_core/models/pull")) {
          return jsonResponse({ ok: true }, 200);
        }
        if (urlStr.endsWith("/_core/models/pull/cancel")) {
          return jsonResponse({ ok: true, modelId: "qwen3.5:4b", status: "cancelled" }, 200);
        }
        if (urlStr.endsWith("/_core/models/delete")) {
          return jsonResponse(
            { ok: true, modelId: "u2netp", status: "deleted", removedBytes: 4_575_687 },
            200,
          );
        }
        return jsonResponse({ ok: false }, 404);
      });

      const controller = createModelLifecycleController({
        transportOptions: { fetchImpl: fetchMock },
        initialStatus: {
          ok: true,
          installed: ["u2netp"],
        },
      });

      expect(controller.getModelPhase("qwen3.5:4b")).toBe("idle");
      expect(controller.getModelPhase("u2netp")).toBe("installed");

      const pullRes = await controller.startPull("qwen3.5:4b");
      expect(pullRes.ok).toBe(true);
      expect(controller.getModelPhase("qwen3.5:4b")).toBe("pulling");

      const cancelRes = await controller.cancelPull("qwen3.5:4b");
      expect(cancelRes.ok).toBe(true);
      expect(cancelRes.receipt).toEqual({ modelId: "qwen3.5:4b", status: "cancelled" });
      expect(controller.getModelPhase("qwen3.5:4b")).toBe("cancelled");

      const deleteRes = await controller.deleteModel("u2netp");
      expect(deleteRes.ok).toBe(true);
      expect(deleteRes.receipt).toEqual({
        modelId: "u2netp",
        status: "deleted",
        removedBytes: 4_575_687,
      });
      expect(controller.getModelPhase("u2netp")).toBe("deleted");
      expect(controller.getState().installedModels).not.toContain("u2netp");
    });

    it("preserves installed/idle phase when cancelPull receives status='not_running' receipt (M2-B R03)", async () => {
      const fetchMock = vi.fn<typeof fetch>(async (url) => {
        if (String(url).endsWith("/_core/models/pull/cancel")) {
          return jsonResponse(
            { ok: true, modelId: "u2netp", status: "not_running", cancelled: false },
            200,
          );
        }
        return jsonResponse({ ok: false }, 404);
      });

      const controller = createModelLifecycleController({
        transportOptions: { fetchImpl: fetchMock },
        initialStatus: { ok: true, installed: ["u2netp"] },
      });

      const res = await controller.cancelPull("u2netp");
      expect(res.ok).toBe(true);
      expect(res.receipt).toEqual({ modelId: "u2netp", status: "not_running" });
      expect(controller.getModelPhase("u2netp")).toBe("installed");
      expect(controller.getState().lastReceipt).toEqual(res.receipt);
    });

    it("does NOT falsely mark cancelled or deleted when core returns invalid receipts", async () => {
      const fetchMock = vi.fn<typeof fetch>(async (url) => {
        const urlStr = String(url);
        if (urlStr.endsWith("/_core/models/pull")) {
          return jsonResponse({ ok: true }, 200);
        }
        if (urlStr.endsWith("/_core/models/pull/cancel")) {
          return jsonResponse({}, 200);
        }
        if (urlStr.endsWith("/_core/models/delete")) {
          return jsonResponse({ ok: true, modelId: "other-model", status: "deleted" }, 200);
        }
        return jsonResponse({ ok: false }, 404);
      });

      const controller = createModelLifecycleController({
        transportOptions: { fetchImpl: fetchMock },
        initialStatus: {
          ok: true,
          installed: ["u2netp"],
        },
      });

      await controller.startPull("qwen3.5:4b");
      expect(controller.getModelPhase("qwen3.5:4b")).toBe("pulling");

      const badCancel = await controller.cancelPull("qwen3.5:4b");
      expect(badCancel.ok).toBe(false);
      expect(badCancel.errorCode).toBe("INVALID_RECEIPT");
      expect(controller.getModelPhase("qwen3.5:4b")).toBe("pulling");
      expect(controller.getState().lastError?.errorCode).toBe("INVALID_RECEIPT");

      const badDelete = await controller.deleteModel("u2netp");
      expect(badDelete.ok).toBe(false);
      expect(badDelete.errorCode).toBe("INVALID_RECEIPT");
      expect(controller.getModelPhase("u2netp")).toBe("installed");
      expect(controller.getState().installedModels).toContain("u2netp");
    });

    it("surfaces diskSpaceWarning via refreshStatus and blocks startPull before network call", async () => {
      const fetchMock = vi.fn<typeof fetch>(async (url) => {
        const urlStr = String(url);
        if (urlStr.endsWith("/_core/models/status")) {
          return jsonResponse({
            ok: true,
            available_disk_bytes: 1 * 1024 ** 3,
            required_disk_bytes: 5 * 1024 ** 3,
          });
        }
        if (urlStr.endsWith("/_core/models/pull/status")) {
          return jsonResponse({ pulls: {} });
        }
        return jsonResponse({ ok: true }, 200);
      });

      const controller = createModelLifecycleController({
        transportOptions: { fetchImpl: fetchMock },
      });

      await controller.refreshStatus();
      expect(controller.diskSpaceWarning?.code).toBe("INSUFFICIENT_DISK_SPACE");
      expect(controller.diskSpaceWarning?.shortfallBytes).toBe(4 * 1024 ** 3);

      const pullRes = await controller.startPull("flux2-klein-4b");
      expect(pullRes.ok).toBe(false);
      expect(pullRes.errorCode).toBe("INSUFFICIENT_DISK_SPACE");
      expect(controller.getModelPhase("flux2-klein-4b")).toBe("idle");
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  describe("WP4-04: strict 64-hex SHA-256 metadata validation", () => {
    const validUpperHex = "ABCDEF0123456789".repeat(4);
    const validLowerHex = validUpperHex.toLowerCase();

    it("normalizeValidSha256 accepts 64-hex and lowercases, rejecting malformed digests", () => {
      expect(normalizeValidSha256(validUpperHex)).toBe(validLowerHex);
      expect(normalizeValidSha256(validLowerHex)).toBe(validLowerHex);

      const malformedValues: unknown[] = [
        "pending-verification",
        "abc123",
        "a".repeat(63),
        "a".repeat(65),
        "g".repeat(64),
        ` ${validLowerHex}`,
        `${validLowerHex} `,
        `${validLowerHex}\n`,
        "",
        "   ",
        null,
        undefined,
        12345,
      ];

      for (const bad of malformedValues) {
        expect(normalizeValidSha256(bad)).toBeUndefined();
      }
    });

    it("rejects malformed sha256 and normalizes valid 64-hex across fetchCoreModelsStatus, normalizeCorePullProgress, and fetchCorePullStatus", async () => {
      const progressMalformed = normalizeCorePullProgress({
        model: "qwen3.5:4b",
        status: "downloading",
        sha256: "pending-verification",
      });
      expect(progressMalformed.sha256).toBeUndefined();
      expect(progressMalformed.sha256Invalid).toBe(true);

      const progressValid = normalizeCorePullProgress({
        model: "qwen3.5:4b",
        status: "completed",
        sha256: validUpperHex,
      });
      expect(progressValid.sha256).toBe(validLowerHex);
      expect(progressValid.sha256Invalid).toBeUndefined();

      const fetchMock = vi.fn<typeof fetch>(async (url) => {
        const urlStr = String(url);
        if (urlStr.endsWith("/_core/models/status")) {
          return jsonResponse({
            ok: true,
            sha256: "a".repeat(65),
            catalog: [
              { id: "m-valid", sha256: validUpperHex },
              { id: "m-pending", sha256: "pending-verification" },
              { id: "m-short", sha256: "abc123" },
              { id: "m-nonhex", sha256: "z".repeat(64) },
              { id: "m-ws", sha256: ` ${validLowerHex} ` },
            ],
            pulls: {
              "m-pending": {
                model: "m-pending",
                status: "error",
                error_code: "INVALID_SHA256_FORMAT",
                sha256: "pending-verification",
              },
            },
          });
        }
        if (urlStr.endsWith("/_core/models/pull/status")) {
          return jsonResponse({
            pulls: {
              "m-valid": { model: "m-valid", status: "completed", sha256: validUpperHex },
              "m-65": { model: "m-65", status: "error", sha256: "b".repeat(65) },
              "m-nonhex": { model: "m-nonhex", status: "error", sha256: "x".repeat(64) },
            },
          });
        }
        return jsonResponse({ ok: false }, 404);
      });

      const status = await fetchCoreModelsStatus({ fetchImpl: fetchMock });
      expect(status?.sha256).toBeUndefined();
      expect(status?.sha256Invalid).toBe(true);
      expect(status?.catalog?.[0]?.sha256).toBe(validLowerHex);
      expect(status?.catalog?.[0]?.sha256Invalid).toBeUndefined();
      for (const idx of [1, 2, 3, 4]) {
        expect(status?.catalog?.[idx]?.sha256).toBeUndefined();
        expect(status?.catalog?.[idx]?.sha256Invalid).toBe(true);
      }
      expect(status?.pulls?.["m-pending"]?.sha256).toBeUndefined();
      expect(status?.pulls?.["m-pending"]?.sha256Invalid).toBe(true);
      expect(status?.pulls?.["m-pending"]?.errorCode).toBe("INVALID_SHA256_FORMAT");

      const pulls = await fetchCorePullStatus({ fetchImpl: fetchMock });
      expect(pulls["m-valid"]?.sha256).toBe(validLowerHex);
      expect(pulls["m-valid"]?.sha256Invalid).toBeUndefined();
      expect(pulls["m-65"]?.sha256).toBeUndefined();
      expect(pulls["m-65"]?.sha256Invalid).toBe(true);
      expect(pulls["m-nonhex"]?.sha256).toBeUndefined();
      expect(pulls["m-nonhex"]?.sha256Invalid).toBe(true);
    });
  });

  describe("WP4-03: unified error-code & disk-space warning normalization", () => {
    it("normalizes all supported gateway/core error codes", () => {
      const codes: readonly ModelDownloadErrorCode[] = [
        "INSUFFICIENT_DISK_SPACE",
        "SHA256_MISMATCH",
        "INVALID_CONTENT_RANGE",
        "SIZE_MISMATCH",
        "MISSING_TRUSTED_SHA256",
        "INVALID_SHA256_FORMAT",
        "INVALID_RECEIPT",
        "ISOLATED_MODE_BLOCKED",
        "MODEL_NOT_FOUND",
        "INVALID_MODEL_ID",
        "TASK_STOP_TIMEOUT",
        "CLEANUP_FAILED",
        "OLLAMA_DELETE_UNSUPPORTED",
      ];
      for (const code of codes) {
        expect(normalizeModelDownloadErrorCode(code.toLowerCase())).toBe(code);
        expect(normalizeModelDownloadErrorCode(` ${code} `)).toBe(code);
      }
      expect(normalizeModelDownloadErrorCode("UNLISTED_CODE")).toBeUndefined();
    });

    it("pullCoreModel & pauseCoreModelPull normalize snake_case INSUFFICIENT_DISK_SPACE + disk bytes and surface diskSpaceWarning", async () => {
      const diskPayload = {
        ok: false,
        error_code: "INSUFFICIENT_DISK_SPACE",
        error: "Not enough free space",
        available_disk_bytes: 1 * 1024 ** 3,
        required_disk_bytes: 4 * 1024 ** 3,
      };
      const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(diskPayload, 507));

      const pullRes = await pullCoreModel("flux2-klein-4b", { fetchImpl: fetchMock });
      expect(pullRes.ok).toBe(false);
      expect(pullRes.status).toBe(507);
      expect(pullRes.errorCode).toBe("INSUFFICIENT_DISK_SPACE");
      expect(pullRes.availableDiskBytes).toBe(1 * 1024 ** 3);
      expect(pullRes.requiredDiskBytes).toBe(4 * 1024 ** 3);
      expect(pullRes.diskSpaceWarning?.code).toBe("INSUFFICIENT_DISK_SPACE");
      expect(pullRes.diskSpaceWarning?.shortfallBytes).toBe(3 * 1024 ** 3);

      const pauseRes = await pauseCoreModelPull("flux2-klein-4b", { fetchImpl: fetchMock });
      expect(pauseRes.ok).toBe(false);
      expect(pauseRes.status).toBe(507);
      expect(pauseRes.errorCode).toBe("INSUFFICIENT_DISK_SPACE");
      expect(pauseRes.availableDiskBytes).toBe(1 * 1024 ** 3);
      expect(pauseRes.requiredDiskBytes).toBe(4 * 1024 ** 3);
      expect(pauseRes.diskSpaceWarning?.code).toBe("INSUFFICIENT_DISK_SPACE");
      expect(pauseRes.diskSpaceWarning?.shortfallBytes).toBe(3 * 1024 ** 3);
    });

    it("rejects negative, NaN, and Infinity disk byte inputs fail-closed in parseDiskSpaceWarning", () => {
      expect(
        parseDiskSpaceWarning({ availableDiskBytes: -100, requiredDiskBytes: 1024 }),
      ).toBeNull();
      expect(
        parseDiskSpaceWarning({ availableDiskBytes: 1024, requiredDiskBytes: -5 }),
      ).toBeNull();
      expect(
        parseDiskSpaceWarning({ availableDiskBytes: Number.NaN, requiredDiskBytes: 1024 }),
      ).toBeNull();
      expect(
        parseDiskSpaceWarning({ availableDiskBytes: 1024, requiredDiskBytes: Number.NaN }),
      ).toBeNull();
      expect(
        parseDiskSpaceWarning({
          availableDiskBytes: Number.POSITIVE_INFINITY,
          requiredDiskBytes: 1024,
        }),
      ).toBeNull();
      expect(
        parseDiskSpaceWarning({
          availableDiskBytes: 1024,
          requiredDiskBytes: Number.POSITIVE_INFINITY,
        }),
      ).toBeNull();
      expect(
        parseDiskSpaceWarning({
          available_disk_bytes: Number.NEGATIVE_INFINITY,
          required_disk_bytes: 1024,
        }),
      ).toBeNull();

      const withCode = parseDiskSpaceWarning({
        error_code: "INSUFFICIENT_DISK_SPACE",
        available_disk_bytes: -1,
        required_disk_bytes: Number.NaN,
        error: "Disk full",
      });
      expect(withCode).toEqual({
        code: "INSUFFICIENT_DISK_SPACE",
        message: "Disk full",
      });
    });
  });

  describe("WP4-02: gateway-core-UI contract alignment in createModelLifecycleController", () => {
    it("surfaces structured receipts (removedPartFiles, removedBytes) into controller state on cancelPull and deleteModel", async () => {
      const fetchMock = vi.fn<typeof fetch>(async (url) => {
        const urlStr = String(url);
        if (urlStr.endsWith("/_core/models/pull")) {
          return jsonResponse({ ok: true }, 200);
        }
        if (urlStr.endsWith("/_core/models/pull/cancel")) {
          return jsonResponse(
            {
              ok: true,
              modelId: "qwen3-asr-0.6b-int8",
              status: "cancelled",
              removedPartFiles: 3,
              removedBytes: 524_288_000,
            },
            200,
          );
        }
        if (urlStr.endsWith("/_core/models/delete")) {
          return jsonResponse(
            {
              ok: true,
              modelId: "pp-ocrv5-mobile",
              status: "deleted",
              removedPartFiles: 1,
              removedBytes: 21_584_560,
            },
            200,
          );
        }
        return jsonResponse({ ok: false }, 404);
      });

      const controller = createModelLifecycleController({
        transportOptions: { fetchImpl: fetchMock },
        initialStatus: { ok: true, installed: ["pp-ocrv5-mobile"] },
      });

      await controller.startPull("qwen3-asr-0.6b-int8");
      const cancelRes = await controller.cancelPull("qwen3-asr-0.6b-int8");
      expect(cancelRes.ok).toBe(true);
      expect(cancelRes.receipt).toEqual({
        modelId: "qwen3-asr-0.6b-int8",
        status: "cancelled",
        removedPartFiles: 3,
        removedBytes: 524_288_000,
      });
      expect(controller.getState().lastReceipt).toEqual(cancelRes.receipt);
      expect(controller.getState().receiptsByModel["qwen3-asr-0.6b-int8"]).toEqual(
        cancelRes.receipt,
      );

      const deleteRes = await controller.deleteModel("pp-ocrv5-mobile");
      expect(deleteRes.ok).toBe(true);
      expect(deleteRes.receipt).toEqual({
        modelId: "pp-ocrv5-mobile",
        status: "deleted",
        removedPartFiles: 1,
        removedBytes: 21_584_560,
      });
      expect(controller.getState().lastReceipt).toEqual(deleteRes.receipt);
      expect(controller.getState().receiptsByModel["pp-ocrv5-mobile"]).toEqual(deleteRes.receipt);
    });

    it("propagates M2-B exact 403 ISOLATED_MODE_BLOCKED, 400 INVALID_MODEL_ID, 404 MODEL_NOT_FOUND, and 507 INSUFFICIENT_DISK_SPACE into controller state across all actions", async () => {
      const fetchMock = vi.fn<typeof fetch>(async (url) => {
        const urlStr = String(url);
        if (urlStr.endsWith("/_core/models/pull")) {
          return jsonResponse(
            {
              ok: false,
              error_code: "INSUFFICIENT_DISK_SPACE",
              error: "Need 6 GB free",
              available_disk_bytes: 2 * 1024 ** 3,
              required_disk_bytes: 6 * 1024 ** 3,
            },
            507,
          );
        }
        if (urlStr.endsWith("/_core/models/pull/pause")) {
          return jsonResponse(
            {
              ok: false,
              errorCode: "MODEL_NOT_FOUND",
              error: "No active pull for model",
            },
            404,
          );
        }
        if (urlStr.endsWith("/_core/models/pull/cancel")) {
          return jsonResponse(
            {
              ok: false,
              errorCode: "INVALID_MODEL_ID",
              error: "Malformed model id",
            },
            400,
          );
        }
        if (urlStr.endsWith("/_core/models/delete")) {
          return jsonResponse(
            {
              ok: false,
              errorCode: "ISOLATED_MODE_BLOCKED",
              error: "Blocked in isolated mode",
            },
            403,
          );
        }
        return jsonResponse({ ok: false }, 404);
      });

      const controller = createModelLifecycleController({
        transportOptions: { fetchImpl: fetchMock },
        initialStatus: { ok: true, installed: ["u2netp"] },
      });

      const pullRes = await controller.startPull("flux2-klein-4b");
      expect(pullRes.ok).toBe(false);
      expect(pullRes.errorCode).toBe("INSUFFICIENT_DISK_SPACE");
      expect(pullRes.diskSpaceWarning?.shortfallBytes).toBe(4 * 1024 ** 3);
      expect(controller.getState().lastError?.errorCode).toBe("INSUFFICIENT_DISK_SPACE");
      expect(controller.diskSpaceWarning?.shortfallBytes).toBe(4 * 1024 ** 3);

      const pauseRes = await controller.pausePull("flux2-klein-4b");
      expect(pauseRes.ok).toBe(false);
      expect(pauseRes.errorCode).toBe("MODEL_NOT_FOUND");
      expect(controller.getState().lastError).toEqual({
        modelId: "flux2-klein-4b",
        action: "pause",
        errorCode: "MODEL_NOT_FOUND",
        message: "No active pull for model",
      });

      const cancelRes = await controller.cancelPull("flux2-klein-4b");
      expect(cancelRes.ok).toBe(false);
      expect(cancelRes.status).toBe(400);
      expect(cancelRes.errorCode).toBe("INVALID_MODEL_ID");
      expect(controller.getState().lastError).toEqual({
        modelId: "flux2-klein-4b",
        action: "cancel",
        errorCode: "INVALID_MODEL_ID",
        message: "Malformed model id",
      });

      const deleteRes = await controller.deleteModel("u2netp");
      expect(deleteRes.ok).toBe(false);
      expect(deleteRes.status).toBe(403);
      expect(deleteRes.errorCode).toBe("ISOLATED_MODE_BLOCKED");
      expect(controller.getState().lastError).toEqual({
        modelId: "u2netp",
        action: "delete",
        errorCode: "ISOLATED_MODE_BLOCKED",
        message: "Blocked in isolated mode",
      });
      expect(controller.getState().installedModels).toContain("u2netp");
    });
  });

  describe("RC-03: v0.3.22 8-model catalog, chat.reasoning qwen3.5:4b fallback, and <2000-line split re-exports", () => {
    it("retains the exact 8-model v0.3.22 MULTIMODAL_MODEL_CATALOG with RC-02 verified repos, sizes, tiers, and ocr category", () => {
      expect(Array.from(MULTIMODAL_CATEGORIES)).toEqual([
        "llm",
        "embedding",
        "stt",
        "tts",
        "ocr",
        "vision",
        "image",
        "runtime",
      ]);

      expect(MULTIMODAL_MODEL_CATALOG).toHaveLength(8);
      expect(MULTIMODAL_MODEL_CATALOG.map((m) => m.id)).toEqual([
        "qwen3.5:4b",
        "qwen3-embedding:0.6b",
        "qwen3-asr-0.6b-int8",
        "pp-ocrv5-mobile",
        "u2netp",
        "flux2-klein-4b",
        "qwen3-tts-0.6b-customvoice",
        "depth-anything-v2-small",
      ]);

      const byId = Object.fromEntries(MULTIMODAL_MODEL_CATALOG.map((m) => [m.id, m]));
      expect(byId["qwen3.5:4b"]?.installTier).toBe("default");
      expect(byId["qwen3.5:4b"]?.sizeLabel).toBe("3.39 GB");
      expect(byId["qwen3-embedding:0.6b"]?.installTier).toBe("default");
      expect(byId["qwen3-embedding:0.6b"]?.sizeLabel).toBe("639.15 MB");

      expect(byId["qwen3-asr-0.6b-int8"]?.repo).toBe(
        "csukuangfj2/sherpa-onnx-qwen3-asr-0.6B-int8-2026-03-25",
      );
      expect(byId["qwen3-asr-0.6b-int8"]?.sizeLabel).toBe("969.98 MB");
      expect(byId["qwen3-asr-0.6b-int8"]?.installTier).toBe("recommended");

      expect(byId["pp-ocrv5-mobile"]?.category).toBe("ocr");
      expect(byId["pp-ocrv5-mobile"]?.repo).toBe("PaddlePaddle/PP-OCRv5_mobile_det_onnx");
      expect(byId["pp-ocrv5-mobile"]?.sizeLabel).toBe("21.58 MB");

      expect(byId["u2netp"]?.category).toBe("vision");
      expect(byId["u2netp"]?.repo).toBe("BritishWerewolf/U-2-Netp");
      expect(byId["u2netp"]?.sizeLabel).toBe("4.58 MB");

      expect(byId["flux2-klein-4b"]?.category).toBe("image");
      expect(byId["flux2-klein-4b"]?.repo).toBe("unsloth/FLUX.2-klein-4B-GGUF");
      expect(byId["flux2-klein-4b"]?.sizeLabel).toBe("5.06 GB");

      expect(byId["qwen3-tts-0.6b-customvoice"]?.category).toBe("tts");
      expect(byId["qwen3-tts-0.6b-customvoice"]?.repo).toBe(
        "sakasegawa/Qwen3-TTS-12Hz-0.6B-CustomVoice-GGUF",
      );
      expect(byId["qwen3-tts-0.6b-customvoice"]?.sizeLabel).toBe("880.69 MB");

      expect(byId["depth-anything-v2-small"]?.category).toBe("vision");
      expect(byId["depth-anything-v2-small"]?.repo).toBe(
        "onnx-community/depth-anything-v2-small",
      );
      expect(byId["depth-anything-v2-small"]?.sizeLabel).toBe("99.06 MB");
    });

    it("updates default local chat.reasoning fallback to qwen3.5:4b while preserving all Dec 2026 cloud model IDs", () => {
      expect(MODEL_CAPABILITY_SLOT_META["chat.reasoning"].defaultLocalModel).toBe("qwen3.5:4b");
      expect(createDefaultSlotsForPreset("local-only")["chat.reasoning"].modelId).toBe(
        "qwen3.5:4b",
      );
      expect(createDefaultPolicyForPreset("local-only").slots["chat.reasoning"].modelId).toBe(
        "qwen3.5:4b",
      );

      // Dec 2026 cloud presets remain intact
      const hybridCn = createDefaultPolicyForPreset("hybrid-cn");
      expect(hybridCn.slots["chat.reasoning"].modelId).toBe("qwen4-max");
      expect(hybridCn.slots["vision.ocr"].modelId).toBe("qwen3-omni-flash");
      expect(hybridCn.slots["image.generate"].modelId).toBe("qwen-image-3.0-pro");

      const flagship = createDefaultPolicyForPreset("hybrid-flagship");
      expect(flagship.slots["chat.reasoning"].modelId).toBe("claude-opus-5-5");
      expect(flagship.slots["vision.ocr"].modelId).toBe("gpt-6.1-terra");
      expect(flagship.slots["image.generate"].modelId).toBe("gpt-image-2.6");

      // Switching back to local-only or falling back under privacy/budget downgrades to qwen3.5:4b
      const switchedLocal = applyPolicyUpdateLocally(flagship, { preset: "local-only" });
      expect(switchedLocal.slots["chat.reasoning"].modelId).toBe("qwen3.5:4b");

      const privacyFallback = resolveSlotPolicy({
        policy: flagship,
        slotId: "chat.reasoning",
        hasLocalAttachment: true,
        isLocalAvailable: true,
      });
      expect(privacyFallback.target).toBe("local");
      expect(privacyFallback.modelId).toBe("qwen3.5:4b");
    });

    it("keeps both split files strictly under 2,000 lines and re-exports 100% of desktop-model-lifecycle symbols", () => {
      const libDir = resolve(__dirname, "../../lib");
      const policyLines = readFileSync(resolve(libDir, "model-routing-policy.ts"), "utf8").split(
        "\n",
      ).length;
      const lifecycleLines = readFileSync(
        resolve(libDir, "desktop-model-lifecycle.ts"),
        "utf8",
      ).split("\n").length;

      expect(policyLines).toBeLessThan(2000);
      expect(lifecycleLines).toBeLessThan(2000);

      expect(AIDT_PRESET_POLICY_LABELS).toBe(desktopLifecycle.AIDT_PRESET_POLICY_LABELS);
      expect(evaluateAidtCloudSelection).toBe(desktopLifecycle.evaluateAidtCloudSelection);
      expect(parseDiskSpaceWarning).toBe(desktopLifecycle.parseDiskSpaceWarning);
      expect(evaluateModelActionPolicyGuard).toBe(
        desktopLifecycle.evaluateModelActionPolicyGuard,
      );
      expect(createModelLifecycleController).toBe(
        desktopLifecycle.createModelLifecycleController,
      );
    });
  });
});
