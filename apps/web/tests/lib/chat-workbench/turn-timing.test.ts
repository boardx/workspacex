import { afterEach, expect, it, vi } from "vitest";
import { trackTurnTiming } from "@/lib/chat-workbench/turn-timing";

afterEach(() => vi.restoreAllMocks());

function turn() {
  const measure = vi.spyOn(performance, "measure");
  const track = trackTurnTiming(performance.now());
  const names = () => measure.mock.calls.map(([name]) => name);
  const status = (value: "succeeded" | "failed" | "cancelled") => track.event({
    kind: "status", status: value, runId: "A", seq: 1, emittedAt: new Date().toISOString(),
  });
  track.dispatch();
  return { track, names, status };
}

it("records late AG-UI answer text once after execution succeeds for the same run", () => {
  const { track, names, status } = turn();
  status("succeeded");
  status("succeeded");
  track.first("unrelated", "B");
  track.first("unbound", null);
  track.first("  ", "A");
  expect(names()).toEqual(["chat.turn.submit", "chat.turn.complete"]);
  track.first("42", "A");
  track.first("42", "A");
  expect(names()).toEqual(["chat.turn.submit", "chat.turn.complete", "chat.turn.first-text"]);
});

it.each(["failed", "cancelled"] as const)("ignores late frames after %s", value => {
  const { track, names, status } = turn();
  status(value);
  track.first("42", "A");
  expect(names()).toEqual(["chat.turn.submit", "chat.turn.complete"]);
});

it("does not double-count streaming text when the final answer arrives", () => {
  const { track, names, status } = turn();
  track.first("4", null);
  status("succeeded");
  track.first("42", "A");
  expect(names()).toEqual(["chat.turn.submit", "chat.turn.first-text", "chat.turn.complete"]);
});
