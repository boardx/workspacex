import type { OrgId } from "../../domain/org-id";

export class ProjectSourceVersionStale extends Error {}

export interface ProjectSourceRef {
  readonly versionId: string;
  readonly expectedSha256?: string;
}

export interface ProjectSourceMetadata {
  readonly versionId: string;
  readonly artifactId: string;
  readonly contentHash: string;
  readonly sizeBytes: number;
}

export interface ProjectSourceReader {
  read(orgId: OrgId, userId: string, projectId: string, refs: readonly ProjectSourceRef[],
    options?: { readonly requireCurrentSources: true }): Promise<readonly ProjectSourceMetadata[]>;
}

export interface CurrentProjectSourceBytes {
  readCurrentBytes(orgId: OrgId, userId: string, projectId: string, ref: Required<ProjectSourceRef>):
    Promise<{ metadata: ProjectSourceMetadata; bytes: Uint8Array }>;
}
