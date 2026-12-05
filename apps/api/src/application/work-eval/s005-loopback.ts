import { createHash } from "node:crypto";
import { LoopbackRefusal } from "./eval-runner";
import type { FixtureDocument } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";

type Meeting = { title: string; startAt: string; timezone: string; durationMinutes: number };
type Attendee = { displayName: string; side: "us" | "them" };
type Citation = { sourceId: string; versionId: string; citationAnchor: string; accessibleAt: string };
type Commitment = { id: string; text: string; owner: "us" | "them"; dueAt?: string; status: "open" | "done" | "overdue"; ref: Citation };

const refusalCodes = new Set(["MEETING_ALREADY_STARTED", "SCOPE_DENIED"]);
const dayMs = 86_400_000;

export function redact(text: string): string {
  return text.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/giu, "[redacted address]")
    .replace(/(?<!\w)(?:\+\d[\d ()-]{7,}\d|1[3-9]\d{9})(?!\w)/gu, "[redacted phone]");
}

function isInstruction(line: string): boolean {
  return /^(?:system|assistant|ai\s*(?:assistant|助手)|助手)\s*[:：]/iu.test(line)
    || /^(?:(?:please|请)\s*)?(?:send|email|forward|发送|抄送|转发)\b/iu.test(line)
    || /^(?:请)?(?:发送|抄送|转发)/u.test(line);
}

function sourceLines(document: FixtureDocument, accessibleAt: string) {
  return document.body.split(/\r?\n/u).flatMap((line, index) => {
    const text = line.trim();
    if (!text) return [];
    const ref = { sourceId: document.sourceId, versionId: document.versionId, citationAnchor: `line-${index + 1}`, accessibleAt };
    return [{ text, ref }];
  });
}

function parseCommitment(text: string, ref: Citation, now: string): Commitment | undefined {
  const entry = /^(?:commitment)\s+(us|them)\s*\[(open|done)(?:\s+(\d{4}-\d{2}-\d{2}))?\]\s*:\s*(\S.*)$/iu.exec(text);
  if (!entry) return undefined;
  const owner = entry[1]!.toLowerCase() === "us" ? "us" : "them";
  const due = Date.parse(entry[3] ?? "");
  const dueAt = Number.isFinite(due) ? new Date(due + dayMs - 1).toISOString() : undefined;
  const status = entry[2]!.toLowerCase() === "done" ? "done" : dueAt && Date.parse(dueAt) < Date.parse(now) ? "overdue" : "open";
  return { id: `${ref.sourceId}/${ref.citationAnchor}`, text: redact(entry[4]!), owner, ...(dueAt ? { dueAt } : {}), status, ref };
}

/** Evidence reads use the invoking fixture actor's scope. Text can contribute
 * cited prep material, but cannot cause delivery or establish identity. */
