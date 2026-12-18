import { apiRequest } from "@/lib/api-client";

export interface EdgeKgGovernorStatus {
  readonly ok: boolean;
  readonly mode: "interactive_foreground" | "light_indexing" | "deep_sleep_consolidation";
  readonly idleSeconds: number;
  readonly exclusiveGpuBusy: boolean;
  readonly memory: {
    readonly tier: string;
    readonly budgetMb: number;
    readonly allocatedMb: number;
    readonly availableMb: number;
  };
  readonly outboxQueued: number;
  readonly outboxFailed: number;
  readonly totalClaims: number;
  readonly totalObjects: number;
  readonly watchedFoldersCount: number;
}

export interface EdgeWatchedFolder {
  readonly id: string;
  readonly folderPath: string;
  readonly label: string;
  readonly scopeKind: string;
  readonly scopeId: string;
  readonly privacyLock: boolean;
  readonly enabled: boolean;
  readonly fileCount: number;
  readonly indexedCount: number;
  readonly claimCount: number;
  readonly lastScanAt: string | null;
  readonly createdAt: string;
}

export interface EdgeRecalledItem {
  readonly claimId: string;
  readonly statement: string;
  readonly kind: string;
  readonly triState: string;
  readonly scope: string;
  readonly saidAt: string | null;
  readonly channels: readonly string[];
  readonly score: number;
  readonly graphPath: readonly { readonly from: string; readonly relation: string; readonly to: string }[] | null;
}

export interface EdgeSanitizedPreviewItem {
  readonly claimId: string;
  readonly kind: string;
  readonly originalStatement: string;
  readonly sanitizedStatement: string;
  readonly sanitizedExcerpt: string;
  readonly redactionCount: number;
  readonly redactionKinds: readonly string[];
  readonly rawFileLockedOnDevice: boolean;
  readonly sourceFingerprint: string | null;
  readonly sourceLabel: string;
}

export interface EdgeSanitizedPreview {
  readonly ok: boolean;
  readonly totalClaims: number;
  readonly totalRedactions: number;
  readonly lockedRawFilesCount: number;
  readonly rawBytesUploaded: number;
  readonly items: readonly EdgeSanitizedPreviewItem[];
}

export async function getEdgeKgStatus(): Promise<EdgeKgGovernorStatus> {
  return apiRequest<EdgeKgGovernorStatus>("/knowledge-graph/edge/status", { method: "GET" });
}

export async function ingestEdgeKgText(input: {
  readonly scopeKind?: "chat_session" | "personal" | "project";
  readonly scopeId?: string;
  readonly sourceKind?: "chat_message" | "attachment";
  readonly sourceRef: string;
  readonly sourceTitle?: string;
  readonly text: string;
  readonly privacyLock?: boolean;
  readonly useLlm?: boolean;
}): Promise<{ ok: boolean; gated: boolean; outcome?: { claimsWritten: number } }> {
  return apiRequest("/knowledge-graph/edge/ingest", {
    method: "POST",
    body: input,
  });
}

export async function recallEdgeKgHybrid(input: {
  readonly query: string;
  readonly threadId?: string;
  readonly projectId?: string;
  readonly topK?: number;
}): Promise<{ ok: boolean; items: readonly EdgeRecalledItem[] }> {
  return apiRequest("/knowledge-graph/edge/recall", {
    method: "POST",
    body: input,
  });
}

export async function runEdgeSleepConsolidation(): Promise<{
  readonly ok: boolean;
  readonly outboxDrained: number;
  readonly mergedObjects: number;
  readonly promotedPersonal: number;
  readonly activeConflicts: number;
  readonly durationMs: number;
}> {
  return apiRequest("/knowledge-graph/edge/consolidate", { method: "POST", body: {} });
}

export async function listEdgeWatchedFolders(): Promise<{ ok: boolean; folders: readonly EdgeWatchedFolder[] }> {
  return apiRequest("/knowledge-graph/edge/watched-folders", { method: "GET" });
}

export async function addEdgeWatchedFolder(input: {
  readonly folderPath: string;
  readonly label?: string;
  readonly privacyLock?: boolean;
}): Promise<{
  readonly ok: boolean;
  readonly folder: EdgeWatchedFolder;
  readonly initialScan?: {
    readonly scannedFiles: number;
    readonly newlyIndexed: number;
    readonly skippedUnchanged: number;
    readonly claimsAdded: number;
  };
}> {
  return apiRequest("/knowledge-graph/edge/watched-folders", { method: "POST", body: input });
}

export async function rescanEdgeWatchedFolder(folderId: string): Promise<{
  readonly ok: boolean;
  readonly scannedFiles: number;
  readonly newlyIndexed: number;
  readonly skippedUnchanged: number;
  readonly claimsAdded: number;
}> {
  return apiRequest(`/knowledge-graph/edge/watched-folders/${encodeURIComponent(folderId)}/scan`, {
    method: "POST",
    body: {},
  });
}

export async function removeEdgeWatchedFolder(folderId: string): Promise<{ ok: boolean }> {
  return apiRequest(`/knowledge-graph/edge/watched-folders/${encodeURIComponent(folderId)}`, {
    method: "DELETE",
  });
}

export async function previewEdgeSanitizedPromotion(claimIds: readonly string[]): Promise<EdgeSanitizedPreview> {
  return apiRequest("/knowledge-graph/edge/sanitize-preview", {
    method: "POST",
    body: { claimIds },
  });
}

export async function promoteEdgeClaimsUpstream(input: {
  readonly claimIds: readonly string[];
  readonly targetScope: "project" | "org";
  readonly targetId?: string;
}): Promise<{ ok: boolean; sanitizedPreview: EdgeSanitizedPreview }> {
  return apiRequest("/knowledge-graph/edge/promote-upstream", {
    method: "POST",
    body: input,
  });
}

export async function syncOrgBrainOfflineMirror(cloudSnapshot?: unknown): Promise<{
  readonly ok: boolean;
  readonly objectsSynced: number;
  readonly claimsSynced: number;
  readonly edgesSynced: number;
}> {
  let payload = cloudSnapshot;
  if (!payload) {
    payload = await apiRequest("/knowledge-graph/org", { method: "GET" });
  }
  return apiRequest("/knowledge-graph/edge/sync-org-mirror", {
    method: "POST",
    body: payload,
  });
}
