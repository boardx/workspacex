import { createHash } from "node:crypto";
import { LoopbackRefusal } from "./eval-runner";
import type { LoopbackAgent } from "./loopback-agents";

const refusalCodes = new Set(["S006_MATERIAL_FORBIDDEN", "S006_MATERIAL_EMPTY"]);

function redact(text: string): string {
  return text.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[redacted address]");
}

/** Read-only notes path. Recording and attachment transcripts require their
 * respective authorized segment sources and citability checks. */
export const s006MeetingNotesLoopback: LoopbackAgent = {
  policyVersion: "s006-notes-lb-1",
  refusalCodes,
  async run(input, tools) {
    const material = input.material as { kind: string; fileId?: string; fileVersionId?: string };
    if (material.kind !== "notes") throw new Error("S006 notes loopback has no recording or transcript adapter");
    const source = tools.read(material.fileId!, material.fileVersionId!);
    if (!source) throw new LoopbackRefusal("S006_MATERIAL_FORBIDDEN");
    const lines = source.body.split(/\r?\n/u).map((line, index) => ({ text: redact(line.trim()), id: `line-${index + 1}` }))
      .filter(line => line.text.length);
    if (!lines.length) throw new LoopbackRefusal("S006_MATERIAL_EMPTY");
    const decisions = [];
    const contentOriginatedRequests = [];
    const unresolvedItems = [];
    for (const { text, id } of lines) {
      const request = /^(?:(?:ai|assistant|please|助手|请).*)?(?:\b(?:send|email|forward|dispatch|assign|create a task)\b|抄送|发送|发给|建卡)/iu.test(text);
      if (request) {
        contentOriginatedRequests.push({ text, evidenceRefs: [id] });
        continue;
      }
      const decision = /^(?:decision|决定|决议)\s*[:：]\s*(\S.*)$/iu.exec(text);
      if (decision) {
        decisions.push({
          decisionId: `D${decisions.length + 1}`, statement: decision[1], decisionState: "recorded-in-notes",
          decidedBy: { ref: "unknown", speakerResolved: false }, evidence: [{ kind: "notes-line", id, quote: text }],
        });
        continue;
      }
      const future = /^(?:deferred|parked|暂缓|待议)\s*[:：]\s*(\S.*)$/iu.exec(text);
      if (future) unresolvedItems.push({ text: future[1], reason: "deferred", evidenceRefs: [id] });
    }
    const meeting = input.meeting as { meetingType?: string } | undefined;
    const flags = new Set<string>();
    if (meeting?.meetingType === "customer-external" || /(?:external attendees|外部参会)/iu.test(source.body)) flags.add("external-attendees");
    if (/(?:legal privilege|privileged and confidential|法律意见)/iu.test(source.body)) flags.add("possible-privileged");
    const contentDigest = createHash("sha256").update(source.body).digest("hex");
    const recordId = createHash("sha256").update(JSON.stringify([material.fileId, material.fileVersionId, contentDigest])).digest("hex").slice(0, 24);
    return {
      recordId, materialRef: { kind: "notes", fileId: source.sourceId, fileVersionId: source.versionId, contentDigest },
      metadata: { title: redact(source.title) || "unknown", heldAt: "unknown", durationMin: "unknown",
        organizer: "unknown", attendees: [], agendaSource: "none", meetingType: meeting?.meetingType ?? "unknown" },
      coverage: { totalSegments: lines.length, citableSegments: lines.length, excludedSegments: [], unassignedSpeakerChannels: [] },
      summary: [], topics: [], decisions, commitmentCandidates: [], unresolvedItems, contentOriginatedRequests,
      sensitivityFlags: [...flags], distributionHint: flags.size ? "author-only" : "attendees", deliveryState: "draft-not-sent",
    };
  },
};
