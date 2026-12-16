/**
 * 8-Model Thin-Client On-Demand Readiness State Machine (B10 / v0.3.22).
 *
 * Defines the 8 canonical v0.3.22 local models across WorkspaceX's core
 * multimodal roles (LLM / VLM / Embedding / OCR / ASR / TTS / Image / 3D),
 * maps legacy & AIDT aliases deterministically via `MODEL_ID_ALIAS_MAP`, and
 * enforces the thin-client invariants:
 * - `bundledByDefault: false` for all 8 models (never bundled in installer).
 * - Never fakes or simulates local inference when runtime or verified weights
 *   are absent (`simulatedLocalAllowed: false`), and never marks listed-only
 *   status entries as ready.
 * - Pure deterministic state transitions:
 *   `uninstalled` → `downloading` → `verifying` → `ready`, plus
 *   `runtime-missing` and `explicit-cloud-selected` (gated through the shared
 *   fail-closed `resolveExecutorCloudDecision` — zero silent cloud fallback).
 */
import type { AidtCloudPolicyRequest } from "@repo/contracts/aidt-cloud-policy";
import type {
  ModelCapabilitySlotId,
  ModelRoutingPolicy,
} from "@repo/contracts/runtime-execution";
import {
  resolveExecutorCloudDecision,
  type ExecutorCloudDecision,
} from "./runtime-executor";

export type EightModelCanonicalId =
  | "qwen3.5:4b"
  | "qwen3-embedding:0.6b"
  | "qwen3-asr-0.6b-int8"
  | "pp-ocrv5-mobile"
  | "u2netp"
  | "flux2-klein-4b"
  | "qwen3-tts-0.6b-customvoice"
  | "depth-anything-v2-small";

export type EightModelRole =
  | "LLM"
  | "VLM"
  | "Embedding"
  | "OCR"
  | "ASR"
  | "TTS"
  | "Image"
  | "3D";

export type EightModelRuntimeKind =
  | "ollama"
  | "onnxruntime"
  | "sherpa-onnx"
  | "dedicated-adapter";

export type EightModelReadinessState =
  | "uninstalled"
  | "runtime-missing"
  | "downloading"
  | "verifying"
  | "ready"
  | "explicit-cloud-selected";

export interface EightModelCatalogEntry {
  readonly id: EightModelCanonicalId;
  readonly role: EightModelRole;
  readonly displayName: string;
  readonly slotId: ModelCapabilitySlotId;
  readonly bundledByDefault: false;
  readonly downloadOnDemand: true;
  readonly runtimeRequirement: EightModelRuntimeKind;
  readonly estimatedSizeMb: number;
  readonly minRamGb: number;
}

