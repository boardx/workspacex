"use strict";

const { propose: proposeBase } = require("./base-proposals.cjs");
const DAY_MS = 86_400_000;
const dayString = timestamp => new Date(timestamp).toISOString().slice(0, 10);
const endOfDay = date => `${date}T23:59:59+08:00`;

function dateTimestamp(value) {
  const timestamp = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(timestamp) && dayString(timestamp) === value ? timestamp : null;
}

function resolveDeadline(stated, input, calendar) {
  const result = (kind, dueAt = null, extra = {}) => ({ dueAt, dueDerivation: { stated, kind }, ...extra });
  if (stated === null) return result("none");
  const unresolved = code => result("unresolvable", null, { code });
  const { timeZone, locale, anchorAt } = input;
  if (timeZone !== "Asia/Shanghai" || locale !== "zh-CN") return unresolved("S142_DEADLINE_UNRESOLVED");

  const formatted = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date(anchorAt));
  const numeric = Object.fromEntries(formatted.map(part => [part.type, part.value]));
  const anchorDate = `${numeric.year}-${numeric.month}-${numeric.day}`;
  const midnight = dateTimestamp(anchorDate);
  if (midnight === null) return unresolved("S142_DEADLINE_UNRESOLVED");
  const expression = stated.trim();
  const absolute = /^(?:(20\d{2})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日前$/u.exec(expression);
  if (absolute) {
    const [, year, month, day] = absolute;
    const localDate = `${year ?? numeric.year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
    if (dateTimestamp(localDate) !== null && (year || localDate >= anchorDate)) return result("absolute", endOfDay(localDate));
    return unresolved("S142_DEADLINE_UNRESOLVED");
  }
  const nextWeek = /^下周([一二三四五六日])前?$/u.exec(expression);
  if (nextWeek) {
    const weekday = "一二三四五六日".indexOf(nextWeek[1]);
    const daysPastMonday = (new Date(midnight).getUTCDay() + 6) % 7;
    const date = dayString(midnight + (7 - daysPastMonday + weekday) * DAY_MS);
    return result("relative-resolved", endOfDay(date));
  }
  const relative = /^([1-9]|[12][0-9]|30)个工作日内$/u.exec(expression);
  if (!relative) return unresolved("S142_DEADLINE_UNRESOLVED");
  if (!calendar) return unresolved("S142_CALENDAR_MISSING");
  let remaining = Number(relative[1]);
  for (let i = 1; i <= calendar.days.size; i++) {
    const date = dayString(midnight + i * DAY_MS);
    if (!calendar.days.has(date)) break;
    if (calendar.days.get(date) && --remaining === 0) {
      return { dueAt: endOfDay(date), dueDerivation: { stated, kind: "relative-resolved", calendar: calendar.ref } };
    }
  }
  return unresolved("S142_CALENDAR_INCOMPLETE");
}

function propose(input) {
  const base = proposeBase(input);
  const { workCalendar } = input;
  const calendar = workCalendar && {
    ref: workCalendar.ref,
    days: new Map(workCalendar.entries.map(({ date, working }) => [date, working])),
  };
  if (calendar && (calendar.days.size !== workCalendar.entries.length ||
      workCalendar.entries.some(({ date }) => dateTimestamp(date) === null))) throw new Error("INPUT_INVALID");
  const datesByCandidate = new Map(input.candidates.map(({ candidateId, dueAsStated }) => [candidateId, dueAsStated]));
  const deadlineQuestions = [];
  const proposals = base.proposals.map(proposal => {
    if (proposal.kind !== "draft-create") return proposal;
    const stated = datesByCandidate.get(proposal.candidateId);
    const { code, ...date } = resolveDeadline(stated, input, calendar);
    if (code) deadlineQuestions.push({ candidateId: proposal.candidateId, code, stated });
    return { ...proposal, ...date };
  });
  return { ...base, proposals, deadlineQuestions };
}

module.exports = { propose };
