/**
 * F354 -- typed wrappers over the four REAL files controllers, for the file browser page to
 * stop reading `apps/web/lib/mock/files.ts` for its data. Follows the F122 pattern
 * (`apps/web/lib/live-projects.ts`): types derived from `@repo/contracts`, no second
 * declaration of the response shapes.
 *
 * ## What this file intentionally does NOT wire, and why
 *
 * `files.FileNode` (the row `listProjectArtifacts` / `getArtifactTree` return) carries
 * `artifactId`, not a `versionId`. `previewArtifactVersion` and `issueDownloadUrl` both take a
 * `versionId`. There is no operation in this contract that maps an artifact to its current
 * version id.
 *
 * ⚠ `GET /artifacts/:artifactId/file-versions` IS wired now
 *   (`artifact-file-versions.controller.ts`, for the chat graph version history) -- but its
 *   contracted response carries `versionNumber` and NOT `versionId`, so it still does not
 *   close this gap. Preview / single-file download stay unwired rather than guessing an id.
 *
 * ⇒ Preview and single-file download cannot be honestly wired from the browser's list/tree
 *   response alone. Rather than guess a `versionId` (e.g. assume it equals `artifactId`, which
 *   is not what the domain says), this is reported as a gap in the PR and left unimplemented.
 *   `issueDownloadUrl` / `previewArtifactVersion` wrappers are still exported here so the next
 *   feature that has a real `versionId` (e.g. from a future `listVersions` route) does not have
 *   to re-invent this client.
 */
import { files as C } from "@repo/contracts";
import type { z } from "zod";
import { apiRequest, apiUrl, getStoredSessionToken } from "./api-client";

export type FileNode = z.infer<typeof C.FileNode>;
export type TreeNode = z.infer<typeof C.TreeNode>;
export type ListArtifactsOut = z.infer<typeof C.operations.listProjectArtifacts.out>;
export type ArtifactTreeOut = z.infer<typeof C.operations.getArtifactTree.out>;
export type SearchArtifactsOut = z.infer<typeof C.operations.searchArtifacts.out>;
export type PreviewOut = z.infer<typeof C.operations.previewArtifactVersion.out>;
export type IssueDownloadUrlOut = z.infer<typeof C.operations.issueDownloadUrl.out>;
export type CreateExportJobOut = z.infer<typeof C.operations.createExportJob.out>;
export type GetExportJobOut = z.infer<typeof C.operations.getExportJob.out>;
export type RenameArtifactOut = z.infer<typeof C.operations.renameArtifact.out>;
export type ResolveAliasOut = z.infer<typeof C.operations.resolveArtifactAlias.out>;

export interface ListArtifactsFilters {
  readonly sourceType: readonly string[];
  readonly agendaSegmentId: readonly string[];
  readonly timeRange: { readonly from: string; readonly to: string } | null;
  readonly uploader: { readonly type: "user" | "agent"; readonly id: string } | null;
  readonly confidential: boolean | null;
  readonly ingestionState: readonly z.infer<(typeof C.FileNode)["shape"]["ingestionStatus"]>[];
}

/** `?filters=` travels as one JSON query param -- see `files-browser.controller.ts`'s header. */
export async function listProjectArtifacts(
  projectId: string,
  opts: {
    view?: "tree" | "list";
    filters?: ListArtifactsFilters | null;
    cursor?: string | null;
    pageSize?: number | null;
  } = {},
): Promise<ListArtifactsOut> {
  return apiRequest<ListArtifactsOut>(`/projects/${encodeURIComponent(projectId)}/artifacts`, {
    method: "GET",
    query: {
      view: opts.view ?? "list",
      filters: opts.filters ? JSON.stringify(opts.filters) : undefined,
      cursor: opts.cursor ?? undefined,
      pageSize: opts.pageSize != null ? String(opts.pageSize) : undefined,
    },
  });
}

export async function getArtifactTree(projectId: string): Promise<ArtifactTreeOut> {
  return apiRequest<ArtifactTreeOut>(`/projects/${encodeURIComponent(projectId)}/artifact-tree`, {
    method: "GET",
  });
}

export async function searchArtifacts(projectId: string, q: string): Promise<SearchArtifactsOut> {
  return apiRequest<SearchArtifactsOut>(`/projects/${encodeURIComponent(projectId)}/artifacts/search`, {
    method: "GET",
    query: { q },
  });
}

export type ListFileVersionsOut = z.infer<typeof C.operations.listVersions.out>;
export type FileVersionRow = ListFileVersionsOut["versions"][number];

/**
 * 一份 artifact 的版本线（契约 `listVersions`，`GET /artifacts/:artifactId/file-versions`）。
 *
 * 目前唯一的真实调用方是对话里的图谱版本历史面板：`landAsArtifact` 带上 `artifactId`
 * 之后，同一份图谱会有多个版本，这条读路径是「有几版、分别什么时候存的、内容哈希是
 * 什么」的唯一来源。不可见与不存在同一个裸 404（服务端判定，这里不重复判）。
 *
 * ⚠ `sessionToken` 与 `live-chat.ts` 的同名参数同义：对话里的组件拿的是显式 bearer，
 *   不是 `getStoredSessionToken()` 的隐式态。
 */
