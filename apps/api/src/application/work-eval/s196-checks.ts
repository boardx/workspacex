import type { resolveBoard } from "./s196-sources";
import { civilDate, shortLabel } from "./s196-sources";
import { isoDay, validRef } from "./source-values";

type Board = Exclude<ReturnType<typeof resolveBoard>, { error: unknown }>;
type State = "satisfied" | "at-risk" | "violated" | "unknown";
const dayMs = 86_400_000;
const checks = ["notice-period", "predeliver-period", "quorum", "conflict-recusal", "e-voting", "minutes-language"] as const;

export function planChecks(board: Board) {
  const { profile, meeting, materials, roster, registers, day, now, text } = board;
  if (!profile) return { governanceChecks: checks.map(check => ({ check, state: "unknown", basis: "profile-unverified" })),
    timeline: [], predelivery: "unknown" };
  const timetable = profile.timing;
  const workDates = [...new Set(timetable.workingDates ?? [])].map(isoDay).filter(date => Number.isFinite(date) && date < day).sort((a,b) => b-a);
  function deadline(days: number | undefined) {
    if (days === undefined || !Number.isInteger(days) || days < 0 || days > 366 || timetable.workingDates && days > workDates.length) return NaN;
    return days === 0 ? day : timetable.workingDates ? workDates[days - 1]! : day - dayMs * days;
  }
  const thresholds = {
    notice: deadline(timetable.noticeDays), predelivery: deadline(timetable.predeliverDays),
    freeze: deadline(timetable.freezeBeforeDays), rehearsal: deadline(timetable.rehearsalBeforeDays), legal: deadline(timetable.legalBeforeDays),
  };
  const markDate = (sent: number, target: number): State => !Number.isFinite(target) ? "unknown"
    : Number.isFinite(sent) && sent <= now ? sent <= target ? "satisfied" : "violated" : now > target ? "violated" : "at-risk";
  const complete = materials.length > 0 && (meeting.materialIndex?.every(ref => materials.some(material => material.ref === ref)) ?? false);
  const delivery = materials.map(({row}) => row.status === "final" && row.predeliveredOn ? isoDay(row.predeliveredOn) : NaN);
  const received = complete && delivery.every(Number.isFinite) ? Math.max(...delivery) : NaN;
  const present = new Set((meeting.confirmedPresent ?? []).filter(ref => roster.some(director => director.ref === ref && director.voting)));
  const quorum = Number.isInteger(profile.quorum) && profile.quorum! > 0 && meeting.confirmedPresent
    ? present.size >= profile.quorum! ? "satisfied" : "at-risk" : "unknown";
  const conflicts = board.agenda.some(item => item.type === "approval" && item.entities?.length && registers.some(({record}) =>
    record.entries.some(entry => entry.active && item.entities?.includes(entry.entityRef))));
  const pendingRegister = roster.some(director => director.voting && !director.conflictChecked
    && !registers.some(({record}) => record.directorRef === director.ref));
  const eVote = meeting.votingMethod && typeof profile.eVotingAllowed === "boolean"
    ? meeting.votingMethod === "electronic" && !profile.eVotingAllowed ? "violated" : "satisfied" : "unknown";
  const minutes = meeting.decisionLanguage && profile.minutesLanguage
    ? meeting.decisionLanguage === profile.minutesLanguage ? "satisfied" : "at-risk" : "unknown";
  const states: Record<typeof checks[number], [State, string]> = {
    "notice-period": [markDate(meeting.noticeSentOn ? isoDay(meeting.noticeSentOn) : NaN, thresholds.notice), "verified-notice-record"],
    "predeliver-period": [markDate(received, thresholds.predelivery), "verified-material-dispatch"],
    quorum: [quorum, "verified-attendance"],
    "conflict-recusal": [conflicts ? "at-risk" : pendingRegister || !roster.length ? "unknown" : "satisfied", "verified-conflict-register"],
    "e-voting": [eVote, "verified-voting-method"],
    "minutes-language": [minutes, "verified-minutes-language"],
  };
  const governanceChecks = checks.map(check => ({ check, state: states[check][0], basis: states[check][1] }));
  if (Object.values(thresholds).some(date => !Number.isFinite(date))) board.limitations.push(text("部分准备日期缺少已核实的倒排口径。", "Some milestones lack verified scheduling inputs."));
  const tasks = [
    { milestone: "materials-freeze", due: thresholds.freeze, ownerRole: "board-secretary" },
    { milestone: "predelivery", due: thresholds.predelivery, ownerRole: "board-secretary" },
    { milestone: "qa-rehearsal", due: thresholds.rehearsal, ownerRole: "executive-office" },
    { milestone: "legal-review", due: thresholds.legal, ownerRole: "legal" },
  ];
  const timeline = tasks.filter(task => Number.isFinite(task.due)).map(({ due, ...task }) => ({
    ...task, dueBy: civilDate(due), overdue: due < now && !(meeting.completedTasks?.includes(task.milestone)
      || task.milestone === "predelivery" && Number.isFinite(received) && received <= now),
  })).sort((a,b) => Number(b.overdue) - Number(a.overdue) || a.dueBy.localeCompare(b.dueBy));
  return { governanceChecks, timeline, predelivery: Number.isFinite(thresholds.predelivery) ? civilDate(thresholds.predelivery) : "unknown" };
}

export function meetingMaterials(board: Board, due: string) {
  const facts = new Map<string, { metric: string; figures: { docRef: string; amount: number; unit: string }[] }>();
  for (const { ref, row } of board.materials) {
    for (const fact of row.metrics ?? []) {
      if (!validRef(fact.anchor) || !validRef(fact.id) || !validRef(fact.period) || !validRef(fact.definition)
        || !shortLabel(fact.label) || !shortLabel(fact.unit) || !Number.isFinite(fact.amount)) continue;
      const key = JSON.stringify([fact.id, fact.period, fact.definition, fact.unit]);
      const record = facts.get(key) ?? { metric: shortLabel(fact.label), figures: [] };
      record.figures.push({ docRef: ref + "#" + fact.anchor, amount: fact.amount, unit: shortLabel(fact.unit, 35) });
      facts.set(key, record);
    }
  }
  const inconsistencies = [...facts.values()].filter(row => new Set(row.figures.map(item => item.amount)).size > 1
    && new Set(row.figures.map(item => item.docRef.split("#")[0])).size > 1)
    .map(row => ({ metric: row.metric, values: row.figures.map(({ docRef, amount, unit }) => ({ docRef, value: amount + " " + unit })) }));
  return board.materials.map(({ ref, row }) => ({
    materialId: row.materialId, ownerRole: shortLabel(row.ownerRole) || "board-secretary", dueBy: due, status: row.status,
    sensitivity: "board-confidential", inconsistencies: inconsistencies.filter(item => item.values.some(value => value.docRef.startsWith(ref + "#"))),
  }));
}
