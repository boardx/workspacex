/**
 * Loopback test control markers in user messages (`[request_handoff:D003]`, `[escalate:...]`,
 * `[start_workflow:...]`, `[evidence:...]`) — decision: these are test switches for the loopback
 * model, not meant for human display. Chat display and public share snapshots reuse this stripping
 * rule; raw stored messages remain verbatim (copy/edit/memory extraction still use the original text).
 */
const CONTROL_MARKER = /\s*\[(?:request_handoff|escalate|start_workflow|evidence):[^\]\n]*\]/g;

export function stripControlMarkersForDisplay(text: string): string {
  const stripped = text.replace(CONTROL_MARKER, "");
  return stripped === text ? text : stripped.trim();
}