export const EIGHT_MODEL_CATALOG: readonly EightModelCatalogEntry[] = [
  {
    id: "qwen3.5:4b",
    role: "LLM",
    displayName: "Qwen3.5 4B Q4 (Local LLM & Multimodal)",
    slotId: "chat.fast",
    bundledByDefault: false,
    downloadOnDemand: true,
    runtimeRequirement: "ollama",
    estimatedSizeMb: 3471,
    minRamGb: 16,
  },
  {
    id: "u2netp",
    role: "VLM",
    displayName: "U²-NetP (Vision Segmentation & Background Removal)",
    slotId: "vision.ocr",
    bundledByDefault: false,
    downloadOnDemand: true,
    runtimeRequirement: "onnxruntime",
    estimatedSizeMb: 5,
    minRamGb: 8,
  },
  {
    id: "qwen3-embedding:0.6b",
    role: "Embedding",
    displayName: "Qwen3-Embedding 0.6B Q8 (Local Vector Index)",
    slotId: "embedding",
    bundledByDefault: false,
    downloadOnDemand: true,
    runtimeRequirement: "ollama",
    estimatedSizeMb: 640,
    minRamGb: 8,
  },
  {
    id: "pp-ocrv5-mobile",
    role: "OCR",
    displayName: "PP-OCRv5 Mobile (Document & Sticky Note OCR)",
    slotId: "vision.ocr",
    bundledByDefault: false,
    downloadOnDemand: true,
    runtimeRequirement: "onnxruntime",
    estimatedSizeMb: 22,
    minRamGb: 8,
  },
  {
    id: "qwen3-asr-0.6b-int8",
    role: "ASR",
    displayName: "Qwen3-ASR 0.6B INT8 (Speech Recognition)",
    slotId: "audio.asr",
    bundledByDefault: false,
    downloadOnDemand: true,
    runtimeRequirement: "sherpa-onnx",
    estimatedSizeMb: 970,
    minRamGb: 8,
  },
  {
    id: "qwen3-tts-0.6b-customvoice",
    role: "TTS",
    displayName: "Qwen3-TTS 0.6B CustomVoice (Voice Synthesis)",
    slotId: "audio.asr",
    bundledByDefault: false,
    downloadOnDemand: true,
    runtimeRequirement: "dedicated-adapter",
    estimatedSizeMb: 881,
    minRamGb: 16,
  },
  {
    id: "flux2-klein-4b",
    role: "Image",
    displayName: "FLUX.2 Klein 4B Q4 (Image Generation)",
    slotId: "image.generate",
    bundledByDefault: false,
    downloadOnDemand: true,
    runtimeRequirement: "dedicated-adapter",
    estimatedSizeMb: 5181,
    minRamGb: 16,
  },
  {
    id: "depth-anything-v2-small",
    role: "3D",
    displayName: "Depth Anything V2 Small (Spatial Depth / 3D)",
    slotId: "vision.ocr",
    bundledByDefault: false,
    downloadOnDemand: true,
    runtimeRequirement: "onnxruntime",
    estimatedSizeMb: 99,
    minRamGb: 16,
  },
] as const;

/**
 * Canonical v0.3.22 8-model ID & legacy/AIDT alias lookup table.
 *
 * Maps every v0.3.22 canonical local ID plus legacy manifest / AIDT engine
 * identifiers (`qwen3.5:9b`, `ollama:qwen3.5:4b`, `qwen3-tts-q5-k`,
 * `sensevoice-small-int8`, `sherpa-sense-voice`, `flux-2-klein-4b`,
 * `forma-3d-engine`, etc.) to its canonical `EightModelCanonicalId`.
 */
export const MODEL_ID_ALIAS_MAP: Readonly<
  Record<string, EightModelCanonicalId>
> = {
  // v0.3.22 canonical 8 local model IDs
  "qwen3.5:4b": "qwen3.5:4b",
  "qwen3-embedding:0.6b": "qwen3-embedding:0.6b",
  "qwen3-asr-0.6b-int8": "qwen3-asr-0.6b-int8",
  "pp-ocrv5-mobile": "pp-ocrv5-mobile",
  u2netp: "u2netp",
  "flux2-klein-4b": "flux2-klein-4b",
  "qwen3-tts-0.6b-customvoice": "qwen3-tts-0.6b-customvoice",
  "depth-anything-v2-small": "depth-anything-v2-small",

  // Legacy / AIDT LLM & Ollama-prefixed aliases
  "qwen3.5:9b": "qwen3.5:4b",
  "qwen3.5:2b": "qwen3.5:4b",
  "qwen3.5:4b-mlx": "qwen3.5:4b",
  "qwen3.5-vl:4b": "qwen3.5:4b",
  "ollama:qwen3.5:4b": "qwen3.5:4b",
  "ollama:qwen3.5:9b": "qwen3.5:4b",
  "ollama://qwen3.5:4b": "qwen3.5:4b",
  "ollama:qwen3-embedding:0.6b": "qwen3-embedding:0.6b",
  "ollama://qwen3-embedding:0.6b": "qwen3-embedding:0.6b",

  // Legacy / AIDT ASR aliases
  "qwen3-asr:0.6b": "qwen3-asr-0.6b-int8",
  "sensevoice-small-int8": "qwen3-asr-0.6b-int8",
  "sherpa-sense-voice": "qwen3-asr-0.6b-int8",

  // Legacy / AIDT TTS aliases
  "qwen3-tts-q5-k": "qwen3-tts-0.6b-customvoice",
  "qwen3-tts:0.6b": "qwen3-tts-0.6b-customvoice",

  // Legacy / AIDT Vision & Image aliases
  "flux-2-klein-4b": "flux2-klein-4b",
  "sam-2.1-tiny": "u2netp",
  "u-2-netp": "u2netp",

  // Legacy / AIDT 3D engine alias
  "forma-3d-engine": "depth-anything-v2-small",
};

