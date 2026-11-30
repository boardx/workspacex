import { readProcessPilotEvidence } from '../../application/work-content/read-process-pilot-evidence';
import { ProcessInspectionStale } from '../../application/work-content/process-input-inspection-port';
import { ProjectSourceVersionStale } from '../../application/work-content/project-source-reader';
import type { DatabasePort } from '../../application/ports/database.port';
import type { ObjectStore } from '../../application/artifact/ports';
import { parseProcessInspection, processInputWarnings } from '../../application/work-content/process-input-quality';
import { toOrgId } from '../../domain/org-id';
import { PgProjectSourceReader } from './pg-project-source-reader';

export class PgProcessInputInspector {
 private readonly reader: PgProjectSourceReader;

 constructor(db: DatabasePort, objects: ObjectStore) {
  this.reader = new PgProjectSourceReader(db, objects);
 }

 async inspect(org: string, user: string, raw: unknown, projectId: string, options?: { readonly requireCurrentSources: true }) {
  try {
   const input = parseProcessInspection(raw);
   const refs = input.evidence.map(source => ({ versionId: source.ref.slice('artifact-version:'.length) }));
   const verified = await this.reader.read(toOrgId(org), user, projectId, refs, options);
   const sources = verified.map((source, index) => ({
    ref: input.evidence[index]!.ref, declaredKind: input.evidence[index]!.kind, ...source,
   }));
   const pilotEvidence = input.mode === 'pilot_review' && input.pilotResults
    ? await readProcessPilotEvidence(this.reader, toOrgId(org), user, projectId, input.pilotResults)
    : undefined;
   const issues = processInputWarnings(input);
   if (pilotEvidence?.length && pilotEvidence.some(row => row.metric)) issues.push('PILOT_METRIC_ARTIFACTS_REQUIRE_CONTENT_REVIEW');
   return {
    scope: 'W055_READ_ONLY_INPUT_QUALITY_NOT_WORKFLOW_ADMISSION' as const,
    processKey: input.processKey, mode: input.mode, sources, issues, ...(pilotEvidence ? { pilotEvidence } : {}),
    ownerBindingVerified: false as const, observationVerified: false as const, workflowReady: false as const, writes: false as const,
   };
  } catch (error) {
   if (error instanceof ProjectSourceVersionStale) throw new ProcessInspectionStale();
   throw Object.assign(new Error('PROCESS_INPUT_UNAVAILABLE'), { code: 'PROCESS_INPUT_UNAVAILABLE' });
  }
 }
}
