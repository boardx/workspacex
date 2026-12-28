"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, ExternalLink, X } from "lucide-react";
import type {
  AidtCloudAuthorizationBinding,
  AidtCloudVisibilityBadge,
} from "@repo/contracts/aidt-cloud-policy";
import type { ClaimLocalBundleResponseValue, SyncedAidtWorkshopRecord } from "@repo/contracts/local-sync";
import {
  createDefaultPolicyForPreset,
  ModelRoutingPolicySchema,
  type ModelRoutingPolicy,
} from "@repo/contracts/runtime-execution";
import { Button } from "@/components/ui/button";
import { ModelRoutingPolicyPanel } from "@/components/shell/model-routing-policy-panel";
import { AidtDictationBridge } from "./aidt-dictation-bridge";
import { AidtDesktopSync } from "./aidt-desktop-sync";
import { listenForManagedAidtRequests } from "../lib/aidt-managed-model";
import { listenForAidtOrgMembers } from "../lib/aidt-org-members";
import { useOptionalSession } from "@/components/session/session-provider";
import { isLocalOrg } from "@/lib/identity";
import { apiBaseUrl } from "@/lib/api-client";
import { useI18n } from "@/lib/i18n/provider";
import {
  MODEL_POLICY_PRESETS,
  readCachedModelRoutingPolicy,
  resolveSlotPolicy,
  subscribeModelPolicyChange,
} from "@/lib/model-routing-policy";
import {
  AidtCloudModelSelector,
  type AidtCloudModelOption,
  type AidtCloudSelectionConfirmation,
} from "@/features/aidt/components/aidt-cloud-model-selector";
import {
  AidtOfflineStagingStore,
  BrowserLocalStorageAidtStagingAdapter,
  type AidtSyncAuthorization,
  type StagedAidtDelta,
} from "@/features/aidt/lib/aidt-offline-staging";
import {
  createHttpAidtCloudSyncTransport,
  hydrateLocalWorkshopFromCloud,
  pullCloudAidtWorkshopsToLocal,
  syncLocalAidtWorkshopsToCloud,
} from "@/features/aidt/lib/aidt-studio-cloud-sync";
import { AidtCloudSyncReconciler } from "@/features/aidt/lib/aidt-sync-conflict-resolver";
import { listenForGroupWorkshop, type AidtGroupScope } from "../lib/aidt-group-bridge";
import { aidtHref } from "../lib/project-aidt";

const STUDIO_VIEWS = [
  { id: "workshop", labelZh: "工作坊", labelEn: "Workshop" },
  { id: "academy", labelZh: "设计思维学院", labelEn: "DT Academy" },
] as const;

export const DEFAULT_AIDT_CLOUD_MODELS: readonly AidtCloudModelOption[] = [
  { id: "qwen-max", label: "Qwen Max", provider: "Alibaba Cloud" },
  { id: "qwen4-max", label: "Qwen4 Max (Flagship)", provider: "Alibaba Cloud" },
  { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro", provider: "DeepSeek" },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5", provider: "Anthropic" },
  { id: "gpt-6.3-astra", label: "GPT-6.3 Astra", provider: "OpenAI" },
  { id: "gemini-4-carbon", label: "Gemini 4 Carbon", provider: "Google" },
] as const;

const OFFLINE_RECOVERY_MARKER_ID = "__aidt_offline_recovery_marker__";
const OFFLINE_RECOVERY_MARKER_SHA256 = "0".repeat(64);

type CloudSyncPhase = "idle" | "syncing" | "synced" | "conflict" | "offline-staged" | "auth-expired";

interface CloudSyncState {
  readonly phase: CloudSyncPhase;
  readonly syncedCount: number;
  readonly conflictCount: number;
}

type PendingAidtConflict = ClaimLocalBundleResponseValue["conflicts"][number] & {
  readonly serverRevision?: number;
};

export interface AidtStudioFrameProps {
  readonly localDirectory?: {
    readonly orgId: string;
    readonly projectId?: string;
    readonly onListChange?: (visible: boolean) => void;
    readonly onImportPrevious?: () => void;
  };
  readonly groupScope?: AidtGroupScope;
  readonly start?: string;
  readonly initialView?: string | null;
  readonly availableCloudModels?: readonly AidtCloudModelOption[];
  readonly authorizationBinding?: AidtCloudAuthorizationBinding;
  readonly hasLocalAttachment?: boolean;
  readonly isSensitiveDoc?: boolean;
}

export function resolveAidtStudioUrl(
  view?: string | null,
  overrideUrl?: string | null,
  lang?: "zh" | "en" | null,
): string {
  const base = overrideUrl?.trim() || "/_aidt/index.html";
  const params: string[] = [];
  const trimmedView = view?.trim();
  if (trimmedView) params.push(`view=${encodeURIComponent(trimmedView)}`);
  if (lang === "en") params.push("lang=en");
  if (params.length === 0) return base;
  const separator = base.includes("?") ? "&" : "?";
  return `${base}${separator}${params.join("&")}`;
}

function isAuthExpiredSyncError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /\bHTTP\s*(401|403)\b/i.test(message) || /\b(Unauthorized|Forbidden)\b/i.test(message);
}

function extractRevisionFromReason(reason: string): number | undefined {
  const match = /current revision\s+(\d+)/i.exec(reason) ?? /revision\s+(\d+)/i.exec(reason);
  if (!match?.[1]) return undefined;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : undefined;
}

function indexCloudWorkshopsById(
  workshops: readonly SyncedAidtWorkshopRecord[],
): Map<string, SyncedAidtWorkshopRecord> {
  const byId = new Map<string, SyncedAidtWorkshopRecord>();
  for (const workshop of workshops) {
    const prev = byId.get(workshop.workshopId);
    if (!prev || workshop.revision >= prev.revision) {
      byId.set(workshop.workshopId, workshop);
    }
  }
  return byId;
}

