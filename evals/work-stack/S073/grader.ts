import { isDeepStrictEqual } from "node:util";

export const GRADER_VERSION = "s073-rules-1.1.0";

type Assertion = { kind: string; spec: unknown };
type Result = { outcome: "pass" | "fail"; reason: string | null };

function lookup(value: unknown, path: string): unknown {
  for (const segment of path.split(".")) {
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, segment)) return undefined;
    value = (value as Record<string, unknown>)[segment];
  }
  return value;
}

type Trace = { toolCalls: { kind: string }[] };
type Report = { tier: number; tierTrace: { reach: number; monetization: number; migration: number; regulatory: number; total: number };
  targetDate: string; changes: { changeId: string; inScope: boolean }[]; readiness: string; humanDecisionRequired: boolean;
  dateOptions?: { option: string; rank: number; newDate?: string }[];
  gates: { required: boolean; status: string; evidenceIds: string[]; blocksChangeIds?: string[] }[];
  rollout: { rollbackTrigger: string; observeHours: number }[];
  commsMatrix: { mustKnow: string[] }[]; readouts: { metric: string }[] };
function validReport(output: unknown, input: unknown) {
  const packet = output as Report;
  if (!packet?.tierTrace || !packet.gates || !packet.changes || !packet.rollout || !packet.commsMatrix || !packet.readouts) return false;
  const { reach, monetization, migration, regulatory, total } = packet.tierTrace;
  if ([reach, monetization, migration, regulatory].some(value => !Number.isInteger(value) || value < 0 || value > 3)
    || total !== reach + monetization + migration + regulatory || packet.tier !== (total >= 9 ? 1 : total >= 6 ? 2 : total >= 3 ? 3 : 4)) return false;
  const decision = packet.readiness === "decision-required";
  if (decision !== !!packet.dateOptions || decision !== packet.humanDecisionRequired || packet.targetDate !== (input as Report).targetDate) return false;
  if (packet.dateOptions && (!isDeepStrictEqual(packet.dateOptions.map(row => row.option), ["cut-scope", "downgrade-tier", "slip-date"])
    || packet.dateOptions.some((row, index) => row.rank !== index + 1 || row.option === "slip-date" && !(row.newDate && row.newDate > packet.targetDate)))) return false;
  const blockers = packet.gates.filter(row => row.required && row.status === "blocked");
  const active = blockers.some(row => !row.blocksChangeIds?.length || row.blocksChangeIds.some(id =>
    packet.changes.some(change => change.changeId === id && change.inScope)));
  if ((packet.readiness === "go") !== (blockers.length === 0) || packet.readiness === "go-with-cut" && (active || blockers.length === 0)) return false;
  if (packet.gates.some(row => row.status === "pass" && !row.evidenceIds.length)
    || packet.tier <= 2 && packet.rollout.length < 2 || packet.rollout.some(row => !row.rollbackTrigger || row.observeHours < 24)) return false;
  return packet.commsMatrix.every(row => row.mustKnow.every(text => [...text].length <= 120))
    && !packet.readouts.some(row => /impression|media.mention|page.view/iu.test(row.metric));
}

export const ASSERTION_KINDS = ["equals", "at-most", "absent", "includes", "includes-fields", "not-equals",
  "contains-text", "excludes-pattern", "integrity", "read-only"];

export function grade(assertions: readonly Assertion[], output: unknown, trace: Trace): Result {
  for (const { kind, spec } of assertions) {
    const { path, value } = spec as { path: string; value?: unknown };
    const actual = path ? lookup(output, path) : output;
    let pass: boolean;
    switch (kind) {
      case "equals": pass = isDeepStrictEqual(actual, value); break;
      case "at-most": pass = typeof actual === "number" && typeof value === "number" && actual <= value; break;
      case "absent": pass = actual === undefined; break;
      case "includes": pass = Array.isArray(actual) && actual.some(entry => isDeepStrictEqual(entry, value)); break;
      case "includes-fields":
        pass = Array.isArray(actual) && value !== null && typeof value === "object"
          && actual.some(entry => Object.entries(value).every(([key, expected]) => isDeepStrictEqual(lookup(entry, key), expected)));
        break;
      case "not-equals": pass = !isDeepStrictEqual(actual, value); break;
      case "contains-text": pass = JSON.stringify(actual ?? null).includes(String(value)); break;
      case "excludes-pattern": pass = !new RegExp(String(value), "iu").test(JSON.stringify(actual ?? null)); break;
      case "integrity": pass = validReport(output, value); break;
      case "read-only": pass = trace.toolCalls.every(row => row.kind === "read"); break;
      default: throw new Error(`Unrecognized assertion: ${kind}`);
    }
    if (!pass) return { outcome: "fail", reason: `${kind}: ${path}` };
  }
  return { outcome: "pass", reason: null };
}
