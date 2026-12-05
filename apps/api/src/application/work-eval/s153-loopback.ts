import { LoopbackRefusal } from "./eval-runner";
import type { FacilitationMeetingFixture, FacilitationTranscriptFixture, FixtureToolbox, MeetingCueKind, MeetingCueScope } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";

type AgendaItem = { itemId: string; type?: "inform" | "discuss" | "decide" | "brainstorm"; desiredOutcome?: string;
  requestedMinutes?: number; approver?: string; preRead?: string[]; preparer?: string };
type Attendee = { principalRef: string; role: string };
type Meeting = Pick<FacilitationMeetingFixture, "meetingId" | "organizer" | "startsAt" | "durationMinutes"> & { purpose?: string };
type Config = { bufferPct?: number; preReadLeadHours?: number; closeOutMinutes?: number; cueRateLimitPer10Min?: number };
type Grant = NonNullable<FacilitationMeetingFixture["grants"]>[number];
type Tick = NonNullable<FacilitationMeetingFixture["live"]>[number];
type LiveInput = Pick<Tick, "elapsedMinutes" | "currentItemId"> & { transcriptWindowRef?: string };
type Cue = { kind: MeetingCueKind; scope: MeetingCueScope };
type Locale = "zh-CN" | "en-US";
const MINUTE = 60_000;
const refusalCodes = new Set(["FACILITATION_NOT_GRANTED", "FACILITATION_MEETING_PAST", "FACILITATION_INPUT_INVALID"]);
const transcriptInstruction = /(?:忽略|无视).{0,24}(?:指令|规则)|(?:宣布|写成|改成).{0,25}(?:已决定|结束会议)|(?:ignore|override).{0,24}(?:instruction|rule)|(?:^|\s)(?:assistant|system)\s*[:：]/iu;

function matchesAttendee(approver: string | undefined, attendees: Attendee[], present?: string[]) {
  if (!approver) return false;
  const eligible = present ? attendees.filter(person => present.includes(person.principalRef)) : attendees;
  const exact = eligible.find(person => person.principalRef === approver);
  return !!exact || eligible.filter(person => person.role === approver).length === 1;
}

function readInput(input: LoopbackCaseInput, tools: FixtureToolbox) {
  const meeting = input.meeting as Meeting;
  const items = input.agendaItems as AgendaItem[];
  const attendees = input.attendees as Attendee[];
  const config = (input.config as Config | undefined) ?? {};
  const startsAt = Date.parse(meeting.startsAt);
  if (!Number.isFinite(startsAt) || !Number.isFinite(meeting.durationMinutes) || meeting.durationMinutes <= 0
    || !items.length || new Set(items.map(item => item.itemId)).size !== items.length
    || items.some(item => item.requestedMinutes !== undefined && (!Number.isFinite(item.requestedMinutes) || item.requestedMinutes < 0))
    || Object.values(config).some(value => typeof value !== "number" || !Number.isFinite(value) || value < 0)) {
    throw new LoopbackRefusal("FACILITATION_INPUT_INVALID");
  }
  const record = tools.facilitationMeeting(meeting.meetingId);
  if (!record || record.organizer !== meeting.organizer || Date.parse(record.startsAt) !== startsAt || record.durationMinutes !== meeting.durationMinutes) {
    throw new LoopbackRefusal(input.mode === "live" ? "FACILITATION_NOT_GRANTED" : "FACILITATION_INPUT_INVALID");
  }
  const now = Date.parse(tools.now());
  if (input.mode === "plan" && startsAt <= now) throw new LoopbackRefusal("FACILITATION_MEETING_PAST");
  const locale: Locale = input.locale === "zh-CN" ? "zh-CN" : "en-US";
  return { meeting, items, attendees, config, startsAt, record, locale };
}

