"use client";

/**
 * Desktop Local Model Lifecycle Controller, Disk-Space Preflight Warning Parser,
 * and Fail-Closed Model Action / Cloud Selection Policy Guard.
 *
 * Extracted from `apps/web/lib/model-routing-policy.ts` so both modules stay
 * well below the 2,000-line ceiling in `AGENTS.md`, while 100% of symbols
 * remain re-exported from `apps/web/lib/model-routing-policy.ts`.
 */
import {
  AIDT_PRESET_POLICY_LABELS,
  evaluateAidtCloudSelection as contractEvaluateAidtCloudSelection,
  type AidtCloudAuditFlags,
  type AidtCloudAuthorizationBinding,
  type AidtCloudPolicyDecision,
  type AidtCloudPolicyDecisionReason,
  type AidtCloudPolicyRequest,
  type AidtCloudSelectionMode,
  type AidtCloudVisibilityBadge,
  type AidtPresetPolicyLabel,
} from "@repo/contracts/aidt-cloud-policy";
import type {
  ModelPolicyPreset,
  ModelRoutingPolicy,
} from "@repo/contracts/runtime-execution";
import {
  MODEL_CAPABILITY_SLOT_META,
  cancelCoreModelPull,
  createDefaultPolicyForPreset,
  deleteCoreModel,
  fetchCoreModelsStatus,
  fetchCorePullStatus,
  isValidCoreModelId,
  normalizeCoreModelsStatus,
  normalizeCorePullProgress,
  normalizeModelDownloadErrorCode,
  pauseCoreModelPull,
  pullCoreModel,
  toFiniteNonNegativeNumber,
  type CoreModelActionOptions,
  type CoreModelActionReceipt,
  type CoreModelActionResult,
  type CoreModelPullActionResult,
  type CoreModelPullProgress,
  type CoreModelsStatusPayload,
  type ModelDownloadErrorCode,
  type PolicyTransportOptions,
} from "./model-routing-policy";

export {
  AIDT_PRESET_POLICY_LABELS,
  type AidtCloudAuditFlags,
  type AidtCloudAuthorizationBinding,
  type AidtCloudPolicyDecision,
  type AidtCloudPolicyDecisionReason,
  type AidtCloudPolicyRequest,
  type AidtCloudSelectionMode,
  type AidtCloudVisibilityBadge,
  type AidtPresetPolicyLabel,
} from "@repo/contracts/aidt-cloud-policy";

export function evaluateAidtCloudSelection(
  policy: ModelRoutingPolicy,
  request: AidtCloudPolicyRequest,
): AidtCloudPolicyDecision {
  const decision = contractEvaluateAidtCloudSelection(policy, request);
  const slot = policy.slots[request.slotId];
  const localDefault = MODEL_CAPABILITY_SLOT_META[request.slotId].defaultLocalModel;
  if (
    !decision.allowed &&
    slot.target !== "local" &&
    decision.effectiveModelId !== localDefault
  ) {
    return {
      ...decision,
      effectiveModelId: localDefault,
    };
  }
  return decision;
}

export interface DiskSpaceWarningInput {
  readonly errorCode?: ModelDownloadErrorCode | string | null;
  readonly error_code?: ModelDownloadErrorCode | string | null;
  readonly availableDiskBytes?: number | null;
  readonly requiredDiskBytes?: number | null;
  readonly available_disk_bytes?: number | null;
  readonly required_disk_bytes?: number | null;
  readonly error?: string | null;
  readonly message?: string | null;
}

export interface DiskSpaceWarning {
  readonly code: "INSUFFICIENT_DISK_SPACE";
  readonly availableDiskBytes?: number;
  readonly requiredDiskBytes?: number;
  readonly shortfallBytes?: number;
  readonly availableLabel?: string;
  readonly requiredLabel?: string;
  readonly shortfallLabel?: string;
  readonly message: string;
}

