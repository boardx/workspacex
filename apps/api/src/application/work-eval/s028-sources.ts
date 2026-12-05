import { createHash } from "node:crypto";
import { canonicalJson } from "../../domain/context-pack/pack-hash";
import { checkCitability } from "../../domain/recording/transcription-core";
import type { FixtureToolbox } from "./fixture-tools";
import { redact } from "./s005-loopback";
import type { Input, Line, Side } from "./s028-types";

export const digest = (value: unknown) => createHash("sha256").update(canonicalJson(value)).digest("hex");
const verifiedId = (value: string) => /^[a-zA-Z0-9_:@.-]{1,150}$/u.test(value);
export const mask = (text: string) => redact(text).replace(/(?<![\w$])(?:\(\d{3}\)\s*\d{3}[-. ]\d{4}|\d{3}[-. ]\d{3}[-. ]\d{4})(?!\w)/gu, "[redacted phone]");
export const error = (code: string, detail: string) => ({ ok: false, error: { code, detail, retryable: code === "S028_DEPENDENCY_UNAVAILABLE" } });

export function resolveCall(input: Input, tools: FixtureToolbox) {
  const maxMinutes = input.maxDurationMin ?? 90;
  const material = input.material;
  const context = tools.salesCallContext();
  if (!Number.isFinite(maxMinutes) || maxMinutes < 1 || maxMinutes > 180 || !!input.claimedOpportunityId && !input.claimedAccountId
    || !!input.meetingPrepBriefRef && !!input.briefAbsenceReason) return error("S028_INPUT_INVALID", "Invalid material, account, duration or brief declaration.");
  if (input.meetingPrepBriefRef && (!input.workflowRunRef || input.workflowRunRef !== context?.workflowRunRef)) {
    return error("S028_REF_OUT_OF_SCOPE", "The brief is not readable in the verified run.");
  }
  const source = material.kind === "recording-session" ? material.sessionId : material.fileId;
  const version = material.kind === "recording-session" ? undefined : material.fileVersionId;
  if (!verifiedId(source) || version !== undefined && !verifiedId(version)) return error("S028_INPUT_INVALID", "Invalid frozen material reference.");
  const capability = material.kind === "recording-session" ? "recording.read" : "wx_knowledge_read";
  if (!tools.has(capability)) return error("S028_DEPENDENCY_UNAVAILABLE", "The material reader is unavailable.");
  const row = tools.readSalesCallArtifact(source, capability, version);
  const artifact = row?.salesCallArtifact;
  if (!row || material.kind !== "notes" && artifact?.kind !== material.kind) return error("S028_MATERIAL_FORBIDDEN", "The call material is not readable.");
  const excluded = new Map<string, number>();
  let totalSegments = 0;
  const lines: Line[] = [];
  let unverifiedConsent = false;
  if (material.kind === "notes") {
    for (const [i, content] of row.body.split(/\r?\n/u).entries()) {
      if (!content.trim()) continue;
      lines.push({ id: `line-${i + 1}`, position: i, text: mask(content.trim()), side: "unknown", channel: "notes", kind: "notes-line" });
    }
    totalSegments = lines.length;
  } else if (artifact?.kind === "recording-session" || artifact?.kind === "attachment-transcript") {
    if (material.kind === "recording-session" && artifact.consent === "denied") {
      return error("S028_CONSENT_NOT_SATISFIED", "The recording's consent gate did not pass.");
    }
    unverifiedConsent = material.kind === "recording-session" && artifact.consent !== "satisfied";
    const duration = Math.max(artifact.durationMin ?? 0, ...artifact.segments.map(segment => (segment.endMs ?? 0) / 60_000));
    if (duration > maxMinutes) return error("S028_MATERIAL_TOO_LONG", "Material exceeds the requested duration.");
    totalSegments = artifact.segments.length;
    const ids = new Set<string>();
    for (const [position, segment] of artifact.segments.entries()) {
      if (!verifiedId(segment.id) || !verifiedId(segment.channel) || ids.has(segment.id)) return error("S028_INPUT_INVALID", "Invalid or duplicate segment identity.");
      ids.add(segment.id);
      const rejection = checkCitability(segment);
      if (rejection) {
        excluded.set(rejection, 1 + (excluded.get(rejection) ?? 0));
        continue;
      }
      if (!segment.text.trim()) continue;
      const speaker = segment.speaker?.id && verifiedId(segment.speaker.id) ? segment.speaker : undefined;
      const side: Side = speaker?.kind === "tenant-member" ? "us" : speaker?.kind === "external-contact" || segment.companySelfIdentified ? "them" : "unknown";
      lines.push({ id: segment.id, position, text: mask(segment.text.trim()), channel: segment.channel, side, kind: "segment", ...(speaker ? { speakerId: speaker.id } : {}) });
    }
  }
  if (!totalSegments) return error("S028_MATERIAL_EMPTY", "The material contains no recorded text.");
  if (!lines.length) return error("S028_NO_CITABLE_SEGMENTS", [...excluded].map(([code, count]) => `${code}:${count}`).join(", ") || "No citable text.");

  const briefRecord = input.meetingPrepBriefRef && tools.has("wx_knowledge_read") && verifiedId(input.meetingPrepBriefRef)
    ? tools.readSalesCallArtifact(input.meetingPrepBriefRef, "wx_knowledge_read")?.salesCallArtifact : undefined;
  const brief = briefRecord?.kind === "brief" && briefRecord.brief.runId === context?.workflowRunRef ? briefRecord.brief : undefined;
  if (input.meetingPrepBriefRef && !brief) return error("S028_REF_OUT_OF_SCOPE", "The brief is not readable in the verified run.");

  const accountRef = input.claimedOpportunityId ?? input.claimedAccountId;
  const crmRecord = accountRef && verifiedId(accountRef) && tools.has("crm.read")
    ? tools.readSalesCallArtifact(accountRef, "crm.read")?.salesCallArtifact : undefined;
  const opportunity = crmRecord?.kind === "crm" && crmRecord.opportunity.accountId === input.claimedAccountId
    && (!input.claimedOpportunityId || crmRecord.opportunity.opportunityId === input.claimedOpportunityId) ? crmRecord.opportunity : undefined;
  return { lines, brief, opportunity, unverifiedConsent, coverage: { totalSegments, citableSegments: lines.length,
    excludedSegments: [...excluded].map(([code, count]) => ({ code, count })) },
    contentDigest: digest([material.kind, source, row.versionId, lines.map(line => [line.id, line.text, line.side]), [...excluded]]),
    framework: context?.framework ?? input.qualificationFramework ?? "none" };
}
