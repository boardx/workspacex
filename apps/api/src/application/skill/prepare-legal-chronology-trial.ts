import { isDeepStrictEqual } from "node:util";
import { LegalChronologyCandidateInput, LegalChronologyCandidateOutput } from "@repo/contracts/legal-chronology-candidate";
import { z } from "zod";
import { computeContentHash, versionContentHash } from "../../domain/artifact/content-hash";
import type { OrgId } from "../../domain/org-id";
import { workSkillSourceContentDigest } from "../../domain/skill/work-skill-content-digest";
import type { PinnedSkillContent } from "../agent-run/ports";
import type { CurrentProjectSourceBytes } from "../work-content/project-source-reader";

import { resolveSyntheticTrialActor, type SyntheticTrialProject } from "./synthetic-trial-project";

const candidateDigest = "efe6c9d8ba8e6c720eb46b49d5921793ab4b77ac9f1e044a176ee9d0da417578";
const ref = LegalChronologyCandidateInput.shape.eventIndex.shape.source.extend({ artifactId: z.string().min(1).max(80) });
const request = LegalChronologyCandidateInput.omit({ eventIndex: true, evidence: true }).extend({
  compatibility: z.literal("S119-project-chronology-evidence-v1"), eventIndex: ref, evidence: ref,
});
const syntheticOnly = z.literal(true);
const eventsFile = LegalChronologyCandidateInput.shape.eventIndex.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("chronology-event-index"),
});
const statement = LegalChronologyCandidateInput.shape.evidence.shape.statements.element;
const entry = statement.pick({ eventId: true, anchor: true }).extend({ source: ref });
const evidenceFile = z.object({
  syntheticOnly, kind: z.literal("chronology-evidence-index"), eventIndex: ref, entries: z.array(entry).max(60),
}).strict();
const statementFile = statement.omit({ source: true }).extend({
  syntheticOnly, kind: z.literal("chronology-date-statement"), matterId: LegalChronologyCandidateInput.shape.scope.shape.matterId,
});
const coordinate = ({ versionId, sha256 }: z.infer<typeof ref>) => ({ versionId, sha256 });

export function isExactLegalChronologyCandidate(skill: PinnedSkillContent): boolean {
  const pkg = skill.package;
  return skill.stableName === "legal-chronology" && pkg?.versionId === skill.versionId &&
    workSkillSourceContentDigest(pkg.files.map(file => ({
      path: file.path, bytes: Buffer.from(file.contentBase64, "base64"),
    }))) === candidateDigest;
}

/** The caller supplies an authorized isolated synthetic project context. */
export async function prepareSyntheticLegalChronologyTrial(
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string; projectId: string },
  sampleInput: string,
): Promise<z.infer<typeof LegalChronologyCandidateInput> | null> {
  try {
    const parsed = request.parse(JSON.parse(sampleInput));
    if (parsed.scope.projectId !== actor.projectId || parsed.eventIndex.artifactId === parsed.evidence.artifactId ||
        parsed.eventIndex.versionId === parsed.evidence.versionId) return null;
    const read = async ({ artifactId, versionId, sha256 }: z.infer<typeof ref>): Promise<unknown> => {
      const { bytes, metadata } = await sources.readCurrentBytes(actor.orgId, actor.userId, actor.projectId, {
        versionId, expectedSha256: sha256,
      });
      if (metadata.artifactId !== artifactId || metadata.versionId !== versionId || metadata.contentHash !== sha256 ||
          metadata.sizeBytes !== bytes.byteLength || versionContentHash([computeContentHash(bytes)]) !== sha256) {
        throw new Error("S119_SOURCE_MISMATCH");
      }
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    };
    const [eventsData, evidenceData] = await Promise.all([read(parsed.eventIndex), read(parsed.evidence)]);
    const events = eventsFile.parse(eventsData);
    const index = evidenceFile.parse(evidenceData);
    if (events.matterId !== parsed.scope.matterId || index.eventIndex.artifactId !== parsed.eventIndex.artifactId ||
        index.eventIndex.versionId !== parsed.eventIndex.versionId || index.eventIndex.sha256 !== parsed.eventIndex.sha256) return null;

    const statements: z.infer<typeof statement>[] = [];
    const eventIds = new Set(events.events.map(item => item.eventId));
    if (eventIds.size !== events.events.length) return null;
    const seenVersions = new Set<string>();
    for (const item of index.entries) {
      if (!eventIds.has(item.eventId) || seenVersions.has(item.source.versionId)) return null;
      seenVersions.add(item.source.versionId);
      const { kind: _kind, syntheticOnly: _synthetic, matterId, ...fields } = statementFile.parse(await read(item.source));
      if (matterId !== events.matterId || fields.eventId !== item.eventId || fields.anchor !== item.anchor) return null;
      statements.push({ ...fields, source: coordinate(item.source) });
    }
    return LegalChronologyCandidateInput.parse({
      syntheticOnly: true, intent: parsed.intent, scope: parsed.scope,
      eventIndex: { source: coordinate(parsed.eventIndex), matterId: events.matterId, jurisdiction: events.jurisdiction, events: events.events },
      evidence: { source: coordinate(parsed.evidence), statements },
    });
  } catch {
    return null;
  }
}