const CATALOG_BY_ID: ReadonlyMap<EightModelCanonicalId, EightModelCatalogEntry> =
  new Map(EIGHT_MODEL_CATALOG.map((entry) => [entry.id, entry]));

export function resolveCanonicalEightModelId(
  modelId: string,
): EightModelCanonicalId | undefined {
  const normalized = modelId.trim().toLowerCase();
  if (!normalized) return undefined;
  const direct = MODEL_ID_ALIAS_MAP[normalized];
  if (direct) return direct;

  const withoutScheme = normalized.startsWith("ollama://")
    ? normalized.slice("ollama://".length)
    : normalized.startsWith("ollama:")
      ? normalized.slice("ollama:".length)
      : normalized;
  return MODEL_ID_ALIAS_MAP[withoutScheme];
}

export function getEightModelCatalogEntry(
  modelId: string,
): EightModelCatalogEntry | undefined {
  const canonicalId = resolveCanonicalEightModelId(modelId);
  return canonicalId ? CATALOG_BY_ID.get(canonicalId) : undefined;
}

export interface EightModelReadinessInput {
  readonly modelId: string;
  readonly runtimeInstalled: boolean;
  readonly runtimeRunning?: boolean;
  readonly weightsPresent: boolean;
  readonly weightsVerified: boolean;
  readonly staleCompleteMarker?: boolean;
  readonly weightSizeMatchesExpected?: boolean;
  readonly downloadInProgress?: boolean;
  readonly downloadProgressPct?: number;
  readonly verificationInProgress?: boolean;
  readonly explicitCloudOverride?: {
    readonly policy: ModelRoutingPolicy;
    readonly request: AidtCloudPolicyRequest;
  };
}

export interface EightModelReadinessResolution {
  readonly modelId: EightModelCanonicalId;
  readonly role: EightModelRole;
  readonly state: EightModelReadinessState;
  readonly canExecuteLocally: boolean;
  readonly canExecuteInCloud: boolean;
  readonly bundledByDefault: false;
  readonly simulatedLocalAllowed: false;
  readonly runtimeRequirement: EightModelRuntimeKind;
  readonly reasonCode: string;
  readonly progressPct?: number;
  readonly cloudDecision?: ExecutorCloudDecision;
}

