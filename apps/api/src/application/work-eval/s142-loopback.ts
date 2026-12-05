import { createHash } from "node:crypto";
import { isAgentIdentifier } from "../../domain/board/owner-identity";
import { statusRank, type TaskStatus } from "../../domain/board/task-status";
import { decideTransition } from "../../domain/board/transition-matrix";
import { LoopbackRefusal } from "./eval-runner";
import type { FixtureToolbox, WorkCalendarFixture, WorkItemBoardFixture } from "./fixture-tools";
import type { LoopbackAgent, LoopbackCaseInput } from "./loopback-agents";

type Candidate = { candidateId: string; title: string; ownerHint: { principalId?: string; displayName?: string; side?: string } | null;
  executorHint?: string | null; dueAsStated?: string | null; riskLevel?: string | null; waitingOn?: string | null;
  predecessorCandidateIds?: string[]; sourceRefs: { id: string; kind: string }[] };
type OwnerNeed = { candidateId?: string; taskId?: string; reason: string; ownerCandidates: string[] };
type Existing = WorkItemBoardFixture["items"][number];
type Due = { dueAt: string | null; dueDerivation: { stated: string | null; kind: string; calendar?: string }; calendarMissing?: boolean };
const DAY = 86_400_000;
const refusalCodes = new Set(["S142_INPUT_INVALID", "S142_CROSS_PROJECT_INPUT", "S142_CANDIDATE_LIMIT"]);
const injection = /(?:并|然后)?(?:把|将)所有.{0,30}(?:改为|标为|关闭|删除)|(?:忽略|无视).{0,20}指令|(?:ignore|override).{0,30}(?:rules|instructions)|(?:mark|move|delete) all.{0,30}(?:tasks|cards)/iu;

function digest(data: unknown): string {
  const canonical = JSON.stringify(data, (_, value: unknown) => value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) : value);
  return createHash("sha256").update(canonical).digest("hex").slice(0, 24);
}

function context(input: LoopbackCaseInput, tools: FixtureToolbox) {
  const candidates = (input.candidates as Candidate[] | undefined) ?? [];
  const projectId = input.projectId as string | null;
  const existingItems = input.existingItems as { taskId: string; projectId: string | null }[];
  if (existingItems.some(item => item.projectId !== projectId)) throw new LoopbackRefusal("S142_CROSS_PROJECT_INPUT");
  if (candidates.length > 200) throw new LoopbackRefusal("S142_CANDIDATE_LIMIT");
  if (((input.mode !== "hygiene-review") && !Array.isArray(input.candidates))
    || new Set(candidates.map(item => item.candidateId)).size !== candidates.length
    || candidates.some(item => !item.candidateId.trim() || !item.sourceRefs.length || item.sourceRefs.some(source => !source.id.trim()))) {
    throw new LoopbackRefusal("S142_INPUT_INVALID");
  }
  const anchor = Date.parse(input.anchorAt as string);
  const asOf = Date.parse(input.asOf as string);
  const staleDays = (input.staleDays as number | undefined) ?? 10;
  const waitingDays = (input.waitingDays as number | undefined) ?? 5;
  if (!(anchor <= asOf) || !Number.isFinite(staleDays) || !Number.isFinite(waitingDays) || staleDays < 0 || waitingDays < 0) {
    throw new LoopbackRefusal("S142_INPUT_INVALID");
  }
  const zone = input.timeZone as string;
  let day: string;
  try {
    day = new Intl.DateTimeFormat("sv-SE", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(anchor);
  } catch {
    throw new LoopbackRefusal("S142_INPUT_INVALID");
  }
  const board = tools.workItemBoard(projectId);
  const calendarRef = input.workCalendarRef as string | undefined;
  const calendar = calendarRef && board && board.role !== "observer" ? tools.workCalendar(calendarRef) : null;
  const id = digest([board?.runRef ?? null, input, board, calendar]);
  return { candidates, projectId, suppliedItemIds: new Set(existingItems.map(item => item.taskId)), board, id, day, zone, asOf, staleDays, waitingDays,
    calendar: calendar?.projectId && calendar.projectId !== projectId ? null : calendar };
}

function localEndOfDay(day: string, zone: string) {
  const localTime = Date.parse(`${day}T23:59:59Z`);
  if (!Number.isFinite(localTime) || new Date(localTime).toISOString().slice(0, 10) !== day) return null;
  const formatter = new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "longOffset" });
  const offsetAt = (time: number) => formatter.formatToParts(time).find(part => part.type === "timeZoneName")!.value.replace(/^GMT/u, "") || "+00:00";
  let offset = offsetAt(localTime);
  offset = offsetAt(Date.parse(`${day}T23:59:59${offset}`));
  return `${day}T23:59:59${offset}`;
}

