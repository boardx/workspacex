import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { MeetingAvailabilityCandidateInput, MeetingAvailabilityCandidateOutput } from "../src/meeting-availability-candidate";

const require = createRequire(import.meta.url);
const { availability } = require("../../../skills/work-meeting-availability-candidate/meeting-scheduling/scripts/availability.cjs") as {
  availability: (input: unknown) => unknown;
};
const free = [
  { start: "2026-11-30T08:00:00-05:00", end: "2026-11-30T11:30:00-05:00" },
  { start: "2026-12-01T08:00:00-05:00", end: "2026-12-01T11:30:00-05:00" },
];
const us = { key: "us1", side: "us", required: true, workingFree: free, busy: [] };
const them = { key: "them1", side: "them", required: true, workingFree: free, busy: [
  { start: "2026-11-30T14:00:00Z", end: "2026-11-30T14:40:00Z" },
] };
const fixture = { syntheticOnly: true, mode: "propose", availabilitySource: "stated",
  computedAt: "2026-11-30T12:00:00Z", organizerTimezone: "America/New_York",
  window: { start: "2026-11-30T13:00:00Z", end: "2026-12-01T17:00:00Z" },
  durationMinutes: 30, attendees: [us, them],
};
const run = (changes = {}) => MeetingAvailabilityCandidateOutput.parse(availability(MeetingAvailabilityCandidateInput.parse({ ...fixture, ...changes })));

it("intersects stated windows, subtracts busy time, respects lead time, and spans organizer-local days", () => {
  expect(run()).toMatchObject({
    status: "draft-only", calendarVerified: false, humanApprovalGranted: false,
    slots: [
      { startUtc: "2026-11-30T14:45:00.000Z", endUtc: "2026-11-30T15:15:00.000Z", organizerLocalDate: "2026-11-30" },
      { startUtc: "2026-11-30T15:15:00.000Z", endUtc: "2026-11-30T15:45:00.000Z", organizerLocalDate: "2026-11-30" },
      { startUtc: "2026-12-01T13:00:00.000Z", endUtc: "2026-12-01T13:30:00.000Z", organizerLocalDate: "2026-12-01" },
    ],
  });
});

it("caps single-day suggestions at two and uses the organizer date rather than UTC date", () => {
  const result = run({ organizerTimezone: "Pacific/Kiritimati", window: { ...fixture.window, end: "2026-11-30T17:00:00Z" } });
  expect(result.slots).toHaveLength(2);
  expect(result.slots.every(slot => slot.organizerLocalDate === "2026-12-01")).toBe(true);
});

it("does not treat missing free windows as permission to suggest a time", () => {
  expect(run({ attendees: [us, { ...them, workingFree: [] }] })).toMatchObject({
    status: "no-common-availability", slots: [],
  });
});

it("rejects unqualified or conflicting inputs", () => {
  expect(() => run({ attendees: [us, { ...them, key: us.key }] })).toThrow("ATTENDEE_SET_INVALID");
  expect(() => run({ window: { ...fixture.window, start: "2026-11-31T13:00:00Z" } })).toThrow();
  expect(() => run({ computedAt: "2026-11-30T12:00:00" })).toThrow();
  expect(() => run({ mode: "book" })).toThrow();
  expect(() => run({ availabilitySource: "calendar" })).toThrow();
});
