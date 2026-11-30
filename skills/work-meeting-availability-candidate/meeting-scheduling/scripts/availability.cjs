"use strict";

const minute = 60_000;
const hour = 60 * minute;

function instant(value) {
  if (!/(?:Z|[+-]\d{2}:\d{2})$/u.test(value)) throw new Error("AMBIGUOUS_TIME");
  const at = Date.parse(value);
  if (!Number.isFinite(at)) throw new Error("WINDOW_INVALID");
  const midnight = Date.parse(value.slice(0, 10) + "T00:00:00Z");
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== value.slice(0, 10)) {
    throw new Error("WINDOW_INVALID");
  }
  return at;
}

function interval({ start, end }) {
  const range = { start: instant(start), end: instant(end) };
  if (range.start >= range.end) throw new Error("WINDOW_INVALID");
  return range;
}

function availability(input) {
  if (input.mode !== "propose" || input.availabilitySource !== "stated") throw new Error("CALENDAR_NOT_WIRED");
  if (input.syntheticOnly !== true) throw new Error("INPUT_INVALID");
  const { start, end } = interval(input.window);
  const now = instant(input.computedAt);
  if (end - start < hour || end - start > 21 * 24 * hour || end <= now) throw new Error("WINDOW_INVALID");
  const dateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: input.organizerTimezone,
    year: "numeric", month: "2-digit", day: "2-digit" });
  const keys = new Set(input.attendees.map(person => person.key));
  if (keys.size !== input.attendees.length ||
      !["us", "them"].every(side => input.attendees.some(person => person.side === side && person.required))) {
    throw new Error("ATTENDEE_SET_INVALID");
  }
  const required = input.attendees.filter(person => person.required)
    .map(person => ({ free: person.workingFree.map(interval), busy: person.busy.map(interval) }));
  const duration = input.durationMinutes * minute;
  const earliest = Math.max(start, now + 2 * hour);
  const grid = 15 * minute;
  const slotsByDay = new Map();
  for (let from = Math.ceil(earliest / grid) * grid; from + duration <= end; from += grid) {
    const to = from + duration;
    if (!required.every(person => person.free.some(entry => entry.start <= from && entry.end >= to) &&
      person.busy.every(entry => to <= entry.start || from >= entry.end))) continue;

    const parts = Object.fromEntries(dateFormat.formatToParts(from).map(({ type, value }) => [type, value]));
    const day = `${parts.year}-${parts.month}-${parts.day}`;
    const slots = slotsByDay.get(day) ?? [];
    if (slots.length >= 2 || (slots.length && Date.parse(slots[slots.length - 1].endUtc) > from)) continue;
    slots.push({ startUtc: new Date(from).toISOString(), endUtc: new Date(to).toISOString(), organizerLocalDate: day });
    slotsByDay.set(day, slots);
  }
  const days = [...slotsByDay.values()];
  const slots = days.slice(0, 3).map(day => day[0]);
  for (const day of days) {
    if (slots.length < 3 && day[1]) slots.push(day[1]);
  }
  slots.sort((a, b) => a.startUtc.localeCompare(b.startUtc));

  return {
    mode: "availability-only", status: slots.length ? "draft-only" : "no-common-availability",
    availabilitySource: "stated", slots, calendarVerified: false, humanApprovalGranted: false,
  };
}

module.exports = { availability };
