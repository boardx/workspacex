import { isDeepStrictEqual } from "node:util";
import { limits } from "@repo/contracts/sandbox-session";
import { z } from "zod";
import type { AgentArtifactDeliverySource } from "../../application/files/agent-artifact-delivery-source";
import type { DatabasePort } from "../../application/ports/database.port";
import type { OrgId } from "../../domain/org-id";
import { readNativeMeetingNotesExecution } from "./read-native-meeting-notes-execution";

const id = z.string().min(1).max(256);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const Reference = z.object({ artifactId: id, versionId: id, expectedSha256: sha256 }).strict();
const NativeOutput = /^native-skill-executions\/([a-f0-9]{64})\/([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})\/([a-f0-9]{64})\.json$/;
const unavailable = () => new Error("NATIVE_SKILL_PRODUCER_UNAVAILABLE");

/** Read-only implementation of the native handoff producer port. Published version
 * identity is obtained from normal delivery and immutable writeback, not model input.
 */
export class PgPublishedNativeSkillProducer {
  constructor(private readonly db: DatabasePort, private readonly artifacts: AgentArtifactDeliverySource) {}

  async resolve(
    actor: { readonly orgId: OrgId; readonly userId: string; readonly projectId: string; readonly threadId: string },
    rawReference: unknown,
  ) {
    try {
      const ref = Reference.parse(rawReference);
      const { orgId, userId, projectId, threadId } = actor;
      const lookup = { orgId, userId, artifactId: ref.artifactId, versionId: ref.versionId };
      const allowed = await this.artifacts.resolve(lookup);
      if (!allowed?.decision.allowed) throw unavailable();
      const { version } = allowed;
      const path = NativeOutput.exec(version.objectKey);
      if (!path || version.artifactId !== ref.artifactId || version.versionId !== ref.versionId ||
          version.projectId !== projectId || version.contentHash !== ref.expectedSha256 || path[3] !== ref.expectedSha256 ||
          version.mime !== "application/json" || version.ingestionStatus !== "STORED" ||
          !Number.isSafeInteger(version.sizeBytes) || version.sizeBytes < 1 || version.sizeBytes > limits.maxOutputBytes) throw unavailable();

      const rows = await this.db.withTenant(orgId, session => session.query<{ run_id: string }>(`
        SELECT r.id AS run_id
        FROM agent_artifact_versions v
        JOIN agent_artifacts a ON a.org_id=v.org_id AND a.id=v.artifact_id
        JOIN agent_runs r ON r.org_id=v.org_id AND r.id=v.produced_by_run_id AND r.thread_id=a.thread_id
        JOIN native_output_staging st ON st.org_id=v.org_id AND st.run_id=r.id
          AND st.file->>'objectKey'=v.storage_key AND st.sha256=$9
        JOIN chat_threads t ON t.org_id=r.org_id AND t.id=r.thread_id
        JOIN chat_messages m ON m.org_id=r.org_id AND m.id=r.input_message_id AND m.thread_id=t.id
        WHERE v.org_id=$1 AND v.artifact_id=$2 AND v.id=$3 AND v.storage_key=$4 AND v.size_bytes=$5
          AND t.id=$6 AND t.project_id=$7 AND m.author_id=$8 AND r.status='succeeded'`,
      [orgId, ref.artifactId, ref.versionId, version.objectKey, version.sizeBytes, threadId, projectId, userId, ref.expectedSha256]));
      if (rows.rows.length !== 1) throw unavailable();
      const { run_id: runId } = rows.rows[0]!;

      const runKey = path[1]!;
      const executionId = path[2]!;
      const { execution, output } = await readNativeMeetingNotesExecution(
        key => this.artifacts.readBytes(key), { orgId, userId, projectId, threadId, runId },
        { runKey, executionId },
      );
      if (output.objectKey !== version.objectKey || output.sha256 !== ref.expectedSha256 ||
          output.sizeBytes !== version.sizeBytes) throw unavailable();
      const current = await this.artifacts.resolve(lookup);
      if (!current?.decision.allowed || !isDeepStrictEqual(current.version, version)) throw unavailable();
      return { orgId, projectId, threadId, runId, artifact: ref, execution };
    } catch {
      throw unavailable();
    }
  }
}