function safeListPendingDeltas(
  stagingStore: AidtOfflineStagingStore,
  syncAuth: AidtSyncAuthorization | null,
): readonly StagedAidtDelta[] {
  if (!syncAuth) return [];
  try {
    return stagingStore.listPendingDeltas(syncAuth);
  } catch {
    return [];
  }
}

function stageOfflineRecoveryMarker(
  stagingStore: AidtOfflineStagingStore,
  syncAuth: AidtSyncAuthorization | null,
): void {
  if (!syncAuth) return;
  try {
    const nowIso = new Date().toISOString();
    stagingStore.enqueueDelta(syncAuth, {
      workshopId: OFFLINE_RECOVERY_MARKER_ID,
      baseCloudRevision: null,
      consentGranted: true,
      payload: {
        workshopId: OFFLINE_RECOVERY_MARKER_ID,
        title: "AIDT Offline Recovery Marker",
        teamName: "",
        members: "",
        updatedAt: nowIso,
        steps: [],
        artifacts: {},
        report: null,
        baseRevision: null,
        contentSha256: OFFLINE_RECOVERY_MARKER_SHA256,
      },
    });
  } catch {
    // Fail-safe: syncPhase still transitions to "offline-staged" even if storage is unavailable.
  }
}

function formatVisibilityBadgeEn(
  badge: AidtCloudVisibilityBadge,
  fallbackLabel: string,
): string {
  switch (badge) {
    case "local-default":
      return "Local Default (Zero Outbound)";
    case "blocked-fail-closed":
      return "Blocked (Fail-Closed)";
    case "explicit-cloud-overriding-preset-a":
      return "Explicit Cloud (Preset A Override)";
    case "explicit-cloud-authorized":
      return "Explicit Cloud (Authorized)";
    case "explicit-private-authorized":
      return "Explicit Private Cloud (Authorized)";
    default:
      return fallbackLabel;
  }
}