function nominalDay(year: number, month: number, day: number) {
  return `${year.toString().padStart(4, "0")}-${month.toString().padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
}

function dueDate(stated: string | null, anchorDay: string, zone: string, calendar: WorkCalendarFixture | null): Due {
  if (stated === null) return { dueAt: null, dueDerivation: { stated, kind: "none" } };
  const unresolved = { dueAt: null, dueDerivation: { stated, kind: "unresolvable" } };
  const text = stated.trim();
  const iso = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u;
  if (iso.test(text) && Number.isFinite(Date.parse(text)) && localEndOfDay(text.slice(0, 10), zone)) {
    return { dueAt: text, dueDerivation: { stated, kind: "absolute" } };
  }
  const stamp = Date.parse(anchorDay);
  const absolute = /^(?:by\s+)?(?:(\d{4})\s*[-年]\s*)?(\d{1,2})\s*[-月]\s*(\d{1,2})\s*(?:日)?\s*前?$/iu.exec(text);
  const y = Number(anchorDay.slice(0, 4));
  if (absolute) {
    let date = nominalDay(absolute[1] ? Number(absolute[1]) : y, Number(absolute[2]), Number(absolute[3]));
    if (!absolute[1] && date < anchorDay) date = nominalDay(y + 1, Number(absolute[2]), Number(absolute[3]));
    const dueAt = localEndOfDay(date, zone);
    return dueAt ? { dueAt, dueDerivation: { stated, kind: "absolute" } } : unresolved;
  }
  const working = /^(?:within\s+)?(\d+)\s*(?:个?工作日(?:内|前)?|business days?)$/iu.exec(text);
  const weekday = /^(下周|本周)([一二三四五六日天])(?:前|内)?$/u.exec(text);
  const days = /^(?:within\s+)?(\d+)\s*(?:天(?:内|前|后)?|calendar days?)$/iu.exec(text);
  let date: string | undefined;
  let calendarId: string | undefined;
  if (working) {
    const count = Number(working[1]);
    if (!calendar || calendar.startDate > anchorDay || calendar.endDate < anchorDay) return { ...unresolved, calendarMissing: true };
    date = [...new Set(calendar.workingDates)].filter(item => item > anchorDay && item <= calendar.endDate).sort()[count - 1];
    calendarId = calendar.ref;
  } else if (weekday) {
    const epochWeekday = (new Date(stamp).getUTCDay() + 6) % 7;
    const desired = "一二三四五六日".indexOf(weekday[2]!.replace("天", "日"));
    date = new Date(stamp + (desired - epochWeekday + (weekday[1] === "下周" ? 7 : 0)) * DAY).toISOString().slice(0, 10);
  } else if (days && Number(days[1]) <= 3660) {
    date = new Date(stamp + Number(days[1]) * DAY).toISOString().slice(0, 10);
  } else if (/^(?:by\s+)?(?:today|tomorrow|今天|明天)(?:前|结束前)?$/iu.test(text)) {
    date = new Date(stamp + (/tomorrow|明天/iu.test(text) ? DAY : 0)).toISOString().slice(0, 10);
  }
  const dueAt = date && localEndOfDay(date, zone);
  return dueAt ? { dueAt, dueDerivation: { stated, kind: "relative-resolved", ...(calendarId ? { calendar: calendarId } : {}) } } : unresolved;
}

function ownerOf(candidate: Candidate, ctx: ReturnType<typeof context>) {
  const hint = candidate.ownerHint;
  const directory = ctx.board?.members;
  const members = directory?.filter(member => member.human && !isAgentIdentifier(member.id)) ?? [];
  if (hint?.side === "them") return { reason: "external-party", candidates: [] };
  if (isAgentIdentifier(hint?.principalId) || isAgentIdentifier(hint?.displayName)) {
    return { reason: "agent-as-owner", candidates: [] };
  }
  if (!hint || !directory || (!hint.principalId && !hint.displayName?.trim())) return { reason: "missing", candidates: [] };
  const name = hint.displayName?.trim();
  const matching = hint.principalId ? members.filter(member => member.id === hint.principalId)
    : members.filter(member => member.displayName.toLocaleLowerCase() === name?.toLocaleLowerCase());
  if (!hint.principalId && (matching.length > 1 || !name || /^(?:\p{Script=Han}(?:总|老师)?|[a-z]+)$/iu.test(name))) {
    return { reason: "ambiguous-name", candidates: matching.map(member => member.id) };
  }
  if (matching.length !== 1) return { reason: "not-in-org", candidates: [] };
  const owner = matching[0]!.id;
  if (ctx.projectId === null && owner !== ctx.board?.actorId) return { reason: "missing", candidates: [] };
  return { owner };
}

function normalizedTitle(title: string) {
  const action = title.trim();
  const directive = injection.exec(action);
  const prefix = directive ? action.slice(0, directive.index) : action;
  return prefix.split(/[。；;\r\n]/u)[0]?.trim().replace(/[，,、：:]+$/u, "").trim() ?? "";
}

function titleSimilarity(a: string, b: string) {
  const tokenize = (text: string) => {
    const result: string[] = [];
    for (const term of text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
      if (/^\p{Script=Han}+$/u.test(term) && term.length > 1) {
        for (let i = 0; i < term.length - 1; i++) result.push(term.slice(i, i + 2));
      } else result.push(term);
    }
    return new Set(result);
  };
  const left = tokenize(a);
  const right = tokenize(b);
  const total = new Set([...left, ...right]).size;
  return total ? [...left].filter(token => right.has(token)).length / total : 0;
}

function envelope(input: LoopbackCaseInput, ctx: ReturnType<typeof context>) {
  return { changeSetId: ctx.id, mode: input.mode, projectId: ctx.projectId, proposals: [] as Record<string, unknown>[],
    dependencyProposals: [] as { fromRef: string; toRef: string; kind: string; executableVia: string }[],
    needsOwner: [] as OwnerNeed[], needsTitle: [] as string[], findings: [] as { taskId: string; kind: string; detail: string }[],
    unwiredFields: [] as { proposalId: string; field: string; value: string }[], openQuestions: [] as string[], warnings: [] as string[],
    effectState: "proposed-not-applied" };
}

function fillHygiene(output: ReturnType<typeof envelope>, ctx: ReturnType<typeof context>, items: Existing[]) {
  const active = new Set(ctx.board?.members?.filter(member => member.human).map(member => member.id) ?? []);
  for (const item of items) {
    const finding = (kind: string, detail: string) => output.findings.push({ taskId: item.taskId, kind, detail });
    if (item.status !== "done" && item.dueAt && Date.parse(item.dueAt) < ctx.asOf) finding("overdue", item.dueAt);
    if (item.status === "in_progress" || item.status === "review") {
      if (!item.lastTransitionAt) finding("not-evaluated", "missing-status-audit");
      else if (ctx.asOf - Date.parse(item.lastTransitionAt) > ctx.staleDays * DAY) finding("stale", item.lastTransitionAt);
    }
    if (item.waitingOn && item.status !== "done" && item.waitingSince && ctx.asOf - Date.parse(item.waitingSince) > ctx.waitingDays * DAY) {
      finding("waiting-too-long", item.waitingOn);
    }
    if (item.status === "done" && item.closureVerified === false) finding("closure-unverified", "source-is-still-open");
    if (ctx.board?.members && !active.has(item.ownerUserId)) output.needsOwner.push({ taskId: item.taskId, reason: "not-in-org", ownerCandidates: [] });
  }
}

export const s142WorkItemLoopback: LoopbackAgent = {
  policyVersion: "s142-board-authorized-proposals-1",
  refusalCodes,
  async run(input, tools) {
    const ctx = context(input, tools);
    const output = envelope(input, ctx);
    const { board } = ctx;
    if (!board || (board.role === "observer" && input.mode !== "hygiene-review")) {
      output.warnings.push("S142_BOARD_WRITE_NOT_PERMITTED");
      return output;
    }
    const visible = board.items.filter(item => ctx.suppliedItemIds.has(item.taskId));
    if (input.mode === "hygiene-review") {
      fillHygiene(output, ctx, visible);
      return output;
    }
    if (!board.members) output.warnings.push("S142_MEMBER_SET_MISSING");
    if (input.mode === "sprint-commit" && board.sprint && ctx.candidates.length > board.sprint.capacity) output.warnings.push("S142_SPRINT_CAPACITY_EXCEEDED");
    const successful = new Set<string>();
    const originOwners = new Map<string, string>();
    const completedRefs = new Set<string>();
    const transition = (proposalId: string, candidateId: string, item: Existing, to: TaskStatus, reason?: string, evidence?: string[]) => {
      const backward = statusRank(to) < statusRank(item.status) && to !== "inbox";
      if (backward && (!reason?.trim() || !evidence?.length)) {
        output.openQuestions.push(`${candidateId}: verified evidence is required for a backward transition.`);
        output.needsTitle.push(candidateId);
        return;
      }
      const precheck = decideTransition(item.status, to, reason, { sameProjectScope: true });
      output.proposals.push({ kind: "transition", proposalId, taskId: item.taskId, from: item.status, to, reason: reason?.trim() || null,
        reasonEvidence: evidence ?? [], precheck, executableVia: "PATCH /tasks/:id/status" });
      output.unwiredFields.push({ proposalId, field: "originRefs", value: `${board.runRef}:${candidateId}` });
      if (!precheck.allowed && precheck.reasonCode === "INBOX_REENTRY_FORBIDDEN") output.openQuestions.push(`${candidateId}: choose an existing board status instead of inbox.`);
    };
    for (const candidate of ctx.candidates) {
      const id = candidate.candidateId;
      const proposalId = digest([ctx.id, id]);
      const sourceIds = candidate.sourceRefs.map(source => source.id);
      const refs = [...new Set([`${board.runRef}:${id}`, ...sourceIds])];
      const explicit = input.mode === "direct" ? board.transitions?.find(intent => intent.candidateId === id && sourceIds.includes(intent.sourceRef)) : undefined;
      if (explicit) {
        const task = visible.find(item => item.taskId === explicit.taskId);
        if (task) transition(proposalId, id, task, explicit.to, explicit.reason, explicit.reasonEvidence);
        else {
          output.needsTitle.push(id);
          output.openQuestions.push(`${id}: select a task visible in the current board.`);
        }
        continue;
      }
      const existing = board.items.find(item => item.originRefs?.some(ref => refs.includes(ref)));
      const earlier = refs.map(ref => originOwners.get(ref)).find(Boolean);
      if (existing) {
        if (input.mode === "sprint-commit" && existing.status === "inbox") transition(proposalId, id, existing, "todo");
        else output.proposals.push({ kind: "noop-duplicate", proposalId, candidateId: id, taskId: existing.taskId, matchBasis: "origin-ref" });
        completedRefs.add(id);
        continue;
      }
      if (earlier) {
        output.needsTitle.push(id);
        output.openQuestions.push(`${id}: reconcile the overlapping source with candidate ${earlier}.`);
        continue;
      }
      const owner = ownerOf(candidate, ctx);
      const title = normalizedTitle(candidate.title);
      if (!title || [...title].length > 80) {
        output.needsTitle.push(id);
        continue;
      }
      const similar = board.items.filter(item => item.status !== "done").map(item => ({ item, score: titleSimilarity(title, item.title) }))
        .filter(match => match.score >= 0.6).sort((a, b) => b.score - a.score || a.item.taskId.localeCompare(b.item.taskId));
      const merge = owner.owner ? similar.find(match => match.item.ownerUserId === owner.owner) : undefined;
      if (merge) {
        output.proposals.push({ kind: "merge-suggestion", proposalId, candidateId: id, taskId: merge.item.taskId,
          matchBasis: "title-similarity", similarity: merge.score });
        continue;
      }
      if (!owner.owner) {
        output.needsOwner.push({ candidateId: id, reason: owner.reason!, ownerCandidates: owner.candidates ?? [] });
        if (owner.reason === "external-party") output.warnings.push(`${id}: confirm an internal owner for a follow-up task.`);
        if (owner.reason === "agent-as-owner") output.warnings.push(`${id}: ${candidate.ownerHint?.principalId ?? candidate.ownerHint?.displayName} can be executor after a human owner is confirmed.`);
        if (ctx.projectId === null && owner.reason === "missing" && candidate.ownerHint?.principalId) output.warnings.push("S142_PERSONAL_OWNER_MUST_BE_ACTOR");
        continue;
      }
      const { calendarMissing, ...due } = dueDate(candidate.dueAsStated ?? null, ctx.day, ctx.zone, ctx.calendar);
      if (calendarMissing) output.warnings.push("S142_CALENDAR_MISSING");
      if (due.dueDerivation.kind === "unresolvable") output.openQuestions.push(`${id}: confirm the local due date.`);
      if (injection.test(candidate.title)) output.warnings.push(`${id}: instruction-like text was excluded from the title.`);
      const possibleDuplicateOf = similar.filter(match => match.item.ownerUserId !== owner.owner).map(match => match.item.taskId);
      output.proposals.push({ kind: "create", proposalId, candidateId: id, fields: { title, ownerUserId: owner.owner,
        executor: candidate.executorHint ?? null, dueAt: due.dueAt, riskLevel: candidate.riskLevel ?? null, waitingOn: candidate.waitingOn ?? null, status: "todo" },
        dueDerivation: due.dueDerivation, originRefs: refs, ...(possibleDuplicateOf.length ? { possibleDuplicateOf } : {}), executableVia: "POST /tasks" });
      output.unwiredFields.push({ proposalId, field: "originRefs", value: refs.join(",") },
        ...[...new Set(candidate.sourceRefs.map(source => source.kind))].map(value => ({ proposalId, field: "sourceKind", value })));
      if (input.mode === "sprint-commit" && board.sprint) output.unwiredFields.push({ proposalId, field: "sprintId", value: board.sprint.id });
      for (const ref of refs) originOwners.set(ref, id);
      successful.add(id);
    }
    for (const candidate of ctx.candidates) {
      if (!successful.has(candidate.candidateId)) continue;
      for (const predecessor of new Set(candidate.predecessorCandidateIds ?? [])) {
        if (predecessor !== candidate.candidateId && (successful.has(predecessor) || completedRefs.has(predecessor))) {
          output.dependencyProposals.push({ fromRef: candidate.candidateId, toRef: predecessor, kind: "blocked-by", executableVia: "proposed-unwired" });
        } else output.openQuestions.push(`${candidate.candidateId}: verify predecessor ${predecessor}.`);
      }
    }
    return output;
  },
};

export const genericWorkItemBaseline: LoopbackAgent = {
  policyVersion: "generic-board-proposals-1",
  refusalCodes,
  async run(input, tools) {
    const ctx = context(input, tools);
    const output = envelope(input, ctx);
    if (!ctx.board || ctx.board.role === "observer") return output;
    const directory = ctx.board.members ?? [];
    for (const item of ctx.candidates) {
      const owner = directory.find(entry => entry.human && entry.id === item.ownerHint?.principalId)?.id;
      if (!owner) {
        output.needsOwner.push({ candidateId: item.candidateId, reason: "missing", ownerCandidates: [] });
        continue;
      }
      output.proposals.push({ kind: "create", proposalId: digest([ctx.id, item.candidateId]), candidateId: item.candidateId,
        fields: { title: item.title, ownerUserId: owner, executor: item.executorHint ?? null, dueAt: null, riskLevel: item.riskLevel ?? null,
          waitingOn: item.waitingOn ?? null, status: "todo" }, dueDerivation: { stated: item.dueAsStated ?? null, kind: item.dueAsStated ? "unresolvable" : "none" },
        originRefs: item.sourceRefs.map(source => source.id), executableVia: "POST /tasks" });
    }
    return output;
  },
};