function formatDiskBytes(bytes: number): string {
  const safeBytes = Math.max(0, bytes);
  const units = ["B", "KB", "MB", "GB", "TB"] as const;
  let value = safeBytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  if (unitIndex === 0) return `${Math.round(value)} B`;
  const precision = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(precision)} ${units[unitIndex] ?? "TB"}`;
}

export function parseDiskSpaceWarning(
  statusOrError: DiskSpaceWarningInput | null | undefined,
): DiskSpaceWarning | null {
  if (!statusOrError || typeof statusOrError !== "object") {
    return null;
  }

  const errorCode = normalizeModelDownloadErrorCode(
    statusOrError.errorCode ?? statusOrError.error_code,
  );
  const availableDiskBytes = toFiniteNonNegativeNumber(
    statusOrError.availableDiskBytes ?? statusOrError.available_disk_bytes,
  );
  const requiredDiskBytes = toFiniteNonNegativeNumber(
    statusOrError.requiredDiskBytes ?? statusOrError.required_disk_bytes,
  );

  const hasByteShortfall =
    availableDiskBytes !== undefined &&
    requiredDiskBytes !== undefined &&
    availableDiskBytes < requiredDiskBytes;
  const isInsufficientCode = errorCode === "INSUFFICIENT_DISK_SPACE";

  if (!isInsufficientCode && !hasByteShortfall) {
    return null;
  }

  const shortfallBytes =
    availableDiskBytes !== undefined && requiredDiskBytes !== undefined
      ? Math.max(0, requiredDiskBytes - availableDiskBytes)
      : undefined;
  const availableLabel =
    availableDiskBytes !== undefined ? formatDiskBytes(availableDiskBytes) : undefined;
  const requiredLabel =
    requiredDiskBytes !== undefined ? formatDiskBytes(requiredDiskBytes) : undefined;
  const shortfallLabel =
    shortfallBytes !== undefined ? formatDiskBytes(shortfallBytes) : undefined;

  let message: string;
  if (availableLabel && requiredLabel && shortfallLabel) {
    message = `Insufficient disk space: ${availableLabel} available, ${requiredLabel} required (shortfall ${shortfallLabel}).`;
  } else if (
    typeof statusOrError.message === "string" &&
    statusOrError.message.trim().length > 0
  ) {
    message = statusOrError.message.trim();
  } else if (
    typeof statusOrError.error === "string" &&
    statusOrError.error.trim().length > 0
  ) {
    message = statusOrError.error.trim();
  } else {
    message = "Insufficient disk space to download this model.";
  }

  return {
    code: "INSUFFICIENT_DISK_SPACE",
    ...(availableDiskBytes !== undefined ? { availableDiskBytes } : {}),
    ...(requiredDiskBytes !== undefined ? { requiredDiskBytes } : {}),
    ...(shortfallBytes !== undefined ? { shortfallBytes } : {}),
    ...(availableLabel !== undefined ? { availableLabel } : {}),
    ...(requiredLabel !== undefined ? { requiredLabel } : {}),
    ...(shortfallLabel !== undefined ? { shortfallLabel } : {}),
    message,
  };
}

export type LocalModelLifecycleAction = "pull" | "pause" | "cancel" | "delete";

export interface LocalModelActionGuardRequest {
  readonly action: LocalModelLifecycleAction;
  readonly modelId: string;
  readonly isolatedMode?: boolean;
  readonly diskStatus?: DiskSpaceWarningInput | null;
}

export interface CloudModelSelectionGuardRequest extends AidtCloudPolicyRequest {
  readonly action: "select-cloud";
}

export type ModelActionPolicyGuardRequest =
  | LocalModelActionGuardRequest
  | CloudModelSelectionGuardRequest;

export interface ModelActionPolicyGuardDecision {
  readonly allowed: boolean;
  readonly action: LocalModelLifecycleAction | "select-cloud";
  readonly preset: ModelPolicyPreset;
  readonly presetLabel: AidtPresetPolicyLabel;
  readonly errorCode?: ModelDownloadErrorCode;
  readonly reason: string;
  readonly diskSpaceWarning?: DiskSpaceWarning | null;
  readonly cloudDecision?: AidtCloudPolicyDecision;
}

export function evaluateModelActionPolicyGuard(
  policy: ModelRoutingPolicy,
  request: ModelActionPolicyGuardRequest,
): ModelActionPolicyGuardDecision {
  const presetLabel = AIDT_PRESET_POLICY_LABELS[policy.preset];

  if (request.action === "select-cloud") {
    const { action: _action, ...cloudRequest } = request;
    const cloudDecision = evaluateAidtCloudSelection(policy, cloudRequest);
    return {
      allowed: cloudDecision.allowed,
      action: "select-cloud",
      preset: policy.preset,
      presetLabel,
      reason: cloudDecision.reason,
      cloudDecision,
    };
  }

  if (!isValidCoreModelId(request.modelId)) {
    return {
      allowed: false,
      action: request.action,
      preset: policy.preset,
      presetLabel,
      errorCode: "INVALID_MODEL_ID",
      reason: "INVALID_MODEL_ID",
      diskSpaceWarning: null,
    };
  }

  if (request.isolatedMode === true) {
    return {
      allowed: false,
      action: request.action,
      preset: policy.preset,
      presetLabel,
      errorCode: "ISOLATED_MODE_BLOCKED",
      reason: "ISOLATED_MODE_BLOCKED",
      diskSpaceWarning: null,
    };
  }

  if (request.action === "pull") {
    const diskSpaceWarning = parseDiskSpaceWarning(request.diskStatus);
    if (diskSpaceWarning) {
      return {
        allowed: false,
        action: "pull",
        preset: policy.preset,
        presetLabel,
        errorCode: "INSUFFICIENT_DISK_SPACE",
        reason: "INSUFFICIENT_DISK_SPACE",
        diskSpaceWarning,
      };
    }
  }

  return {
    allowed: true,
    action: request.action,
    preset: policy.preset,
    presetLabel,
    reason: "LOCAL_ACTION_ALLOWED",
    diskSpaceWarning: null,
  };
}

export type ModelLifecyclePhase =
  | "idle"
  | "pulling"
  | "paused"
  | "cancelled"
  | "installed"
  | "deleted"
  | "error";

export interface ModelLifecycleControllerError {
  readonly modelId?: string;
  readonly action?: LocalModelLifecycleAction | "refresh";
  readonly errorCode?: ModelDownloadErrorCode;
  readonly message: string;
}

export interface ModelLifecycleControllerState {
  readonly statusPayload: CoreModelsStatusPayload | null;
  readonly pulls: Readonly<Record<string, CoreModelPullProgress>>;
  readonly installedModels: readonly string[];
  readonly modelPhases: Readonly<Record<string, ModelLifecyclePhase>>;
  readonly pendingActions: Readonly<Record<string, LocalModelLifecycleAction>>;
  readonly diskSpaceWarning: DiskSpaceWarning | null;
  readonly lastError: ModelLifecycleControllerError | null;
  readonly lastReceipt: CoreModelActionReceipt | null;
  readonly receiptsByModel: Readonly<Record<string, CoreModelActionReceipt>>;
  readonly lastUpdatedAt: string | null;
}

export interface ModelLifecycleControllerDeps {
  readonly policy?: ModelRoutingPolicy | (() => ModelRoutingPolicy);
  readonly isolatedMode?: boolean | (() => boolean);
  readonly transportOptions?: CoreModelActionOptions;
  readonly initialStatus?: CoreModelsStatusPayload | null;
  readonly fetchStatus?: (
    options?: PolicyTransportOptions,
  ) => Promise<CoreModelsStatusPayload | null>;
  readonly fetchPullStatus?: (
    options?: PolicyTransportOptions,
  ) => Promise<Record<string, CoreModelPullProgress>>;
  readonly pullModel?: (
    modelId: string,
    options?: PolicyTransportOptions,
  ) => Promise<CoreModelPullActionResult>;
  readonly pausePull?: (
    modelId: string,
    options?: PolicyTransportOptions,
  ) => Promise<CoreModelPullActionResult>;
  readonly cancelPull?: (
    modelId: string,
    options?: CoreModelActionOptions,
  ) => Promise<CoreModelActionResult>;
  readonly deleteModel?: (
    modelId: string,
    options?: CoreModelActionOptions,
  ) => Promise<CoreModelActionResult>;
}

export interface ModelLifecycleController {
  getState(): ModelLifecycleControllerState;
  getModelPhase(modelId: string): ModelLifecyclePhase;
  readonly diskSpaceWarning: DiskSpaceWarning | null;
  subscribe(listener: (state: ModelLifecycleControllerState) => void): () => void;
  refreshStatus(): Promise<CoreModelsStatusPayload | null>;
  startPull(modelId: string): Promise<CoreModelPullActionResult>;
  pausePull(modelId: string): Promise<CoreModelPullActionResult>;
  cancelPull(modelId: string): Promise<CoreModelActionResult>;
  deleteModel(modelId: string): Promise<CoreModelActionResult>;
}

function deriveInstalledModelsFromStatus(
  status: CoreModelsStatusPayload | null | undefined,
): string[] {
  if (!status) return [];
  const seen = new Set<string>();
  const add = (id: unknown) => {
    if (typeof id === "string" && id.trim().length > 0) {
      seen.add(id.trim());
    }
  };
  for (const id of status.installed ?? []) add(id);
  for (const id of status.models ?? []) add(id);
  for (const entry of status.catalog ?? []) {
    if (entry.installed || entry.ready) add(entry.id);
  }
  return Array.from(seen);
}

function mapPullStatusToLifecyclePhase(
  status: CoreModelPullProgress["status"],
): ModelLifecyclePhase {
  switch (status) {
    case "downloading":
      return "pulling";
    case "paused":
      return "paused";
    case "cancelled":
      return "cancelled";
    case "completed":
    case "installed":
      return "installed";
    case "error":
      return "error";
    default:
      return "idle";
  }
}

function deriveDiskSpaceWarningFromSnapshot(
  status: CoreModelsStatusPayload | null | undefined,
  pulls: Readonly<Record<string, CoreModelPullProgress>>,
): DiskSpaceWarning | null {
  const topLevel = parseDiskSpaceWarning(status);
  if (topLevel) return topLevel;

  for (const entry of status?.catalog ?? []) {
    const entryWarning = parseDiskSpaceWarning(entry);
    if (entryWarning) return entryWarning;
  }

  for (const pull of Object.values(pulls)) {
    const pullWarning = parseDiskSpaceWarning(pull);
    if (pullWarning) return pullWarning;
  }

  return null;
}

function buildPhasesFromSnapshot(
  installedModels: readonly string[],
  pulls: Readonly<Record<string, CoreModelPullProgress>>,
): Record<string, ModelLifecyclePhase> {
  const phases: Record<string, ModelLifecyclePhase> = {};
  for (const modelId of installedModels) {
    phases[modelId] = "installed";
  }
  for (const [key, pull] of Object.entries(pulls)) {
    const modelId = pull.model.trim() || key.trim();
    if (!modelId) continue;
    const pullPhase = mapPullStatusToLifecyclePhase(pull.status);
    if (pullPhase !== "idle" || !(modelId in phases)) {
      phases[modelId] = pullPhase;
    }
  }
  return phases;
}

export function createModelLifecycleController(
  deps: ModelLifecycleControllerDeps = {},
): ModelLifecycleController {
  const fetchStatusImpl = deps.fetchStatus ?? fetchCoreModelsStatus;
  const fetchPullStatusImpl = deps.fetchPullStatus ?? fetchCorePullStatus;
  const pullModelImpl = deps.pullModel ?? pullCoreModel;
  const pausePullImpl = deps.pausePull ?? pauseCoreModelPull;
  const cancelPullImpl = deps.cancelPull ?? cancelCoreModelPull;
  const deleteModelImpl = deps.deleteModel ?? deleteCoreModel;
  const transportOptions = deps.transportOptions ?? {};

  const resolvePolicy = (): ModelRoutingPolicy => {
    if (typeof deps.policy === "function") return deps.policy();
    return deps.policy ?? createDefaultPolicyForPreset("local-only");
  };

  const resolveIsolatedMode = (): boolean => {
    if (typeof deps.isolatedMode === "function") return deps.isolatedMode();
    return deps.isolatedMode === true;
  };

  const initialStatus = deps.initialStatus
    ? normalizeCoreModelsStatus(deps.initialStatus)
    : null;
  const initialPulls: Record<string, CoreModelPullProgress> = initialStatus?.pulls
    ? { ...initialStatus.pulls }
    : {};
  const initialInstalled = deriveInstalledModelsFromStatus(initialStatus);

  let state: ModelLifecycleControllerState = {
    statusPayload: initialStatus,
    pulls: initialPulls,
    installedModels: initialInstalled,
    modelPhases: buildPhasesFromSnapshot(initialInstalled, initialPulls),
    pendingActions: {},
    diskSpaceWarning: deriveDiskSpaceWarningFromSnapshot(initialStatus, initialPulls),
    lastError: null,
    lastReceipt: null,
    receiptsByModel: {},
    lastUpdatedAt: initialStatus ? new Date().toISOString() : null,
  };

  const listeners = new Set<(next: ModelLifecycleControllerState) => void>();

  const setState = (next: ModelLifecycleControllerState) => {
    state = next;
    for (const listener of listeners) {
      listener(state);
    }
  };

  const setPendingAction = (
    modelId: string,
    action: LocalModelLifecycleAction | null,
  ) => {
    const nextPending = { ...state.pendingActions };
    if (action === null) {
      delete nextPending[modelId];
    } else {
      nextPending[modelId] = action;
    }
    setState({ ...state, pendingActions: nextPending });
  };

  const failPending = (
    modelId: string,
    action: LocalModelLifecycleAction,
    errorCode: ModelDownloadErrorCode | undefined,
    message: string,
    extra: Partial<ModelLifecycleControllerState> = {},
  ) => {
    const nextPending = { ...state.pendingActions };
    delete nextPending[modelId];
    setState({
      ...state,
      ...extra,
      pendingActions: nextPending,
      lastError: { modelId, action, errorCode, message },
    });
  };

  const updatePullAndPhase = (
    modelId: string,
    pullStatus: CoreModelPullProgress["status"],
    phase: ModelLifecyclePhase,
    extra: Partial<ModelLifecycleControllerState> = {},
  ) => {
    const nextPending = { ...state.pendingActions };
    delete nextPending[modelId];
    const existingPull = state.pulls[modelId];
    setState({
      ...state,
      ...extra,
      pulls: {
        ...state.pulls,
        [modelId]: normalizeCorePullProgress(
          { ...(existingPull ?? {}), model: modelId, status: pullStatus, error: null },
          modelId,
        ),
      },
      modelPhases: { ...state.modelPhases, [modelId]: phase },
      pendingActions: nextPending,
      lastError: null,
      lastUpdatedAt: new Date().toISOString(),
    });
  };

  const failActionFromResult = (
    modelId: string,
    action: LocalModelLifecycleAction,
    res: {
      readonly status?: number;
      readonly errorCode?: ModelDownloadErrorCode;
      readonly error?: string;
      readonly availableDiskBytes?: number;
      readonly requiredDiskBytes?: number;
      readonly diskSpaceWarning?: DiskSpaceWarning | null;
    },
    fallbackMessage: string,
  ) => {
    const errorCode = normalizeModelDownloadErrorCode(res.errorCode) ?? "UNKNOWN_ERROR";
    const diskSpaceWarning = res.diskSpaceWarning ?? parseDiskSpaceWarning({ ...res, errorCode });
    const message = res.error ?? diskSpaceWarning?.message ?? fallbackMessage;
    failPending(modelId, action, errorCode, message, diskSpaceWarning ? { diskSpaceWarning } : {});
    return { errorCode, message, diskSpaceWarning };
  };

  return {
    getState(): ModelLifecycleControllerState {
      return state;
    },

    getModelPhase(modelId: string): ModelLifecyclePhase {
      const trimmed = modelId.trim();
      return trimmed ? (state.modelPhases[trimmed] ?? "idle") : "idle";
    },

    get diskSpaceWarning(): DiskSpaceWarning | null {
      return state.diskSpaceWarning;
    },

    subscribe(listener: (next: ModelLifecycleControllerState) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async refreshStatus(): Promise<CoreModelsStatusPayload | null> {
      const [statusPayload, livePulls] = await Promise.all([
        fetchStatusImpl(transportOptions),
        fetchPullStatusImpl(transportOptions),
      ]);

      const mergedPulls: Record<string, CoreModelPullProgress> = {
        ...(statusPayload?.pulls ?? {}),
        ...livePulls,
      };
      const installedModels = statusPayload
        ? deriveInstalledModelsFromStatus(statusPayload)
        : state.installedModels;
      const modelPhases = buildPhasesFromSnapshot(installedModels, mergedPulls);
      const diskSpaceWarning = deriveDiskSpaceWarningFromSnapshot(
        statusPayload ?? state.statusPayload,
        mergedPulls,
      );

      setState({
        ...state,
        statusPayload: statusPayload ?? state.statusPayload,
        pulls: mergedPulls,
        installedModels,
        modelPhases,
        diskSpaceWarning,
        lastError: statusPayload
          ? null
          : {
              action: "refresh",
              errorCode: "NETWORK_ERROR",
              message: "Unable to refresh core models status",
            },
        lastUpdatedAt: new Date().toISOString(),
      });

      return statusPayload;
    },

    async startPull(modelId: string): Promise<CoreModelPullActionResult> {
      const trimmed = modelId.trim();
      const guard = evaluateModelActionPolicyGuard(resolvePolicy(), {
        action: "pull",
        modelId,
        isolatedMode: resolveIsolatedMode(),
        diskStatus: state.diskSpaceWarning ?? state.statusPayload,
      });

      if (!guard.allowed) {
        const message = guard.diskSpaceWarning?.message ?? guard.reason;
        failPending(trimmed || modelId, "pull", guard.errorCode, message, {
          diskSpaceWarning: guard.diskSpaceWarning ?? state.diskSpaceWarning,
        });
        return {
          ok: false,
          status:
            guard.errorCode === "ISOLATED_MODE_BLOCKED"
              ? 403
              : guard.errorCode === "INSUFFICIENT_DISK_SPACE"
                ? 507
                : 400,
          errorCode: guard.errorCode,
          error: message,
          diskSpaceWarning: guard.diskSpaceWarning ?? null,
        };
      }

      setPendingAction(trimmed, "pull");
      try {
        const res = await pullModelImpl(trimmed, transportOptions);
        if (!res.ok) {
          const { errorCode, message, diskSpaceWarning } = failActionFromResult(
            trimmed,
            "pull",
            res,
            "Failed to start model pull",
          );
          return {
            ok: false,
            ...(res.status !== undefined ? { status: res.status } : {}),
            errorCode,
            error: message,
            ...(res.availableDiskBytes !== undefined
              ? { availableDiskBytes: res.availableDiskBytes }
              : {}),
            ...(res.requiredDiskBytes !== undefined
              ? { requiredDiskBytes: res.requiredDiskBytes }
              : {}),
            diskSpaceWarning: diskSpaceWarning ?? null,
          };
        }
        updatePullAndPhase(trimmed, "downloading", "pulling", {
          ...(res.diskSpaceWarning ? { diskSpaceWarning: res.diskSpaceWarning } : {}),
        });
        return {
          ok: true,
          ...(res.status !== undefined ? { status: res.status } : {}),
          ...(res.diskSpaceWarning ? { diskSpaceWarning: res.diskSpaceWarning } : {}),
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : "CORE_UNAVAILABLE";
        failPending(trimmed, "pull", "NETWORK_ERROR", message);
        return { ok: false, status: 0, errorCode: "NETWORK_ERROR", error: message };
      }
    },

    async pausePull(modelId: string): Promise<CoreModelPullActionResult> {
      const trimmed = modelId.trim();
      const guard = evaluateModelActionPolicyGuard(resolvePolicy(), {
        action: "pause",
        modelId,
        isolatedMode: resolveIsolatedMode(),
      });

      if (!guard.allowed) {
        failPending(trimmed || modelId, "pause", guard.errorCode, guard.reason);
        return {
          ok: false,
          status: guard.errorCode === "ISOLATED_MODE_BLOCKED" ? 403 : 400,
          errorCode: guard.errorCode,
          error: guard.reason,
        };
      }

      setPendingAction(trimmed, "pause");
      try {
        const res = await pausePullImpl(trimmed, transportOptions);
        if (!res.ok) {
          const { errorCode, message, diskSpaceWarning } = failActionFromResult(
            trimmed,
            "pause",
            res,
            "Failed to pause model pull",
          );
          return {
            ok: false,
            ...(res.status !== undefined ? { status: res.status } : {}),
            errorCode,
            error: message,
            ...(res.availableDiskBytes !== undefined
              ? { availableDiskBytes: res.availableDiskBytes }
              : {}),
            ...(res.requiredDiskBytes !== undefined
              ? { requiredDiskBytes: res.requiredDiskBytes }
              : {}),
            ...(diskSpaceWarning ? { diskSpaceWarning } : {}),
          };
        }
        updatePullAndPhase(trimmed, "paused", "paused", {
          ...(res.diskSpaceWarning ? { diskSpaceWarning: res.diskSpaceWarning } : {}),
        });
        return {
          ok: true,
          ...(res.status !== undefined ? { status: res.status } : {}),
          ...(res.diskSpaceWarning ? { diskSpaceWarning: res.diskSpaceWarning } : {}),
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : "CORE_UNAVAILABLE";
        failPending(trimmed, "pause", "NETWORK_ERROR", message);
        return { ok: false, status: 0, errorCode: "NETWORK_ERROR", error: message };
      }
    },

    async cancelPull(modelId: string): Promise<CoreModelActionResult> {
      const trimmed = modelId.trim();
      const guard = evaluateModelActionPolicyGuard(resolvePolicy(), {
        action: "cancel",
        modelId,
        isolatedMode: resolveIsolatedMode(),
      });

      if (!guard.allowed) {
        failPending(trimmed || modelId, "cancel", guard.errorCode, guard.reason);
        return {
          ok: false,
          status: guard.errorCode === "ISOLATED_MODE_BLOCKED" ? 403 : 400,
          errorCode: guard.errorCode,
          error: guard.reason,
        };
      }

      setPendingAction(trimmed, "cancel");
      try {
        const res = await cancelPullImpl(trimmed, transportOptions);
        const receipt = res.receipt;
        const hasValidReceipt =
          res.ok === true &&
          receipt !== undefined &&
          receipt.modelId === trimmed &&
          (receipt.status === "cancelled" || receipt.status === "not_running");

        if (!hasValidReceipt) {
          const baseFail: CoreModelActionResult = res.ok
            ? {
                ok: false,
                status: res.status,
                errorCode: "INVALID_RECEIPT",
                error: "Cancel action returned ok without a valid receipt",
              }
            : res;
          const { errorCode, message, diskSpaceWarning } = failActionFromResult(
            trimmed,
            "cancel",
            baseFail,
            "Cancel failed",
          );
          return {
            ...baseFail,
            errorCode,
            error: message,
            ...(diskSpaceWarning ? { diskSpaceWarning } : {}),
          };
        }

        if (receipt.status === "not_running") {
          const nextPending = { ...state.pendingActions };
          delete nextPending[trimmed];
          const currentPhase = state.modelPhases[trimmed];
          const nextPhase: ModelLifecyclePhase =
            currentPhase === "installed" || currentPhase === "deleted"
              ? currentPhase
              : "idle";
          setState({
            ...state,
            modelPhases: { ...state.modelPhases, [trimmed]: nextPhase },
            pendingActions: nextPending,
            lastError: null,
            lastReceipt: receipt,
            receiptsByModel: { ...state.receiptsByModel, [trimmed]: receipt },
            lastUpdatedAt: new Date().toISOString(),
          });
          return res;
        }

        updatePullAndPhase(trimmed, "cancelled", "cancelled", {
          lastReceipt: receipt,
          receiptsByModel: { ...state.receiptsByModel, [trimmed]: receipt },
        });
        return res;
      } catch (err) {
        const message = err instanceof Error ? err.message : "CORE_UNAVAILABLE";
        failPending(trimmed, "cancel", "NETWORK_ERROR", message);
        return { ok: false, status: 0, errorCode: "NETWORK_ERROR", error: message };
      }
    },

    async deleteModel(modelId: string): Promise<CoreModelActionResult> {
      const trimmed = modelId.trim();
      const guard = evaluateModelActionPolicyGuard(resolvePolicy(), {
        action: "delete",
        modelId,
        isolatedMode: resolveIsolatedMode(),
      });

      if (!guard.allowed) {
        failPending(trimmed || modelId, "delete", guard.errorCode, guard.reason);
        return {
          ok: false,
          status: guard.errorCode === "ISOLATED_MODE_BLOCKED" ? 403 : 400,
          errorCode: guard.errorCode,
          error: guard.reason,
        };
      }

      setPendingAction(trimmed, "delete");
      try {
        const res = await deleteModelImpl(trimmed, transportOptions);
        const receipt = res.receipt;
        const hasValidReceipt =
          res.ok === true &&
          receipt !== undefined &&
          receipt.modelId === trimmed &&
          receipt.status === "deleted";

        if (!hasValidReceipt) {
          const baseFail: CoreModelActionResult = res.ok
            ? {
                ok: false,
                status: res.status,
                errorCode: "INVALID_RECEIPT",
                error: "Delete action returned ok without a valid receipt",
              }
            : res;
          const { errorCode, message, diskSpaceWarning } = failActionFromResult(
            trimmed,
            "delete",
            baseFail,
            "Delete failed",
          );
          return {
            ...baseFail,
            errorCode,
            error: message,
            ...(diskSpaceWarning ? { diskSpaceWarning } : {}),
          };
        }

        const nextPending = { ...state.pendingActions };
        delete nextPending[trimmed];
        const nextPulls = { ...state.pulls };
        delete nextPulls[trimmed];
        setState({
          ...state,
          installedModels: state.installedModels.filter((id) => id !== trimmed),
          pulls: nextPulls,
          modelPhases: { ...state.modelPhases, [trimmed]: "deleted" },
          pendingActions: nextPending,
          lastError: null,
          lastReceipt: receipt,
          receiptsByModel: { ...state.receiptsByModel, [trimmed]: receipt },
          lastUpdatedAt: new Date().toISOString(),
        });
        return res;
      } catch (err) {
        const message = err instanceof Error ? err.message : "CORE_UNAVAILABLE";
        failPending(trimmed, "delete", "NETWORK_ERROR", message);
        return { ok: false, status: 0, errorCode: "NETWORK_ERROR", error: message };
      }
    },
  };
}