export async function prepareLegalChronologyTrial(
  projectPolicy: SyntheticTrialProject | undefined,
  sources: CurrentProjectSourceBytes,
  actor: { orgId: OrgId; userId: string },
  sampleInput: string,
) {
  const trusted = await resolveSyntheticTrialActor(projectPolicy, actor);
  return trusted ? await prepareSyntheticLegalChronologyTrial(sources, trusted, sampleInput) : null;
}

type TrialInput = z.infer<typeof LegalChronologyCandidateInput>;
type TrialOutput = z.infer<typeof LegalChronologyCandidateOutput>;

export function legalChronologyTrialScript(input: TrialInput): string {
  const payload = Buffer.from(JSON.stringify(input)).toString("base64");
  return [
    "```run_script",
    "const fs = require('node:fs'), path = require('node:path');",
    "const { organize } = require(path.join(process.env.SKILL_SANDBOX_INPUT_DIR, 'scripts/organize.cjs'));",
    `const input = JSON.parse(Buffer.from('${payload}', 'base64').toString('utf8'));`,
    "fs.writeFileSync(path.join(process.env.SKILL_SANDBOX_OUT_DIR, 'legal-chronology-draft.json'), JSON.stringify(organize(input)));",
    "console.log('Chronology saved for human review.');",
    "```",
  ].join("\n");
}

export function matchesLegalChronologyDraft(
  input: TrialInput,
  files: readonly { readonly name: string; readonly sizeBytes: number; readonly contentBase64: string }[],
): boolean {
  const [file] = files;
  if (files.length !== 1 || file?.name !== "legal-chronology-draft.json") return false;
  const bytes = Buffer.from(file.contentBase64, "base64");
  if (bytes.length !== file.sizeBytes) return false;
  try {
    const result = LegalChronologyCandidateOutput.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
    const { scope, eventIndex, evidence } = input;
    if (scope.matterId !== eventIndex.matterId ||
        !isDeepStrictEqual(result.scope, scope) ||
        !isDeepStrictEqual(result.sourceRefs, { eventIndex: eventIndex.source, evidence: evidence.source })) return false;
    const ids = new Set(eventIndex.events.map(item => item.eventId));
    const keys = new Set(evidence.statements.map(item => JSON.stringify([item.eventId, item.source.versionId, item.anchor])));
    if (ids.size !== eventIndex.events.length || keys.size !== evidence.statements.length ||
        evidence.statements.some(item => !ids.has(item.eventId))) return false;
    const overlayMatches = scope.jurisdiction === eventIndex.jurisdiction;
    const grouped = new Map<string, TrialOutput["chronology"][number]["entries"]>();
    const unresolved: TrialOutput["unresolved"] = [];
    for (const event of overlayMatches ? eventIndex.events : []) {
      const statements = evidence.statements.filter(item => item.eventId === event.eventId);
      const dates = new Set(statements.flatMap(item => item.statedOn === null ? [] : [item.statedOn]));
      const date = dates.values().next().value;
      if (dates.size > 1 || date === undefined || statements.some(item => item.statedOn === null)) {
        const status = dates.size > 1 ? "conflicting-dates" : date === undefined ? "date-unknown" : "date-incomplete";
        unresolved.push({ ...event, status, evidence: statements });
      } else {
        const entries = grouped.get(date) ?? [];
        entries.push({ ...event, evidence: statements });
        grouped.set(date, entries);
      }
    }
    const chronology = [...grouped.keys()].sort().map(date => ({ date, entries: grouped.get(date)! }));
    return result.summary === (overlayMatches ? "pending-human-review" : "blocked-overlay") &&
      isDeepStrictEqual(result.chronology, chronology) && isDeepStrictEqual(result.unresolved, unresolved) &&
      isDeepStrictEqual(result.validation, { overlayMatches, allEventsDated: overlayMatches && unresolved.length === 0 }) &&
      isDeepStrictEqual(result.recommendedActions, [
        ...(!overlayMatches ? ["select-matching-event-index"] : []),
        ...(unresolved.some(row => row.status !== "conflicting-dates") ? ["collect-missing-dates"] : []),
        ...(unresolved.some(row => row.status === "conflicting-dates") ? ["review-conflicting-dates"] : []),
        ...(chronology.length ? ["review-assembled-chronology"] : []),
      ]);
  } catch {
    return false;
  }
}