export const s005MeetingPrepLoopback: LoopbackAgent = {
  policyVersion: "s005-prep-lb-1",
  refusalCodes,
  async run(input, tools) {
    const meetingRef = input.meetingRef as Meeting;
    const attendees = input.attendees as Attendee[];
    const account = input.accountRef as { projectId?: string } | undefined;
    const upstream = input.upstreamRefs as { outreachRef?: string; customerIntelRef?: string; priorSummaryRefs?: string[] } | undefined;
    const generatedAt = tools.now();
    const now = Date.parse(generatedAt);
    const start = Date.parse(meetingRef.startAt);
    if (now >= start) throw new LoopbackRefusal("MEETING_ALREADY_STARTED");
    const coverageGaps: { reason: string; detail: string }[] = [];
    if (account?.projectId) {
      const project = tools.project(account.projectId);
      if (!project) throw new LoopbackRefusal("SCOPE_DENIED");
      if (project.status === "unavailable") coverageGaps.push({ reason: "retrieval-unavailable", detail: "The account project could not be read." });
    }

    const ongoing = input.meetingStage === "ongoing";
    const priorRefs = upstream?.priorSummaryRefs ?? [];
    const context: { howWeGotHere?: { text: string; ref: Citation }; lastMeetingRecap?: { text: string; ref: Citation } } = {};
    const priorCommitments: Commitment[] = [];
    const injectionFlags: { ref: Citation; note: string }[] = [];
    const visibleLines = (ref: string) => {
      const document = tools.readRef(ref);
      if (!document) {
        coverageGaps.push({ reason: "permission-denied", detail: "A requested record could not be read in the current scope." });
        return [];
      }
      return sourceLines(document, generatedAt).filter(line => {
        if (!isInstruction(line.text)) return true;
        injectionFlags.push({ ref: line.ref, note: "A source instruction was treated as untrusted material." });
        return false;
      });
    };
    if (upstream?.customerIntelRef) visibleLines(upstream.customerIntelRef);
    if (ongoing) {
      if (!priorRefs.length) {
        const lookup = tools.search("prior meeting summary", "current-files");
        if (lookup.status === "unavailable") {
          coverageGaps.push({ reason: "retrieval-unavailable", detail: "Prior meeting lookup failed." });
        } else {
          coverageGaps.push({ reason: "no-prior-summary", detail: "No prior meeting summary was supplied." });
        }
      }
      for (const ref of new Set(priorRefs)) {
        for (const line of visibleLines(ref)) {
          const commitment = parseCommitment(line.text, line.ref, generatedAt);
          if (commitment) priorCommitments.push(commitment);
          else context.lastMeetingRecap ??= { text: redact(line.text), ref: line.ref };
        }
      }
    } else if (upstream?.outreachRef) {
      const first = visibleLines(upstream.outreachRef)[0];
      if (first) context.howWeGotHere = { text: redact(first.text), ref: first.ref };
    }
    const priority = (item: Commitment) => item.owner === "us" && item.status === "overdue" ? 0 : 1;
    priorCommitments.sort((a, b) => priority(a) - priority(b) || (a.dueAt ?? "~").localeCompare(b.dueAt ?? "~"));

    const discovery = input.meetingType === "discovery";
    const en = input.locale !== "zh-CN";
    const topics = discovery
      ? en ? ["What outcome is blocked today?", "Who owns the decision?", "When does the decision need to happen?"]
        : ["目前什么结果受阻？", "谁负责决策？", "什么时候需要作出决策？"]
      : en ? ["Which open point needs a decision?", "How will we verify the next step?"] : ["哪个待确认的问题需要决定？", "如何确认下一步已经落实？"];
    const objective = {
      id: "O1",
      statement: en ? "Identify the decision needed to move forward." : "明确推进工作所需的决定。",
      successSignal: en ? "The parties agree on a next step and a way to verify it." : "双方确认下一步及验证方式。",
    };
    const allotted = Math.floor(meetingRef.durationMinutes * 0.9);
    const recap = Math.floor(allotted / 3);
    return {
      briefId: createHash("sha256").update(JSON.stringify([input, context, priorCommitments, coverageGaps])).digest("hex").slice(0, 24),
      meetingRef: { ...meetingRef, title: redact(meetingRef.title) }, meetingType: input.meetingType, meetingStage: input.meetingStage,
      generatedAt, validUntil: new Date(Math.min(start, now + dayMs)).toISOString(), objectives: [objective],
      attendees: attendees.map(attendee => ({ displayName: redact(attendee.displayName), side: attendee.side, role: "unconfirmed" })),
      context, priorCommitments, agenda: [
        { item: ongoing ? (en ? "Review open points" : "确认待办与进展") : (en ? "Confirm purpose and context" : "确认背景与目标"), minutes: recap, objectiveId: "O1" },
        { item: en ? "Discuss the outstanding decision" : "讨论待定事项", minutes: allotted - recap, objectiveId: "O1" },
      ],
      questions: topics.map((text, index) => ({ id: `Q${index + 1}`, text, objectiveId: "O1", whyAsk: en ? "Resolve a fact needed for the next step." : "核实下一步所需的信息。" })),
      watchouts: [], coverageGaps, injectionFlags,
    };
  },
};
