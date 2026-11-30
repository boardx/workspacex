import type { OrgId } from "../../domain/org-id";

export class ProjectSourceVersionStale extends Error {}

export interface ProjectSourceReader {
  read(orgId: OrgId, userId: string, projectId: string, refs: readonly { versionId: string; expectedSha256?: string }[],
    options?: { readonly requireCurrentSources: true }): Promise<readonly {
      versionId: string; artifactId: string; contentHash: string; sizeBytes: number;
    }[]>;
}
