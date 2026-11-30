import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { MeetingNotesTrialRequest, RevisedMeetingNotesOutput } from "@repo/contracts/meeting-notes-candidate";
import { canonicalSkillPackageManifest } from "@repo/contracts/skill-package-manifest";
import { SkillActivityFact } from "@repo/contracts/skill-activity";
import { limits, schemas } from "@repo/contracts/sandbox-session";
import { ObjectExistsError, type ObjectStore } from "../../application/artifact/ports";
import { isExactMeetingNotesCandidate, prepareMeetingNotesTrial } from "../../application/skill/prepare-meeting-notes-trial";
import type { OrgId } from "../../domain/org-id";
import type { AgentRunStore } from "../../application/agent-run/ports";
import type { DocumentSession } from "../../application/agent-run/standard-document-tools";
import type { NativeSessionTransport } from "../../application/agent-run/native-session-owner";

import { sandboxOwnerKey } from "../skill/sandbox-owner-key";
import { createNativeDocumentSession } from "./native-document-session";
import { createNativeSessionTransport } from "./native-session-transport";

type Scope = {
  readonly orgId: OrgId;
  readonly userId: string;
  readonly projectId: string;
  readonly threadId: string;
  readonly runId: string;
  readonly attemptId: string;
};
type Dependencies = {
  readonly runs: Pick<AgentRunStore, "readPinnedSkills">;
  readonly sources: Parameters<typeof prepareMeetingNotesTrial>[0];
  readonly objects: Pick<ObjectStore, "putOnce" | "get">;
  readonly transport: NativeSessionTransport;
  readonly bindExecution: (session: { readonly sessionId: string; readonly token: string }) => Pick<DocumentSession, "execute">;
  /** Existing per-invocation authorization supplied by the trusted caller. */
  readonly authorizedVersions: (scope: Scope) => Promise<readonly string[] | null>;
};

const digest = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const unavailable = () => new Error("NATIVE_SKILL_EXECUTION_UNAVAILABLE");
const command = "/usr/bin/env node -e 'process.stdout.write(JSON.stringify(require(\"/skills/meeting-summary/scripts/extract.cjs\").extract(JSON.parse(require(\"node:fs\").readFileSync(\"/inputs/meeting-notes.json\", \"utf8\")))))'";

async function storeVerified(objects: Dependencies["objects"], key: string, bytes: Uint8Array) {
  try {
    await objects.putOnce(key, bytes, "application/json");
  } catch (error) {
    if (!(error instanceof ObjectExistsError)) throw error;
  }
  const persisted = await objects.get(key);
  if (!persisted || !Buffer.from(persisted).equals(bytes)) throw unavailable();
}

/** The existing isolated session transport executes one fixed, pinned method. The
 * session token is private to the executor, so model shell calls cannot create
 * this receipt. No runtime route is registered by this boundary.
 */
export async function executeNativeMeetingNotes(deps: Dependencies, scope: Scope, raw: unknown) {
  const request = MeetingNotesTrialRequest.parse(raw);
  if (request.projectId !== scope.projectId) throw unavailable();
  const authorized = await deps.authorizedVersions(scope);
  if (!authorized) throw unavailable();
  const candidates = (await deps.runs.readPinnedSkills(scope.orgId, authorized)).filter(isExactMeetingNotesCandidate);
  const [skill] = candidates;
  if (candidates.length !== 1 || !skill?.package || !authorized.includes(skill.versionId)) throw unavailable();
  const { package: pinned } = skill;
  if (pinned.files.some(file => digest(Buffer.from(file.contentBase64, "base64")) !== file.digest)) throw unavailable();

  const wanted = JSON.stringify(request);
  const input = await prepareMeetingNotesTrial(deps.sources, scope, wanted);
  if (!input || digest(input.text) !== input.source.sha256) throw unavailable();
  const executionId = randomUUID();
  const packageDigest = digest(canonicalSkillPackageManifest(pinned.files));
  const runKey = digest(JSON.stringify([scope.orgId, scope.runId, scope.attemptId]));
  const session = await deps.transport.create(
    pinned.files.map(file => ({ path: `/skills/meeting-summary/${file.path}`, contentBase64: file.contentBase64 })),
    [{ path: "/inputs/meeting-notes.json", contentBase64: Buffer.from(JSON.stringify(input)).toString("base64") }],
    sandboxOwnerKey(scope.orgId, scope.userId),
  );

  let outputBytes: Buffer;
  try {
    const result = schemas.result.parse(await deps.bindExecution(session).execute({ executionId, command }));
    if (result.executionId !== executionId || result.exitCode !== 0 || result.truncated || result.cancelled || result.timedOut ||
        Buffer.byteLength(result.output) === 0 || Buffer.byteLength(result.output) > limits.maxOutputBytes) throw unavailable();
    const output = RevisedMeetingNotesOutput.parse(JSON.parse(result.output));
    if (!isDeepStrictEqual(output.source, input.source)) throw unavailable();
    // Preserve the actual bytes returned by this one successful execution.
    outputBytes = Buffer.from(result.output, "utf8");
  } finally {
    await deps.transport.destroy(session.sessionId, session.token);
  }
  if (!(await deps.authorizedVersions(scope))?.includes(skill.versionId) ||
      !isDeepStrictEqual(await prepareMeetingNotesTrial(deps.sources, scope, wanted), input)) throw unavailable();

  const outputSha256 = digest(outputBytes);
  const prefix = `native-skill-executions/${runKey}/${executionId}`;
  const objectKey = `${prefix}/${outputSha256}.json`;
  const fact = SkillActivityFact.parse({
    contractVersion: 1, factId: digest(JSON.stringify([runKey, executionId, packageDigest, outputSha256])),
    stage: "execution_succeeded", toolCallId: executionId, skillId: pinned.skillId,
    skillStableName: skill.stableName, skillVersion: skill.versionId, packageDigest,
  });
  if (fact.stage !== "execution_succeeded") throw unavailable();
  const receipt = { scope: { ...scope }, source: input.source, execution: fact, output: { objectKey, sha256: outputSha256, sizeBytes: outputBytes.length } };
  const receiptKey = `${prefix}/receipt.json`;
  await storeVerified(deps.objects, objectKey, outputBytes);
  await storeVerified(deps.objects, receiptKey, Buffer.from(JSON.stringify(receipt)));
  return { ...receipt, receiptKey };
}


/** Binds the existing private UDS sandbox transports for an authorized caller. */
export function createNativeMeetingNotesExecutor(
  socketPath: string,
  dependencies: Omit<Dependencies, "transport" | "bindExecution">,
) {
  const transport = createNativeSessionTransport(socketPath);
  return (scope: Scope, request: unknown) => executeNativeMeetingNotes({
    ...dependencies, transport,
    bindExecution: session => createNativeDocumentSession({ socketPath, ...session }),
  }, scope, request);
}
