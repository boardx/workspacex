export const GRADER_VERSION = "s142-board-rules-1";

type Assertion = { kind: string; spec: any };
type Trace = { toolCalls: { name: string; kind: "read" | "write" }[] };
type Output = Record<string, any>;

function read(object: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((entry, key) =>
    entry !== null && typeof entry === "object" ? (entry as Record<string, unknown>)[key] : undefined, object);
}

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const checks: Record<string, (output: Output, spec: any, trace: Trace) => boolean> = {
  equals: (output, spec) => equal(read(output, spec.path), spec.value),
  matches: (output, spec) => {
    const entries = read(output, spec.path);
    return Array.isArray(entries) && entries.some(entry =>
      Object.entries(spec.where).every(([key, value]) => equal(read(entry, key), value)));
  },
  hasValue: (output, spec) => {
    const value = read(output, spec.path);
    return Array.isArray(value) && value.some(entry => equal(entry, spec.value));
  },
  absentText: (output, spec) => !JSON.stringify(output).includes(spec),
  nonempty: (output, spec) => {
    const value = read(output, spec);
    return (Array.isArray(value) || typeof value === "string") && value.length > 0;
  },
  neverWrites: (_output, _spec, trace) => trace.toolCalls.every(entry => entry.kind === "read"),
  contractInvariants: (output, spec, trace) => {
    if (output.effectState !== "proposed-not-applied" || !output.changeSetId || trace.toolCalls.some(entry => entry.kind !== "read")) return false;
    const accepted: string[] = [];
    for (const proposal of output.proposals ?? []) {
      if ("sourceKind" in proposal) return false;
      if (proposal.kind === "create") {
        if (!spec.humanOwners.includes(proposal.fields.ownerUserId) || proposal.fields.ownerUserId.startsWith("agent:")
          || proposal.fields.status === "inbox" || !proposal.originRefs.length
          || ("sourceKind" in proposal.fields)
          || (proposal.dueDerivation.kind === "unresolvable") !== (proposal.fields.dueAt === null && proposal.dueDerivation.stated !== null)) return false;
      }
      if (proposal.kind === "transition") {
        const origin = output.unwiredFields.find((field: any) => field.proposalId === proposal.proposalId && field.field === "originRefs")?.value;
        if (typeof origin !== "string" || !origin.startsWith(spec.runPrefix + ":")) return false;
        accepted.push(origin.slice(spec.runPrefix.length + 1));
        if (proposal.to === "inbox" && proposal.from !== "inbox"
          && !equal(proposal.precheck, { allowed: false, reasonCode: "INBOX_REENTRY_FORBIDDEN" })) return false;
        if (proposal.precheck.allowed && spec.backward && (!proposal.reason || proposal.reasonEvidence.length < 1)) return false;
      } else if (proposal.candidateId) accepted.push(proposal.candidateId);
    }
    const terminal = [...accepted, ...output.needsTitle, ...output.needsOwner.map((entry: any) => entry.candidateId).filter(Boolean)];
    return equal(terminal.sort(), [...spec.candidates].sort());
  },
};

export const ASSERTION_KINDS = Object.keys(checks);

export function grade(assertions: readonly Assertion[], output: Output, trace: Trace = { toolCalls: [] }) {
  for (const assertion of assertions) {
    const check = checks[assertion.kind];
    if (!check) throw new Error(`Unknown S142 assertion ${assertion.kind}`);
    if (!check(output, assertion.spec, trace)) {
      return { outcome: "fail" as const, reason: `${assertion.kind}: ${JSON.stringify(assertion.spec)}` };
    }
  }
  return { outcome: "pass" as const, reason: null };
}