function resolveIframeTargetOrigin(): string {
  if (typeof window === "undefined") return "*";
  const origin = window.location?.origin ?? "";
  if (/^https?:\/\//i.test(origin)) return origin;
  if (!origin || origin === "null") return "*";
  return origin;
}

export function formatWsxModelPolicySync(
  policy: ModelRoutingPolicy,
  isEn: boolean,
): {
  readonly type: "wsx:model-policy-sync";
  readonly preset: string;
  readonly label: string;
  readonly model: string;
} {
  const presetMeta = MODEL_POLICY_PRESETS.find((p) => p.id === policy.preset);
  const presetCode = presetMeta?.code ?? "A";
  const resolved = resolveSlotPolicy({ policy, slotId: "chat.reasoning" });
  const model =
    resolved.target === "local"
      ? resolved.modelId || "qwen3.5:4b"
      : policy.byok.enabled && policy.byok.model?.trim()
        ? policy.byok.model.trim()
        : resolved.modelId || (isEn ? "WorkspaceX Cloud" : "WorkspaceX 云端");
  return {
    type: "wsx:model-policy-sync",
    preset: policy.preset,
    label: presetCode,
    model,
  };
}

export function AidtStudioFrame({
  localDirectory,
  groupScope,
  start,
  initialView,
  availableCloudModels: providedModels,
  authorizationBinding,
  hasLocalAttachment = false,
  isSensitiveDoc = false,
}: AidtStudioFrameProps) {
  const { t, locale, setLocale } = useI18n();
  const isEn = locale === "en";
  const initialLangRef = React.useRef<"zh" | "en">(isEn ? "en" : "zh");
  const prevLocaleRef = React.useRef(locale);

  const searchParams = useSearchParams();
  const requestedView = searchParams?.get("view") ?? initialView ?? null;
  const routeView = localDirectory && (localDirectory.projectId || (requestedView !== "academy" && requestedView !== "models"))
    ? "workshop" : requestedView;
  const [selectedView, setSelectedView] = React.useState<string | null>(routeView);
  const sessionCtx = useOptionalSession();
  const [groupFailure, setGroupFailure] = React.useState<number | null>(null);
  const { projectId, groupId } = groupScope ?? {};
  const isAuthStatus = sessionCtx?.status === "authenticated";
  const rawSessionToken = isAuthStatus ? sessionCtx.session?.sessionToken?.trim() || null : null;
  const isGuestSession = rawSessionToken === "guest-local-offline";
  const sessionToken = isGuestSession ? null : rawSessionToken;
  const orgId = isAuthStatus && !isGuestSession ? sessionCtx.session?.currentOrgId?.trim() || null : null;
  const sessionUserId = isAuthStatus && !isGuestSession ? sessionCtx.session?.userId?.trim() || null : null;
  const actorUserId = sessionUserId ?? "local-guest";
  const isAuthenticated = Boolean(sessionToken && orgId);
  // The desktop engine also lists pre-login and other local-only workshops.
  // Never auto-claim that directory on sign-in or network recovery.
  const autoSync = !localDirectory && !groupId && isAuthenticated && process.env.NEXT_PUBLIC_EDITION !== "local";

  const managedDesktop = isAuthenticated && process.env.NEXT_PUBLIC_EDITION === "local" &&
    typeof window !== "undefined" && ["127.0.0.1", "localhost"].includes(window.location.hostname);
  const hasGroupEngine = Boolean(groupScope?.hasGroupEngine || managedDesktop);
  const webGroup = Boolean(groupId && !hasGroupEngine);
  const availableCloudModels = React.useMemo<readonly AidtCloudModelOption[]>(() => {
    const managed = { id: "workspacex-cloud", label: isEn ? "Organization model" : "组织托管云模型", provider: "WorkspaceX" };
    if (webGroup) return [managed];
    return providedModels ?? (managedDesktop ? [managed, ...DEFAULT_AIDT_CLOUD_MODELS] : DEFAULT_AIDT_CLOUD_MODELS);
  }, [providedModels, managedDesktop, webGroup, isEn]);

  const stagingStore = React.useMemo(
    () => new AidtOfflineStagingStore({ adapter: new BrowserLocalStorageAidtStagingAdapter() }),
    [],
  );

  const syncAuth: AidtSyncAuthorization | null = React.useMemo(() => {
    if (groupId || !sessionToken || !orgId || !sessionUserId) return null;
    return { tenantId: orgId, userId: sessionUserId, syncAuthorized: true, sessionToken };
  }, [sessionToken, orgId, sessionUserId, groupId]);

  const [syncState, setSyncState] = React.useState<CloudSyncState>({
    phase: "idle",
    syncedCount: 0,
    conflictCount: 0,
  });
  const syncPhaseRef = React.useRef<CloudSyncPhase>("idle");
  syncPhaseRef.current = syncState.phase;

  const [pendingConflicts, setPendingConflicts] = React.useState<readonly PendingAidtConflict[]>([]);
  const [cloudWorkshopsById, setCloudWorkshopsById] = React.useState<
    ReadonlyMap<string, SyncedAidtWorkshopRecord>
  >(() => new Map());
  const [resolvingConflict, setResolvingConflict] = React.useState(false);

  const knownRevisionsRef = React.useRef<Map<string, number>>(new Map());
  const activeRunIdRef = React.useRef(0);
  const iframeRef = React.useRef<HTMLIFrameElement | null>(null);

  // Model routing policy defaults strictly to Preset A ("local-only", zero silent cloud fallback).
  const [modelPanelOpen, setModelPanelOpen] = React.useState(false);
  const [wsxModelManagerOpen, setWsxModelManagerOpen] = React.useState(false);
  const [wsxModelPolicy, setWsxModelPolicy] = React.useState<ModelRoutingPolicy>(() =>
    readCachedModelRoutingPolicy(),
  );
  const [routingPolicy, setRoutingPolicy] = React.useState<ModelRoutingPolicy>(() =>
    createDefaultPolicyForPreset("local-only"),
  );
  const [policyLoaded, setPolicyLoaded] = React.useState(false);
  const [selectedCloudModelId, setSelectedCloudModelId] = React.useState<string>(
    () => availableCloudModels[0]?.id ?? "qwen-max",
  );
  const [confirmedSelection, setActiveCloudConfirmation] =
    React.useState<AidtCloudSelectionConfirmation | null>(null);

  // The project never inherits another group member's model permission.
  const selectionPolicy = groupId ? wsxModelPolicy : routingPolicy;
  const groupLocalOnly = !!groupId && selectionPolicy.preset === "local-only";
  const activeCloudConfirmation = groupLocalOnly ? null : confirmedSelection;
  React.useEffect(() => {
    if (groupId) setActiveCloudConfirmation(null);
  }, [groupId, selectionPolicy.preset]);

  React.useEffect(() => {
    setWsxModelPolicy(readCachedModelRoutingPolicy());
    return subscribeModelPolicyChange(setWsxModelPolicy);
  }, []);

  React.useEffect(() => {
    setSelectedView(routeView);
  }, [routeView]);

  React.useEffect(() => {
    knownRevisionsRef.current = new Map();
    setPendingConflicts([]);
    setCloudWorkshopsById(new Map());
    setActiveCloudConfirmation(null);
  }, [isAuthenticated, actorUserId, orgId]);

  // Lazily load runtime policy from GET /v1/runtime/policy when model panel opens;
  // gracefully defaults to "local-only" if offline or unavailable.
  React.useEffect(() => {
    if (webGroup || !modelPanelOpen || policyLoaded) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await globalThis.fetch("/v1/runtime/policy", {
          method: "GET",
          headers: { Accept: "application/json" },
        });
        if (!response.ok) return;
        const raw = (await response.json()) as { policy?: unknown } | unknown;
        const candidate =
          raw && typeof raw === "object" && "policy" in raw
            ? (raw as { policy?: unknown }).policy
            : raw;
        const parsed = ModelRoutingPolicySchema.safeParse(candidate);
        if (!cancelled && parsed.success) {
          if (groupId) setWsxModelPolicy(parsed.data);
          setRoutingPolicy(parsed.data);
        }
      } catch {
        // Offline or runtime policy endpoint unavailable: stay strictly on local-only default.
      } finally {
        if (!cancelled) setPolicyLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [modelPanelOpen, policyLoaded, webGroup, groupId]);

  const applySyncFailure = React.useCallback(
    (error: unknown) => {
      if (isAuthExpiredSyncError(error)) {
        setSyncState((prev) => ({ ...prev, phase: "auth-expired" }));
        return;
      }
      stageOfflineRecoveryMarker(stagingStore, syncAuth);
      setSyncState((prev) => ({ ...prev, phase: "offline-staged" }));
    },
    [stagingStore, syncAuth],
  );

  const runCloudSync = React.useCallback(async () => {
    if (!sessionToken || !orgId) {
      setSyncState({ phase: "idle", syncedCount: 0, conflictCount: 0 });
      setPendingConflicts([]);
      return;
    }

    const runId = ++activeRunIdRef.current;
    setSyncState((prev) => ({ ...prev, phase: "syncing" }));

    try {
      const cloudApiBase = apiBaseUrl();
      const pendingStaged = safeListPendingDeltas(stagingStore, syncAuth);
      const realStagedDeltas = pendingStaged.filter(
        (d) => d.workshopId !== OFFLINE_RECOVERY_MARKER_ID,
      );

      const pushResult = await syncLocalAidtWorkshopsToCloud({
        sessionToken,
        orgId,
        cloudApiBase,
        knownRevisions: knownRevisionsRef.current,
      });

      let flushedStagedCount = 0;
      if (
        syncAuth &&
        realStagedDeltas.length > 0 &&
        pushResult.skipped &&
        pushResult.reason === "no_local_workshops"
      ) {
        const reconciler = new AidtCloudSyncReconciler({
          stagingStore,
          transport: createHttpAidtCloudSyncTransport({ sessionToken, orgId, cloudApiBase }),
          maxRetryAttempts: 1,
        });
        const flushResult = await reconciler.flushStagedDeltas(syncAuth);
        if (flushResult.status === "auth_required") {
          throw new Error(`HTTP ${flushResult.authErrorStatus ?? 401}`);
        }
        if (flushResult.deferredFailures.length > 0) {
          throw new Error(flushResult.deferredFailures[0]?.errorMessage ?? "Offline flush deferred");
        }
        flushedStagedCount =
          flushResult.syncedRecords.length + flushResult.deduplicatedOpIds.length;
      }

      const pullResult = await pullCloudAidtWorkshopsToLocal({
        sessionToken,
        orgId,
        cloudApiBase,
        knownRevisions: knownRevisionsRef.current,
      });

      if (activeRunIdRef.current !== runId) return;

      const nextCloudById = indexCloudWorkshopsById(pullResult.workshops);
      setCloudWorkshopsById(nextCloudById);

      const conflictWorkshopIds = new Set(pushResult.conflicts.map((c) => c.entityId));
      for (const [workshopId, record] of nextCloudById.entries()) {
        if (!conflictWorkshopIds.has(workshopId) && !record.isConflictCopy) {
          knownRevisionsRef.current.set(workshopId, record.revision);
        }
      }

      if (syncAuth && pendingStaged.length > 0) {
        const hasCloudAck =
          pushResult.acceptedOpIds.length > 0 ||
          pushResult.skippedDuplicateOpIds.length > 0 ||
          flushedStagedCount > 0;
        const confirmations = pendingStaged
          .filter((delta) =>
            delta.workshopId === OFFLINE_RECOVERY_MARKER_ID
              ? hasCloudAck || pushResult.reason === "no_local_workshops"
              : hasCloudAck && !conflictWorkshopIds.has(delta.workshopId),
          )
          .map((delta) => ({ workshopId: delta.workshopId, idempotencyKey: delta.idempotencyKey }));
        if (confirmations.length > 0) {
          try {
            stagingStore.confirmSyncedAndPurge(syncAuth, confirmations);
          } catch {
            // Safe no-op if scope changed mid-flight.
          }
        }
      }

      const enrichedConflicts: PendingAidtConflict[] = pushResult.conflicts.map((c) => {
        const cloudRecord = nextCloudById.get(c.entityId);
        const rawRev = (c as { readonly serverRevision?: number }).serverRevision;
        const serverRevision = rawRev ?? cloudRecord?.revision ?? extractRevisionFromReason(c.reason);
        return serverRevision !== undefined ? { ...c, serverRevision } : c;
      });
      setPendingConflicts(enrichedConflicts);

      const conflictCount = enrichedConflicts.length;
      const totalSynced = Math.max(
        pullResult.workshops.length,
        pushResult.syncedCount + pushResult.skippedDuplicateCount + flushedStagedCount,
      );

      setSyncState({
        phase: conflictCount > 0 ? "conflict" : "synced",
        syncedCount: totalSynced,
        conflictCount,
      });
    } catch (error) {
      if (activeRunIdRef.current !== runId) return;
      applySyncFailure(error);
    }
  }, [sessionToken, orgId, stagingStore, syncAuth, applySyncFailure]);

  React.useEffect(() => {
    if (!autoSync) {
      activeRunIdRef.current += 1;
      setSyncState({ phase: "idle", syncedCount: 0, conflictCount: 0 });
      setPendingConflicts([]);
      return;
    }
    void runCloudSync();
    return () => {
      activeRunIdRef.current += 1;
    };
  }, [autoSync, runCloudSync]);

  // Network reconnect recovery while authenticated (fail-closed if auth-expired).
  React.useEffect(() => {
    if (!autoSync || typeof window === "undefined") return;
    const handleOnline = () => {
      if (syncPhaseRef.current === "auth-expired") return;
      void runCloudSync();
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [autoSync, runCloudSync]);

  const activeConflict = pendingConflicts[0] ?? null;

  const dismissResolvedConflict = React.useCallback(
    (resolved: PendingAidtConflict, extraSyncedCount = 1) => {
      if (syncAuth) {
        const pending = safeListPendingDeltas(stagingStore, syncAuth).filter(
          (d) => d.workshopId === resolved.entityId,
        );
        if (pending.length > 0) {
          try {
            stagingStore.confirmSyncedAndPurge(
              syncAuth,
              pending.map((d) => ({ workshopId: d.workshopId, idempotencyKey: d.idempotencyKey })),
            );
          } catch {
            // Safe no-op
          }
        }
      }
      setPendingConflicts((prev) => {
        const remaining = prev.filter(
          (item) => !(item.entityId === resolved.entityId && item.clientOpId === resolved.clientOpId),
        );
        setSyncState((prevSync) => ({
          phase: remaining.length > 0 ? "conflict" : "synced",
          syncedCount: Math.max(prevSync.syncedCount, extraSyncedCount),
          conflictCount: remaining.length,
        }));
        return remaining;
      });
    },
    [stagingStore, syncAuth],
  );

  const handleConflictKeepCloud = React.useCallback(async () => {
    if (!activeConflict || !sessionToken || !orgId) return;
    setResolvingConflict(true);
    try {
      let cloudRecord = cloudWorkshopsById.get(activeConflict.entityId);
      if (!cloudRecord) {
        const refreshed = await pullCloudAidtWorkshopsToLocal({
          sessionToken,
          orgId,
          cloudApiBase: apiBaseUrl(),
          hydrateLocal: false,
        });
        cloudRecord = refreshed.workshops.find((w) => w.workshopId === activeConflict.entityId);
      }
      if (!cloudRecord) {
        throw new Error(`Cloud workshop '${activeConflict.entityId}' not found.`);
      }
      await hydrateLocalWorkshopFromCloud(cloudRecord, { overwriteExisting: true });
      knownRevisionsRef.current.set(activeConflict.entityId, cloudRecord.revision);
      dismissResolvedConflict(activeConflict, Math.max(cloudWorkshopsById.size, 1));
    } catch (error) {
      applySyncFailure(error);
    } finally {
      setResolvingConflict(false);
    }
  }, [activeConflict, sessionToken, orgId, cloudWorkshopsById, dismissResolvedConflict, applySyncFailure]);

  const handleConflictApplyLocal = React.useCallback(async () => {
    if (!activeConflict || !sessionToken || !orgId) return;
    setResolvingConflict(true);
    try {
      const cloudRecord = cloudWorkshopsById.get(activeConflict.entityId);
      const baseRevision = activeConflict.serverRevision ?? cloudRecord?.revision ?? 1;
      knownRevisionsRef.current.set(activeConflict.entityId, baseRevision);
      await runCloudSync();
    } finally {
      setResolvingConflict(false);
    }
  }, [activeConflict, sessionToken, orgId, cloudWorkshopsById, runCloudSync]);

  const handleConflictKeepCopy = React.useCallback(async () => {
    if (!activeConflict || !sessionToken || !orgId) return;
    setResolvingConflict(true);
    try {
      const pullResult = await pullCloudAidtWorkshopsToLocal({
        sessionToken,
        orgId,
        cloudApiBase: apiBaseUrl(),
        overwriteStaleLocal: false,
      });
      const nextCloudById = indexCloudWorkshopsById(pullResult.workshops);
      setCloudWorkshopsById(nextCloudById);
      const cloudRecord = nextCloudById.get(activeConflict.entityId);
      if (cloudRecord) {
        knownRevisionsRef.current.set(activeConflict.entityId, cloudRecord.revision);
      }
      dismissResolvedConflict(activeConflict, Math.max(pullResult.workshops.length, 1));
    } catch (error) {
      applySyncFailure(error);
    } finally {
      setResolvingConflict(false);
    }
  }, [activeConflict, sessionToken, orgId, dismissResolvedConflict, applySyncFailure]);

  const effectiveAuthorizationBinding: AidtCloudAuthorizationBinding | undefined = React.useMemo(() => {
    if (!isAuthenticated) return undefined;
    if (authorizationBinding) return authorizationBinding;
    const activeModel =
      availableCloudModels.find((m) => m.id === selectedCloudModelId) ?? availableCloudModels[0];
    if (!activeModel) return undefined;
    return {
      userId: actorUserId,
      modelId: activeModel.id,
      provider: activeModel.provider,
      ...(activeModel.endpoint ? { endpoint: activeModel.endpoint } : {}),
    };
  }, [isAuthenticated, authorizationBinding, availableCloudModels, selectedCloudModelId, actorUserId]);

  React.useEffect(() => {
    const studio = iframeRef.current?.contentWindow;
    if (groupId || !studio || !managedDesktop || !sessionToken || !sessionUserId ||
      !activeCloudConfirmation?.explicitUserCloudConsent ||
      activeCloudConfirmation.modelId !== "workspacex-cloud" ||
      activeCloudConfirmation.authorizationBinding.userId !== sessionUserId) return;
    return listenForManagedAidtRequests(studio, sessionUserId, sessionToken,
      Boolean(activeCloudConfirmation.explicitPrivacyOverride));
  }, [managedDesktop, sessionToken, sessionUserId, activeCloudConfirmation, orgId, groupId]);

  // Sanitized host -> embedded AIDT iframe cloud policy postMessage bridge.
  // Security invariant: NEVER include sessionToken, cookies, or raw BYOK apiKey.
  const policyMessage = React.useMemo(() => {
    const isExplicitCloud =
      activeCloudConfirmation !== null &&
      activeCloudConfirmation.explicitUserCloudConsent === true;
    const cleanBinding = isExplicitCloud
      ? {
          userId: activeCloudConfirmation.authorizationBinding.userId,
          modelId: activeCloudConfirmation.authorizationBinding.modelId,
          provider: activeCloudConfirmation.authorizationBinding.provider,
          ...(activeCloudConfirmation.authorizationBinding.endpoint
            ? { endpoint: activeCloudConfirmation.authorizationBinding.endpoint }
            : {}),
        }
      : null;
    const modeBadge = isExplicitCloud
      ? ((activeCloudConfirmation.decision as { readonly modeBadge?: string }).modeBadge ??
        activeCloudConfirmation.decision.visibilityBadge)
      : undefined;
    const message = {
      type: "wsx:aidt-cloud-policy" as const,
      mode: isExplicitCloud ? ("explicit-cloud" as const) : ("local" as const),
      cloud:
        isExplicitCloud && cleanBinding
          ? {
              enabled: true as const,
              preset: selectionPolicy.preset,
              slotId: "chat.reasoning" as const,
              selectionMode: "explicit-user" as const,
              modelId: activeCloudConfirmation.modelId,
              provider: activeCloudConfirmation.provider,
              explicitUserCloudConsent: true as const,
              explicitPrivacyOverride: Boolean(activeCloudConfirmation.explicitPrivacyOverride),
              authorizationBinding: cleanBinding,
              modeBadge,
            }
          : null,
    };
    return message;
  }, [activeCloudConfirmation, selectionPolicy.preset]);

  const authorizedCloud = React.useRef(policyMessage.cloud);
  React.useLayoutEffect(() => { authorizedCloud.current = policyMessage.cloud; }, [policyMessage]);
  const postCloudPolicyToIframe = React.useCallback(() => {
    iframeRef.current?.contentWindow?.postMessage(policyMessage, resolveIframeTargetOrigin());
  }, [policyMessage]);

  React.useEffect(() => {
    postCloudPolicyToIframe();
  }, [postCloudPolicyToIframe]);

  const postModelPolicySyncToIframe = React.useCallback(() => {
    const targetWindow = iframeRef.current?.contentWindow;
    if (!targetWindow) return;
    targetWindow.postMessage(
      formatWsxModelPolicySync(wsxModelPolicy, isEn),
      resolveIframeTargetOrigin(),
    );
  }, [wsxModelPolicy, isEn]);

  React.useEffect(() => {
    postModelPolicySyncToIframe();
  }, [postModelPolicySyncToIframe]);

  React.useEffect(() => {
    if (prevLocaleRef.current === locale) return;
    prevLocaleRef.current = locale;
    const targetWindow = iframeRef.current?.contentWindow;
    if (!targetWindow) return;
    targetWindow.postMessage(
      {
        type: "wsx:aidt-locale",
        lang: locale === "en" ? "en" : "zh",
        locale,
      },
      "*",
    );
  }, [locale]);

  const onImportPrevious = localDirectory?.onImportPrevious;
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const handleBridgeMessages = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const iframeWindow = iframeRef.current?.contentWindow;
      if (!iframeWindow || event.source !== iframeWindow) return;
      const data = event.data as {
        readonly type?: unknown;
        readonly lang?: unknown;
        readonly locale?: unknown;
      } | null;
      if (!data || typeof data !== "object") {
        return;
      }
      if (data.type === "wsx:open-model-manager") {
        setWsxModelManagerOpen(true);
        return;
      }
      if (data.type === "wsx:aidt-cloud-access") {
        setModelPanelOpen(true);
        return;
      }
      if (data.type === "wsx:aidt-previous-projects") {
        onImportPrevious?.();
        return;
      }
      if (data.type === "wsx:aidt-bridge-ready") {
        postModelPolicySyncToIframe();
        postCloudPolicyToIframe();
        return;
      }
      if (data.type === "wsx:aidt-locale-ready") {
        iframeWindow.postMessage(
          {
            type: "wsx:aidt-locale",
            lang: locale === "en" ? "en" : "zh",
            locale,
          },
          "*",
        );
        postModelPolicySyncToIframe();
        return;
      }
      if (data.type === "wsx:aidt-locale") {
        const raw =
          typeof data.locale === "string"
            ? data.locale.trim().toLowerCase()
            : typeof data.lang === "string"
              ? data.lang.trim().toLowerCase()
              : "";
        if (!raw) return;
        const nextLocale = raw === "en" || raw.startsWith("en-") ? "en" : "zh-CN";
        if (nextLocale !== locale) {
          prevLocaleRef.current = nextLocale;
          setLocale(nextLocale);
        }
      }
    };
    window.addEventListener("message", handleBridgeMessages);
    return () => window.removeEventListener("message", handleBridgeMessages);
  }, [postCloudPolicyToIframe, postModelPolicySyncToIframe, locale, setLocale, onImportPrevious]);

  const directoryOrg = localDirectory?.orgId;
  const organization = sessionCtx?.identity?.org;
  const selectedOrg = organization?.id === directoryOrg ? organization : null;
  const personal = !!selectedOrg && isLocalOrg(selectedOrg);
  const orgName = selectedOrg?.name ?? "";
  const session = sessionCtx?.session;
  const directoryUserId = isAuthStatus && directoryOrg && session?.currentOrgId === directoryOrg &&
    session.orgIds.includes(directoryOrg) && (!organization || selectedOrg) ? session.userId : "";
  const directoryUserName = sessionCtx?.identity?.displayName ?? "";
  // Isolate local view changes. A late hash write from a booting Studio
  // document can otherwise cancel the next navigation in WebKit.
  const localViewKey = directoryOrg ? JSON.stringify([selectedView, directoryOrg, directoryUserId]) : undefined;
  React.useLayoutEffect(() => {
    const frame = iframeRef.current;
    if (!frame || !directoryOrg || personal) return;
    return listenForAidtOrgMembers(frame, directoryOrg, sessionToken ?? "", orgName,
      directoryUserId ? { userId: directoryUserId, name: directoryUserName } : null);
  }, [directoryOrg, sessionToken, directoryUserId, directoryUserName, personal, orgName, localViewKey]);

  // Never include sessionToken or auth credentials in the iframe URL or DOM attributes.
  const localParams = new URLSearchParams();
  if (directoryOrg) localParams.set("orgId", directoryOrg);
  if (personal) localParams.set("localRoster", "1");
  if (onImportPrevious) localParams.set("legacyImport", "1");
  const iframeSrc = resolveAidtStudioUrl(
    selectedView,
    localDirectory ? `/_aidt/index.html?${localParams}`
      : groupId ? `/_aidt/index.html?groupId=${encodeURIComponent(groupId)}${webGroup ? "&imageService=workspace" : ""}`
      : process.env.NEXT_PUBLIC_AIDT_STUDIO_URL,
    initialLangRef.current,
  ) + (selectedView === "academy" ? "" : localDirectory?.projectId ? "#project-" + encodeURIComponent(localDirectory.projectId)
    : groupId && start ? start === "review" ? "#review" : "#step-" + start : "");
  const activeTabId = selectedView === "academy" ? "academy" : "workshop";
  // Recovery replaces the frame. Offer it only on the local projects list, never
  // inside an active group where it could interrupt a recording or unsaved draft.
  const onListChange = localDirectory?.onListChange;
  React.useEffect(() => {
    const frame = iframeRef.current;
    if (!frame || !onListChange) return;
    let detach: (() => void) | undefined;
    const observe = () => {
      detach?.();
      const view = frame.contentDocument?.defaultView;
      if (!view) return onListChange(false);
      // Studio can return from the academy or model manager inside the same
      // iframe. Its local route then takes precedence over the initial view.
      const update = () => onListChange(view.location.hash === "#lobby" ||
        (selectedView === "workshop" && !view.location.hash));
      update();
      view.addEventListener("hashchange", update);
      detach = () => view.removeEventListener("hashchange", update);
    };
    frame.addEventListener("load", observe);
    observe();
    return () => { frame.removeEventListener("load", observe); detach?.(); };
  }, [onListChange, selectedView]);
  const backHref = projectId ? aidtHref(projectId) : onListChange ? "/home" : isAuthenticated ? "/aidt" : "/chat?guest=1";
  React.useLayoutEffect(() => {
    if (!projectId || !groupId || !sessionToken) return;
    setGroupFailure(null);
    return listenForGroupWorkshop(
      () => iframeRef.current?.contentWindow ?? null, { projectId, groupId, hasGroupEngine }, sessionToken,
      setGroupFailure, () => window.location.assign(backHref), () => authorizedCloud.current,
    );
  }, [projectId, groupId, sessionToken, backHref, iframeSrc, hasGroupEngine]);
  const cloudVisibility = activeCloudConfirmation
    ? isEn
      ? `Cloud · ${formatVisibilityBadgeEn(activeCloudConfirmation.decision.visibilityBadge, activeCloudConfirmation.decision.visibilityLabel)}`
      : `云端 · ${activeCloudConfirmation.decision.visibilityLabel}`
    : null;
  const workbenchTitle = isEn ? "AIDT Studio" : "AIDT Studio";
  const activeConflictCloudRecord = activeConflict
    ? cloudWorkshopsById.get(activeConflict.entityId)
    : undefined;

  return (
    <section
      className="flex h-full min-h-0 flex-1 flex-col bg-background [&:has(>iframe[data-local-lobby])>header]:hidden"
      data-testid="aidt-studio-frame"
    >
      <header
        data-testid="aidt-studio-topbar"
        data-model-visibility={activeCloudConfirmation?.decision.visibilityBadge ?? "local-default"}
        data-aidt-execution-mode={activeCloudConfirmation ? "explicit-cloud" : webGroup ? "template" : "local"}
        data-aidt-cloud-model={activeCloudConfirmation?.modelId ?? ""}
        data-storage-authority={
          localDirectory ? "local" : isAuthenticated ? "cloud-authoritative" : "offline-recovery-staging"
        }
        data-sync-phase={isAuthenticated ? syncState.phase : "unauthenticated"}
        className="flex h-[38px] shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3"
      >
        <div className="flex min-w-0 items-center gap-2">
          <Link
            href={backHref}
            data-testid="aidt-studio-back"
            className="inline-flex shrink-0 items-center gap-1 rounded-control px-2 py-1 text-12 font-medium text-muted-foreground transition-colors duration-fast ease-fast hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft aria-hidden className="h-3.5 w-3.5" />
            {isEn ? "Back" : "返回"}
          </Link>
          <span className="h-3.5 w-px shrink-0 bg-border" aria-hidden="true" />
          <nav
            aria-label={isEn ? "AIDT Studio views" : "AIDT Studio 视图切换"}
            className="inline-flex shrink-0 items-center rounded-control border border-border bg-muted/60 p-0.5"
          >
            {STUDIO_VIEWS.map((view) => {
              const isActive = activeTabId === view.id;
              return (
                <button
                  key={view.id}
                  type="button"
                  aria-pressed={isActive}
                  data-testid={`aidt-studio-tab-${view.id}`}
                  onClick={() => setSelectedView(view.id)}
                  className={
                    isActive
                      ? "rounded-control bg-card px-2.5 py-0.5 text-12 font-medium text-card-foreground shadow-sm transition-colors duration-fast ease-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      : "rounded-control px-2.5 py-0.5 text-12 font-medium text-muted-foreground transition-colors duration-fast ease-fast hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  }
                >
                  {isEn ? view.labelEn : view.labelZh}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!localDirectory && !autoSync && syncAuth && (
            <AidtDesktopSync key={JSON.stringify([syncAuth.tenantId, syncAuth.userId])} auth={syncAuth} />
          )}
          {isAuthenticated && syncState.phase === "auth-expired" ? (
            <span
              role="alert"
              data-testid="aidt-sync-auth-expired"
              className="inline-flex items-center gap-1 rounded-control border border-destructive/50 bg-destructive/10 px-2 py-0.5 text-11 font-medium text-destructive"
            >
              <AlertTriangle aria-hidden className="h-3 w-3" />
              {isEn ? "Session expired" : "授权已失效"}
            </span>
          ) : null}
        </div>
      </header>

      {isAuthenticated && syncState.phase === "conflict" && activeConflict ? (
        <div
          role="alert"
          data-testid="aidt-sync-conflict-banner"
          data-conflict-workshop-id={activeConflict.entityId}
          className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-warning/40 bg-warning-tint px-4 py-2.5 text-12 text-warning-tint-foreground"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle aria-hidden className="h-4 w-4 shrink-0 text-warning" />
            <span className="truncate font-medium">
              {isEn ? (
                <>
                  Workshop sync revision conflict detected (
                  {activeConflictCloudRecord?.title ?? activeConflict.entityId}
                  {activeConflictCloudRecord
                    ? ` · Cloud r${activeConflictCloudRecord.revision}`
                    : ""}
                  ). Choose a lossless resolution:
                </>
              ) : (
                <>
                  检测到工作坊同步修订冲突（
                  {activeConflictCloudRecord?.title ?? activeConflict.entityId}
                  {activeConflictCloudRecord
                    ? ` · 云端版本 r${activeConflictCloudRecord.revision}`
                    : ""}
                  ），请选择无损处理方式：
                </>
              )}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              data-testid="aidt-conflict-keep-cloud"
              disabled={resolvingConflict}
              onClick={() => void handleConflictKeepCloud()}
              className="rounded-control border border-border bg-card px-2.5 py-1 text-12 font-medium text-card-foreground transition-colors hover:bg-muted disabled:bg-disabled disabled:text-disabled-foreground"
            >
              {isEn ? "Keep Cloud Version" : "采用云端版本"}
            </button>
            <button
              type="button"
              data-testid="aidt-conflict-apply-local"
              disabled={resolvingConflict}
              onClick={() => void handleConflictApplyLocal()}
              className="rounded-control bg-primary px-2.5 py-1 text-12 font-medium text-primary-foreground transition-colors hover:bg-primary-hover disabled:bg-disabled disabled:text-disabled-foreground"
            >
              {isEn ? "Commit Local as New Revision" : "提交本地为新修订"}
            </button>
            <button
              type="button"
              data-testid="aidt-conflict-keep-copy"
              disabled={resolvingConflict}
              onClick={() => void handleConflictKeepCopy()}
              className="rounded-control border border-border bg-card px-2.5 py-1 text-12 font-medium text-card-foreground transition-colors hover:bg-muted disabled:bg-disabled disabled:text-disabled-foreground"
            >
              {isEn ? "Keep Conflict Copy" : "保留冲突副本"}
            </button>
          </div>
        </div>
      ) : null}

      {modelPanelOpen ? (
        <div
          data-testid="aidt-studio-model-policy-panel"
          className="max-h-[50%] shrink-0 overflow-y-auto border-b border-border bg-muted/30 px-4 py-3"
        >
          <div className="mb-2 flex items-center gap-3 text-13">
            <strong>{isEn ? "Workshop cloud access" : "工作坊云端授权"}</strong>
            {cloudVisibility && <span>{cloudVisibility}</span>}
            <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setModelPanelOpen(false)}
              aria-label={isEn ? "Close workshop cloud access" : "关闭工作坊云端授权"}>
              <X aria-hidden className="h-4 w-4" />
            </Button>
          </div>
          {groupId && activeCloudConfirmation ? <div className="flex items-center justify-between gap-3 text-13">
            <span>{isEn ? "Authorized model" : "已授权模型"} · {activeCloudConfirmation.modelId}</span>
            <Button variant="outline" size="sm" onClick={() => setActiveCloudConfirmation(null)}>
              {webGroup ? (isEn ? "Return to templates" : "切回模板引导") : (isEn ? "Use local model" : "切回本地模型")}
            </Button>
          </div> : groupLocalOnly ? <p className="text-13">{isEn
            ? "Mode A only uses the local engine. Switch the WorkspaceX model policy to enable cloud selection."
            : "A 模式仅使用本机引擎。如需使用云端模型，请先更改 WorkspaceX 模型策略。"}</p> : <AidtCloudModelSelector
            templateDefault={webGroup}
            policy={selectionPolicy}
            slotId={groupId ? "chat.reasoning" : "chat.fast"}
            availableCloudModels={availableCloudModels}
            actorUserId={actorUserId}
            authorizationBinding={effectiveAuthorizationBinding}
            cloudAuthorized={isAuthenticated}
            hasLocalAttachment={hasLocalAttachment}
            isSensitiveDoc={isSensitiveDoc}
            onSelectedModelChange={(nextModelId) => {
              if (groupId) setActiveCloudConfirmation(null);
              setSelectedCloudModelId(nextModelId || availableCloudModels[0]?.id || "qwen-max");
            }}
            onConfirmCloudSelection={(selection) => setActiveCloudConfirmation(selection)}
            onSelectLocalDefault={() => setActiveCloudConfirmation(null)}
          />}
        </div>
      ) : null}

      {groupFailure && <div role="alert" className="flex items-center justify-between gap-3 bg-warning-tint px-4 py-3 text-13 text-warning-tint-foreground">
        {groupFailure === 409
          ? (isEn ? "Another member saved changes. Copy your edits before reloading." : "其他成员已保存更改。请先复制未保存的内容，再重新加载。")
          : (isEn ? "Cannot sync this group. Check project access and connection." : "无法同步本组工作坊，请检查项目权限及网络连接。")}
        <Button size="sm" variant="outline" onClick={() => window.location.reload()}>{isEn ? "Reload" : "重新加载"}</Button>
      </div>}
      <AidtDictationBridge key={iframeSrc} frame={iframeRef} sessionToken={rawSessionToken ?? ""} locale={locale} />
      <iframe
        key={localViewKey}
        ref={iframeRef}
        onLoad={() => {
          postModelPolicySyncToIframe();
          postCloudPolicyToIframe();
        }}
        data-testid="aidt-studio-iframe"
        data-local-directory={localDirectory ? "true" : undefined}
        data-organization-name={orgName || undefined}
        data-workspace-prototypes={webGroup ? "true" : undefined}
        title={workbenchTitle}
        src={iframeSrc}
        className="min-h-0 w-full flex-1 border-0 bg-background"
        allow="microphone; clipboard-read; clipboard-write; fullscreen"
        allowFullScreen
      />

      {wsxModelManagerOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("shell.modelManager.dialogAria")}
          data-testid="aidt-wsx-model-manager-dialog"
          className="fixed inset-0 z-50 flex items-center justify-center bg-background/70 p-4 backdrop-blur-sm"
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-container border border-border bg-card p-5 text-card-foreground shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
              <div>
                <h2 className="text-16 font-semibold text-card-foreground">
                  {t("shell.modelManager.heading")}
                </h2>
                <p className="mt-0.5 text-12 text-muted-foreground">
                  {t("shell.modelManager.subtitle")}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button asChild size="xs" variant="outline">
                  <Link href="/settings/models" onClick={() => setWsxModelManagerOpen(false)}>
                    {t("shell.modelManager.fullPageLink")}
                    <ExternalLink aria-hidden className="ml-1 h-3 w-3" />
                  </Link>
                </Button>
                <button
                  type="button"
                  aria-label={t("shell.modelManager.closeAria")}
                  data-testid="aidt-wsx-model-manager-close"
                  onClick={() => setWsxModelManagerOpen(false)}
                  className="rounded-control p-1 text-muted-foreground transition-colors duration-fast hover:bg-muted hover:text-card-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1">
              <ModelRoutingPolicyPanel
                initialTab="policy"
                onPolicySaved={(next) => {
                  setWsxModelPolicy(next);
                  setRoutingPolicy(next);
                }}
              />
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