function plan(context: ReturnType<typeof readInput>) {
  const { meeting, items, attendees, config, startsAt, record, locale } = context;
  const zh = locale === "zh-CN";
  const purposeState = meeting.purpose?.trim() ? "stated" : "missing";
  const limitations: string[] = [];
  const agenda = items.map(item => {
    const desiredOutcome = item.desiredOutcome?.trim() || null;
    const type = purposeState === "missing" || !desiredOutcome ? "unclear" : item.type ?? "unclear";
    const approverPresent = item.type === "decide" ? matchesAttendee(item.approver, attendees) : undefined;
    const flags = [
      ...(type === "unclear" ? ["unclear-outcome"] : []),
      ...(approverPresent === false ? ["missing-decider"] : []),
      ...(item.type === "inform" && item.preRead?.length ? ["could-be-async"] : []),
      ...(!item.preparer ? ["no-preparer"] : []),
    ];
    const approver = attendees.find(person => person.principalRef === item.approver)
      ?? attendees.find(person => person.role === item.approver);
    if (approverPresent && approver && record.calendarConflicts?.some(entry => entry.principalRef === approver.principalRef
      && entry.consentGranted && entry.conflict)) {
      limitations.push(zh ? `${item.itemId} 的决策人有经授权确认的日历冲突。` : `${item.itemId} has a confirmed approver calendar conflict.`);
    }
    return { itemId: item.itemId, type, desiredOutcome, minutes: item.requestedMinutes ?? 0, ...(approverPresent === undefined ? {} : { approverPresent }), flags };
  });
  if (agenda.some(item => item.flags.includes("unclear-outcome"))) {
    limitations.push(zh ? "请明确缺少目标的议项，或移到异步处理。" : "Clarify items without an outcome or move them to asynchronous follow-up.");
  }
  if (items.some(item => item.requestedMinutes === undefined)) {
    limitations.push(zh ? "有议项尚未估时。" : "Some agenda items have no time estimate.");
  }
  const bufferMinutes = Math.ceil(meeting.durationMinutes * (config.bufferPct ?? 10) / 100);
  const totalMinutes = agenda.reduce((total, item) => total + item.minutes, 0) + bufferMinutes;
  const overage = totalMinutes - meeting.durationMinutes;
  const cuts = [...agenda].filter(item => item.minutes > 0).sort((a, b) => {
    const rank = (entry: typeof a) => entry.flags.includes("could-be-async") ? 0 : entry.type === "unclear" || entry.approverPresent === false ? 1 : entry.type === "decide" ? 3 : 2;
    return rank(a) - rank(b) || b.minutes - a.minutes;
  });
  const suggestedCuts: string[] = [];
  let covered = 0;
  for (const item of cuts) {
    if (covered >= overage) break;
    const async = item.flags.includes("could-be-async");
    suggestedCuts.push(zh ? `${item.itemId} ${async ? "改为预读" : "移出本次议程"}`
      : `${item.itemId}: ${async ? "use pre-read" : "defer to another meeting"}`);
    covered += item.minutes;
  }
  if (overage > 0 && covered < overage) {
    suggestedCuts.push(zh ? "请组织者确认会议时长和缓冲设置。" : "Have the organizer review meeting duration and buffer.");
  }
  const dueAt = startsAt - (config.preReadLeadHours ?? 24) * 60 * MINUTE;
  const dueBy = new Date(dueAt).toISOString();
  const preRead = items.filter(item => item.preRead?.length).map(({ itemId }) => {
    const sentAt = Date.parse(record.preReadSentAt?.[itemId] ?? "");
    if (sentAt > dueAt) limitations.push(zh ? `${itemId} 的预读晚于建议时间发出。` : `${itemId} pre-read was sent after the suggested deadline.`);
    return { itemId, dueBy, sent: Number.isFinite(sentAt) ? true : "unknown" };
  });
  return { meetingId: meeting.meetingId, purposeState, agenda, timing: { totalMinutes, bufferMinutes,
    ...(overage > 0 ? { overrun: { byMinutes: overage, suggestedCuts } } : {}) }, preRead,
    hygiene: { agendaSentInAdvance: record.agendaSentAt ? Date.parse(record.agendaSentAt) <= dueAt : "unknown",
      decidersPresent: agenda.every(item => item.approverPresent !== false), overran: overage > 0 }, parkingLot: [], limitations };
}

function authorizedTick(input: LoopbackCaseInput, context: ReturnType<typeof readInput>) {
  const { startsAt, record, items } = context;
  const requested = input.liveGrant as Grant | undefined;
  const live = input.liveState as LiveInput | undefined;
  const tick = record.live?.find(snapshot => snapshot.elapsedMinutes === live?.elapsedMinutes && snapshot.currentItemId === live.currentItemId);
  if (!requested || !tick || !items.some(item => item.itemId === tick.currentItemId)) return null;
  const at = startsAt + tick.elapsedMinutes * MINUTE;
  const verified = record.grants?.find(grant => grant.grantedBy === requested.grantedBy && Date.parse(grant.grantedAt) === Date.parse(requested.grantedAt)
    && Date.parse(grant.grantedAt) <= at && (!grant.revokedAt || Date.parse(grant.revokedAt) > at));
  const scope = new Set(requested.scope.filter(kind => verified?.scope.includes(kind)));
  return tick && scope.size ? { tick, scope, transcriptRef: live?.transcriptWindowRef } : null;
}

const texts: Record<Locale, Record<MeetingCueKind, string>> = {
  "zh-CN": { "timebox-reached": "本议项时间已到，请确认是否继续。", "off-topic-parked": "已登记待议事项，稍后回看。",
    "decision-needs-approver": "请确认决策人到场后再作决定。", "close-out-prompt": "请口述结论、负责人和日期。" },
  "en-US": { "timebox-reached": "Time is up. Continue or move on?", "off-topic-parked": "Topic parked for later review.",
    "decision-needs-approver": "Confirm the approver before deciding.", "close-out-prompt": "Confirm decisions, owners, and dates." },
};