function clampProgress(pct?: number): number {
  if (typeof pct !== "number" || Number.isNaN(pct)) return 0;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

/**
 * Pure thin-client readiness resolver for any of the 8 selected local models
 * (or any mapped legacy/AIDT alias in `MODEL_ID_ALIAS_MAP`).
 *
 * Hard invariants:
 * 1. NEVER marks a model `"ready"` unless `runtimeInstalled === true`,
 *    `runtimeRunning !== false`, `weightsPresent === true`, AND
 *    `weightsVerified === true`.
 * 2. NEVER allows silent cloud fallback; `"explicit-cloud-selected"` is only
 *    reached when `explicitCloudOverride` passes `resolveExecutorCloudDecision`.
 * 3. `bundledByDefault` is always `false` and `simulatedLocalAllowed` is always `false`.
 */
export function resolveEightModelReadiness(
  input: EightModelReadinessInput,
): EightModelReadinessResolution {
  const entry = getEightModelCatalogEntry(input.modelId);
  if (!entry) {
    throw new Error(`Unknown modelId in 8-model catalog: ${input.modelId}`);
  }

  let cloudDecision: ExecutorCloudDecision | undefined;
  if (input.explicitCloudOverride) {
    cloudDecision = resolveExecutorCloudDecision(
      input.explicitCloudOverride.policy,
      input.explicitCloudOverride.request,
    );
    if (cloudDecision.allowed) {
      return {
        modelId: entry.id,
        role: entry.role,
        state: "explicit-cloud-selected",
        canExecuteLocally: false,
        canExecuteInCloud: true,
        bundledByDefault: false,
        simulatedLocalAllowed: false,
        runtimeRequirement: entry.runtimeRequirement,
        reasonCode: cloudDecision.reasonCode,
        cloudDecision,
      };
    }
  }

  const base = {
    modelId: entry.id,
    role: entry.role,
    bundledByDefault: false as const,
    simulatedLocalAllowed: false as const,
    runtimeRequirement: entry.runtimeRequirement,
    canExecuteInCloud: false,
    ...(cloudDecision ? { cloudDecision } : {}),
  };

  if (!input.runtimeInstalled || input.runtimeRunning === false) {
    return {
      ...base,
      state: "runtime-missing",
      canExecuteLocally: false,
      reasonCode:
        cloudDecision?.reasonCode ??
        (!input.runtimeInstalled
          ? "LOCAL_RUNTIME_NOT_INSTALLED"
          : "LOCAL_RUNTIME_NOT_RUNNING"),
    };
  }

  if (input.downloadInProgress === true) {
    return {
      ...base,
      state: "downloading",
      canExecuteLocally: false,
      progressPct: clampProgress(input.downloadProgressPct),
      reasonCode: cloudDecision?.reasonCode ?? "MODEL_WEIGHTS_DOWNLOADING",
    };
  }

  if (
    input.staleCompleteMarker === true ||
    input.weightSizeMatchesExpected === false
  ) {
    return {
      ...base,
      state: "uninstalled",
      canExecuteLocally: false,
      reasonCode: "WEIGHT_INTEGRITY_MISMATCH",
    };
  }

  if (
    input.verificationInProgress === true ||
    (input.weightsPresent && !input.weightsVerified)
  ) {
    return {
      ...base,
      state: "verifying",
      canExecuteLocally: false,
      reasonCode: cloudDecision?.reasonCode ?? "MODEL_WEIGHTS_UNVERIFIED",
    };
  }

  if (!input.weightsPresent) {
    return {
      ...base,
      state: "uninstalled",
      canExecuteLocally: false,
      reasonCode: cloudDecision?.reasonCode ?? "MODEL_WEIGHTS_NOT_INSTALLED",
    };
  }

  return {
    ...base,
    state: "ready",
    canExecuteLocally: true,
    reasonCode: cloudDecision?.reasonCode ?? "LOCAL_MODEL_READY",
  };
}

export function resolveAllEightModelsReadiness(
  probesByModelId: Readonly<
    Record<string, Omit<EightModelReadinessInput, "modelId">>
  >,
): readonly EightModelReadinessResolution[] {
  const aliasedProbes = new Map<
    EightModelCanonicalId,
    Omit<EightModelReadinessInput, "modelId">
  >();
  for (const [rawKey, probe] of Object.entries(probesByModelId)) {
    const canonicalId = resolveCanonicalEightModelId(rawKey);
    if (!canonicalId) continue;
    if (rawKey.trim().toLowerCase() === canonicalId || !aliasedProbes.has(canonicalId)) {
      aliasedProbes.set(canonicalId, probe);
    }
  }

  return EIGHT_MODEL_CATALOG.map((entry) => {
    const probe = aliasedProbes.get(entry.id) ?? {
      runtimeInstalled: false,
      weightsPresent: false,
      weightsVerified: false,
    };
    return resolveEightModelReadiness({
      modelId: entry.id,
      ...probe,
    });
  });
}

export interface EightModelStatusCatalogItem {
  readonly id: string;
  readonly provider?: string;
  readonly installed?: boolean;
  readonly ready?: boolean;
  readonly status?: string;
  readonly percent?: number;
  readonly downloadedBytes?: number;
  readonly completedBytes?: number;
  readonly totalBytes?: number;
  readonly sha256Invalid?: boolean;
  readonly staleCompleteMarker?: boolean;
  readonly error?: string | null;
  readonly errorCode?: string | null;
}

export interface EightModelStatusPullItem {
  readonly status?: string;
  readonly percent?: number;
  readonly downloadedBytes?: number;
  readonly completedBytes?: number;
  readonly totalBytes?: number;
  readonly sha256Invalid?: boolean;
  readonly error?: string | null;
  readonly errorCode?: string | null;
}

export interface EightModelStatusPayloadInput {
  readonly ok?: boolean;
  readonly ollama_running?: boolean;
  readonly ollamaRunning?: boolean;
  readonly models?: readonly string[];
  readonly installed?: readonly string[];
  readonly catalog?: readonly EightModelStatusCatalogItem[];
  readonly pulls?: Readonly<Record<string, EightModelStatusPullItem>>;
}

export type EightModelPayloadItemHealth =
  | "ready"
  | "downloading"
  | "verifying"
  | "missing"
  | "failed";

export interface EightModelPayloadItemReport {
  readonly modelId: EightModelCanonicalId;
  readonly matchedSourceId: string | null;
  readonly role: EightModelRole;
  readonly health: EightModelPayloadItemHealth;
  readonly readiness: EightModelReadinessResolution;
  readonly errorCode?: string;
}

export interface EightModelStatusSummary {
  readonly totalCount: 8;
  readonly readyCount: number;
  readonly summaryLabel: string;
  readonly allReady: boolean;
  readonly readyModelIds: readonly EightModelCanonicalId[];
  readonly missingModelIds: readonly EightModelCanonicalId[];
  readonly failedModelIds: readonly EightModelCanonicalId[];
  readonly items: readonly EightModelPayloadItemReport[];
}

function hasFailureSignal(item: {
  readonly status?: string;
  readonly sha256Invalid?: boolean;
  readonly staleCompleteMarker?: boolean;
  readonly error?: string | null;
  readonly errorCode?: string | null;
}): string | undefined {
  const normStatus = item.status?.trim().toLowerCase();
  if (typeof item.errorCode === "string" && item.errorCode.trim().length > 0) {
    return item.errorCode.trim();
  }
  if (item.sha256Invalid === true) {
    return "SHA256_VERIFICATION_FAILED";
  }
  if (item.staleCompleteMarker === true) {
    return "WEIGHT_INTEGRITY_MISMATCH";
  }
  if (typeof item.error === "string" && item.error.trim().length > 0) {
    return "MODEL_STATUS_ERROR";
  }
  if (normStatus === "error" || normStatus === "failed") {
    return "MODEL_STATUS_ERROR";
  }
  return undefined;
}

function hasTruncatedBytes(item: {
  readonly downloadedBytes?: number;
  readonly completedBytes?: number;
  readonly totalBytes?: number;
}): boolean {
  const actual = item.completedBytes ?? item.downloadedBytes;
  if (
    typeof actual === "number" &&
    Number.isFinite(actual) &&
    typeof item.totalBytes === "number" &&
    Number.isFinite(item.totalBytes) &&
    item.totalBytes > 0
  ) {
    return actual < item.totalBytes;
  }
  return false;
}

function isCatalogItemGenuinelyInstalled(
  item: EightModelStatusCatalogItem,
): boolean {
  if (item.installed === false || item.ready === false) return false;
  if (hasFailureSignal(item) !== undefined) return false;
  if (hasTruncatedBytes(item)) return false;

  const normStatus = item.status?.trim().toLowerCase();
  if (
    normStatus === "idle" ||
    normStatus === "uninstalled" ||
    normStatus === "missing" ||
    normStatus === "not_running" ||
    normStatus === "downloading" ||
    normStatus === "paused" ||
    normStatus === "cancelled" ||
    normStatus === "verifying" ||
    normStatus === "error" ||
    normStatus === "failed"
  ) {
    return false;
  }

  return (
    item.installed === true ||
    item.ready === true ||
    normStatus === "installed" ||
    normStatus === "ready"
  );
}

/**
 * Evaluates a `/_core/models/status` payload against the v0.3.22 8-model
 * catalog (resolving both canonical v0.3.22 IDs and legacy/AIDT aliases).
 *
 * Strictly fail-closed:
 * - Listed-only catalog entries (`{ id }` or `{ id, status: "idle" }` without
 *   explicit `installed: true` / `ready: true` / `status: "installed"`) are
 *   NEVER marked ready (`health: "missing"`).
 * - Ollama models require `ollama_running !== false` (when `models` list is
 *   used without explicit catalog readiness, `ollama_running === true` is required).
 * - Corrupted, truncated, or errored models report `health: "failed"`.
 */
export function evaluateEightModelStatusPayload(
  payload: EightModelStatusPayloadInput | null | undefined,
): EightModelStatusSummary {
  const payloadFailed = payload?.ok === false;
  const explicitOllamaFlag =
    payload?.ollama_running ?? payload?.ollamaRunning;

  const installedSet = new Map<EightModelCanonicalId, string>();
  if (!payloadFailed && Array.isArray(payload?.installed)) {
    for (const rawId of payload.installed) {
      if (typeof rawId !== "string") continue;
      const canonical = resolveCanonicalEightModelId(rawId);
      if (canonical && !installedSet.has(canonical)) {
        installedSet.set(canonical, rawId);
      }
    }
  }

  const ollamaTagSet = new Map<EightModelCanonicalId, string>();
  if (
    !payloadFailed &&
    explicitOllamaFlag === true &&
    Array.isArray(payload?.models)
  ) {
    for (const rawId of payload.models) {
      if (typeof rawId !== "string") continue;
      const canonical = resolveCanonicalEightModelId(rawId);
      if (canonical && !ollamaTagSet.has(canonical)) {
        ollamaTagSet.set(canonical, rawId);
      }
    }
  }

  const catalogCandidates = new Map<
    EightModelCanonicalId,
    EightModelStatusCatalogItem[]
  >();
  if (!payloadFailed && Array.isArray(payload?.catalog)) {
    for (const item of payload.catalog) {
      if (!item || typeof item.id !== "string") continue;
      const canonical = resolveCanonicalEightModelId(item.id);
      if (!canonical) continue;
      const list = catalogCandidates.get(canonical) ?? [];
      list.push(item);
      catalogCandidates.set(canonical, list);
    }
  }

  const pullByCanonical = new Map<
    EightModelCanonicalId,
    { readonly sourceId: string; readonly pull: EightModelStatusPullItem }
  >();
  if (!payloadFailed && payload?.pulls && typeof payload.pulls === "object") {
    for (const [rawKey, pull] of Object.entries(payload.pulls)) {
      if (!pull) continue;
      const canonical = resolveCanonicalEightModelId(rawKey);
      if (!canonical) continue;
      if (
        rawKey.trim().toLowerCase() === canonical ||
        !pullByCanonical.has(canonical)
      ) {
        pullByCanonical.set(canonical, { sourceId: rawKey, pull });
      }
    }
  }

  const items: EightModelPayloadItemReport[] = EIGHT_MODEL_CATALOG.map(
    (entry) => {
      if (!payload || payloadFailed) {
        const readiness = resolveEightModelReadiness({
          modelId: entry.id,
          runtimeInstalled: false,
          weightsPresent: false,
          weightsVerified: false,
        });
        return {
          modelId: entry.id,
          matchedSourceId: null,
          role: entry.role,
          health: payloadFailed ? "failed" : "missing",
          readiness,
          ...(payloadFailed ? { errorCode: "STATUS_PAYLOAD_NOT_OK" } : {}),
        };
      }

      const candidates = catalogCandidates.get(entry.id) ?? [];
      const pullMatch = pullByCanonical.get(entry.id);
      const isOllamaModel = entry.runtimeRequirement === "ollama";
      const runtimeRunning =
        isOllamaModel && explicitOllamaFlag === false ? false : true;

      // Pick best matching catalog candidate: prefer genuinely installed, else failed, else downloading/verifying, else exact canonical ID.
      const installedCandidate = candidates.find(isCatalogItemGenuinelyInstalled);
      const failedCandidate = candidates.find(
        (c) =>
          hasFailureSignal(c) !== undefined ||
          ((c.installed === true || c.status === "installed" || c.status === "completed") &&
            hasTruncatedBytes(c)),
      );
      const activeCandidate =
        installedCandidate ??
        failedCandidate ??
        candidates.find((c) => c.id.trim().toLowerCase() === entry.id) ??
        candidates[0];

      const pullFailure = pullMatch ? hasFailureSignal(pullMatch.pull) : undefined;
      const candidateFailure = activeCandidate
        ? hasFailureSignal(activeCandidate) ??
          ((activeCandidate.installed === true ||
            activeCandidate.status === "installed" ||
            activeCandidate.status === "completed") &&
          hasTruncatedBytes(activeCandidate)
            ? "WEIGHT_INTEGRITY_MISMATCH"
            : undefined)
        : undefined;
      const failureCode = !installedCandidate
        ? candidateFailure ?? pullFailure
        : undefined;

      const pullStatus = pullMatch?.pull.status?.trim().toLowerCase();
      const candidateStatus = activeCandidate?.status?.trim().toLowerCase();

      if (failureCode) {
        const isIntegrityFailure =
          failureCode === "WEIGHT_INTEGRITY_MISMATCH" ||
          activeCandidate?.staleCompleteMarker === true ||
          (activeCandidate !== undefined && hasTruncatedBytes(activeCandidate));
        const readiness = resolveEightModelReadiness({
          modelId: entry.id,
          runtimeInstalled: true,
          runtimeRunning,
          weightsPresent: Boolean(activeCandidate?.installed) || isIntegrityFailure,
          weightsVerified: false,
          staleCompleteMarker: activeCandidate?.staleCompleteMarker,
          weightSizeMatchesExpected: isIntegrityFailure ? false : undefined,
        });
        return {
          modelId: entry.id,
          matchedSourceId:
            activeCandidate?.id ?? pullMatch?.sourceId ?? null,
          role: entry.role,
          health: "failed",
          readiness,
          errorCode: failureCode,
        };
      }

      if (pullStatus === "downloading" || candidateStatus === "downloading") {
        const pct =
          pullMatch?.pull.percent ?? activeCandidate?.percent ?? 0;
        const readiness = resolveEightModelReadiness({
          modelId: entry.id,
          runtimeInstalled: true,
          runtimeRunning,
          weightsPresent: false,
          weightsVerified: false,
          downloadInProgress: true,
          downloadProgressPct: pct,
        });
        return {
          modelId: entry.id,
          matchedSourceId:
            activeCandidate?.id ?? pullMatch?.sourceId ?? null,
          role: entry.role,
          health: "downloading",
          readiness,
        };
      }

      if (pullStatus === "verifying" || candidateStatus === "verifying") {
        const readiness = resolveEightModelReadiness({
          modelId: entry.id,
          runtimeInstalled: true,
          runtimeRunning,
          weightsPresent: true,
          weightsVerified: false,
          verificationInProgress: true,
        });
        return {
          modelId: entry.id,
          matchedSourceId:
            activeCandidate?.id ?? pullMatch?.sourceId ?? null,
          role: entry.role,
          health: "verifying",
          readiness,
        };
      }

      const explicitlyUninstalledInCatalog =
        candidates.length > 0 &&
        !installedCandidate &&
        candidates.every((c) => !isCatalogItemGenuinelyInstalled(c));

      const matchedInstalledId =
        installedCandidate?.id ??
        (!explicitlyUninstalledInCatalog
          ? installedSet.get(entry.id) ??
            (isOllamaModel ? ollamaTagSet.get(entry.id) : undefined)
          : undefined) ??
        null;

      const isInstalledAndVerified = matchedInstalledId !== null;
      const readiness = resolveEightModelReadiness({
        modelId: entry.id,
        runtimeInstalled: true,
        runtimeRunning,
        weightsPresent: isInstalledAndVerified,
        weightsVerified: isInstalledAndVerified,
      });

      return {
        modelId: entry.id,
        matchedSourceId: matchedInstalledId ?? activeCandidate?.id ?? null,
        role: entry.role,
        health: readiness.state === "ready" ? "ready" : "missing",
        readiness,
      };
    },
  );

  const readyModelIds = items
    .filter((item) => item.health === "ready")
    .map((item) => item.modelId);
  const missingModelIds = items
    .filter((item) => item.health === "missing")
    .map((item) => item.modelId);
  const failedModelIds = items
    .filter((item) => item.health === "failed")
    .map((item) => item.modelId);
  const readyCount = readyModelIds.length;

  return {
    totalCount: 8,
    readyCount,
    summaryLabel: `${readyCount}/8`,
    allReady: readyCount === 8,
    readyModelIds,
    missingModelIds,
    failedModelIds,
    items,
  };
}