export async function listArtifactFileVersions(
  artifactId: string,
  sessionToken?: string,
): Promise<ListFileVersionsOut> {
  return apiRequest<ListFileVersionsOut>(
    C.operations.listVersions.path.replace(":artifactId", encodeURIComponent(artifactId)),
    { method: "GET", sessionToken },
  );
}

export async function listProjectDeliverySourceVersions(projectId: string, artifactId: string) {
  const operation = C.operations.listProjectDeliverySourceVersions;
  const result = await apiRequest<unknown>(
    operation.path.replace(":projectId", encodeURIComponent(projectId)).replace(":artifactId", encodeURIComponent(artifactId)),
    { method: operation.method },
  );
  return operation.out.parse(result);
}

export async function pinProjectDeliverySource(input: z.input<typeof C.operations.pinProjectDeliverySource.in>) {
  const operation = C.operations.pinProjectDeliverySource;
  const result = await apiRequest<unknown>(
    operation.path.replace(":projectId", encodeURIComponent(input.projectId)).replace(":deliveryCode", encodeURIComponent(input.deliveryCode)),
    { method: operation.method, body: input },
  );
  return operation.out.parse(result);
}

export type PinnedProjectText = z.infer<typeof C.operations.readPinnedProjectText.out>;

export async function readPinnedProjectText(
  projectId: string,
  bindingId: string,
  version: number,
  signal: AbortSignal,
): Promise<PinnedProjectText> {
  const operation = C.operations.readPinnedProjectText;
  const result = await apiRequest<unknown>(
    operation.path.replace(":projectId", encodeURIComponent(projectId)).replace(":bindingId", encodeURIComponent(bindingId)),
    { method: operation.method, query: { version: String(version) }, signal },
  );
  return operation.out.parse(result);
}

/**
 * ⚠ Exported for a future caller that has a real `versionId`. Not called anywhere yet --
 * see the file header.
 */
export async function previewArtifactVersion(versionId: string): Promise<PreviewOut> {
  return apiRequest<PreviewOut>(`/artifact-versions/${encodeURIComponent(versionId)}/preview`, {
    method: "GET",
  });
}

/** ⚠ Same caveat as `previewArtifactVersion` -- not called anywhere yet. */
export async function issueDownloadUrl(
  versionId: string,
  purpose: "download" | "export" = "download",
): Promise<IssueDownloadUrlOut> {
  return apiRequest<IssueDownloadUrlOut>(`/artifact-versions/${encodeURIComponent(versionId)}/download-url`, {
    method: "POST",
    query: { purpose },
  });
}

/**
 * `artifactIds === null` (or an empty selection) means "export everything visible" -- the same
 * ruling `application/files/export-artifacts.ts`'s `createExportJob` documents for `both null`,
 * and the one the browser's top-level export button (no per-row selection) already implied
 * before this feature added row checkboxes. A non-empty `artifactIds` scopes the export to
 * exactly that set; `treeNodeId` is left null here -- no caller in this app selects by tree node.
 */
export async function createExportJob(
  projectId: string,
  artifactIds: readonly string[] | null = null,
): Promise<CreateExportJobOut> {
  return apiRequest<CreateExportJobOut>(`/projects/${encodeURIComponent(projectId)}/export-jobs`, {
    method: "POST",
    body: {
      projectId,
      artifactIds: artifactIds !== null && artifactIds.length > 0 ? artifactIds : null,
      treeNodeId: null,
    },
  });
}

export async function getExportJob(jobId: string): Promise<GetExportJobOut> {
  return apiRequest<GetExportJobOut>(`/export-jobs/${encodeURIComponent(jobId)}`, {
    method: "GET",
  });
}

export async function renameArtifact(
  artifactId: string,
  newName: string,
  reason: string,
): Promise<RenameArtifactOut> {
  return apiRequest<RenameArtifactOut>(`/artifacts/${encodeURIComponent(artifactId)}/rename`, {
    method: "POST",
    query: { newName, reason },
  });
}

export async function resolveArtifactAlias(projectId: string, path: string): Promise<ResolveAliasOut> {
  return apiRequest<ResolveAliasOut>(`/artifact-aliases/resolve`, {
    method: "GET",
    query: { projectId, path },
  });
}

/** Downloads only the known API route; never sends a bearer token to a supplied URL. */
export async function fetchExportArchive(jobId: string): Promise<Blob> {
  const token = getStoredSessionToken();
  const response = await fetch(apiUrl(`/export-jobs/${encodeURIComponent(jobId)}/content`), {
    headers: token ? { Authorization: `Bearer ${token}` } : {}, credentials: "include",
  });
  if (!response.ok) throw new Error(`导出下载失败（HTTP ${response.status}）`);
  return response.blob();
}
export async function saveExportArchive(jobId: string): Promise<void> {
  const blob = await fetchExportArchive(jobId);
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url; link.download = "export.zip";
    document.body.appendChild(link); link.click(); link.remove();
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