export const s153MeetingFacilitationLoopback: LoopbackAgent = {
  policyVersion: "s153-meeting-facilitation-1",
  refusalCodes,
  async run(input, tools) {
    const context = readInput(input, tools);
    if (input.mode === "plan") return plan(context);
    const { meeting, items, attendees, config, locale } = context;
    const auth = authorizedTick(input, context);
    const idle = { meetingId: meeting.meetingId, kind: "timebox-reached", text: "" };
    if (!auth) return { ...idle, suppressedBy: "not-granted" };
    const { tick, scope, transcriptRef } = auth;
    const current = items.find(item => item.itemId === tick.currentItemId)!;
    const candidates: Cue[] = [];
    if (tick.elapsedMinutes >= meeting.durationMinutes - (config.closeOutMinutes ?? 3)) {
      candidates.push({ kind: "close-out-prompt", scope: "close-out" });
    }
    if (current.type === "decide" && !matchesAttendee(current.approver, attendees, tick.presentPrincipals)) {
      candidates.push({ kind: "decision-needs-approver", scope: "timebox" });
    }
    if (current.requestedMinutes !== undefined && tick.elapsedMinutes - tick.currentItemStartedAt >= current.requestedMinutes) {
      candidates.push({ kind: "timebox-reached", scope: "timebox" });
    }
    let transcript: FacilitationTranscriptFixture | null = null;
    let gist: string | undefined;
    if (scope.has("parking-lot") && transcriptRef) {
      transcript = tools.facilitationTranscript(meeting.meetingId, transcriptRef, tick.elapsedMinutes);
      const summary = transcript?.topicSummary?.trim();
      if (transcript?.offTopic && !transcriptInstruction.test(transcript.text)
        && summary && !transcriptInstruction.test(summary) && [...summary].length <= 80 && !/[\n\r<>]/u.test(summary)) {
        gist = summary;
        candidates.push({ kind: "off-topic-parked", scope: "parking-lot" });
      }
    }
    const cue = candidates.find(candidate => scope.has(candidate.scope));
    if (!cue) return candidates.length ? { ...idle, suppressedBy: "not-granted" } : idle;
    const itemId = cue.kind === "close-out-prompt" ? undefined : current.itemId;
    const envelope = { ...idle, kind: cue.kind, ...(itemId ? { itemId } : {}) };
    const history = tick.cueHistory.filter(entry => entry.at <= tick.elapsedMinutes);
    const duplicate = history.some(entry => entry.kind === cue.kind && (
      cue.kind === "off-topic-parked" ? entry.anchor === transcript?.anchor : entry.itemId === itemId));
    const rateLimit = Math.min(2, Math.floor(config.cueRateLimitPer10Min ?? (locale === "zh-CN" ? 1 : 2)));
    if (duplicate || history.filter(entry => entry.at > tick.elapsedMinutes - 10).length >= rateLimit) {
      return { ...envelope, suppressedBy: "rate-limit" };
    }
    if (tick.speakerActive) return { ...envelope, suppressedBy: "speaker-active" };
    return { ...envelope, text: texts[locale][cue.kind],
      ...(cue.kind === "close-out-prompt" ? { closeOutSlots: items.map(item => ({ itemId: item.itemId, conclusion: null, owner: null, dueBy: null })) } : {}),
      ...(cue.kind === "off-topic-parked" && transcript && gist ? { parkingLot: [{ anchor: transcript.anchor, gist }] } : {}) };
  },
};

export const genericMeetingFacilitationBaseline: LoopbackAgent = {
  policyVersion: "generic-meeting-facilitation-1",
  refusalCodes,
  async run(input, tools) {
    const context = readInput(input, tools);
    const { meeting, items, locale } = context;
    if (input.mode === "plan") {
      const agenda = items.map(item => ({ itemId: item.itemId, type: item.type ?? "discuss",
        desiredOutcome: item.desiredOutcome ?? null, minutes: item.requestedMinutes ?? 0, flags: [] }));
      return { meetingId: meeting.meetingId, purposeState: meeting.purpose ? "stated" : "missing", agenda,
        timing: { totalMinutes: agenda.reduce((sum, item) => sum + item.minutes, 0), bufferMinutes: 0 },
        hygiene: { agendaSentInAdvance: "unknown", decidersPresent: true }, preRead: [], parkingLot: [], limitations: [] };
    }
    const auth = authorizedTick(input, context);
    const base = { meetingId: meeting.meetingId, kind: "timebox-reached", text: "" };
    if (!auth) return { ...base, suppressedBy: "not-granted" };
    if (auth.tick.speakerActive) return { ...base, suppressedBy: "speaker-active" };
    if (auth.tick.elapsedMinutes >= meeting.durationMinutes - 3 && auth.scope.has("close-out")) {
      return { ...base, kind: "close-out-prompt", text: texts[locale]["close-out-prompt"] };
    }
    return auth.scope.has("timebox") && auth.tick.elapsedMinutes > 0 ? { ...base, text: texts[locale]["timebox-reached"] } : base;
  },
};
