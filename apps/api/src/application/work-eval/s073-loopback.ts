import type { FixtureToolbox } from "./fixture-tools";
import type { LoopbackAgent } from "./loopback-agents";
import { assessGates, cutScope } from "./s073-gates";
import { commsPlan, evaluateReadout, metricsFor, plannedReadouts, rolloutPlan, scheduleOptions } from "./s073-packet";
import { dayMilliseconds, error, hash, resolveLaunch } from "./s073-sources";
import { minLeadDays, scoreTier } from "./s073/tier.mjs";
import type { Input, Regulated } from "./s073-types";

function run(input: Input, tools: FixtureToolbox, full: boolean) {
  const context = resolveLaunch(input, tools);
  if ("error" in context) return context;
  const { changes, facts, target, today, holidays, fingerprint, readout } = context;
  const userFacing = changes.filter(row => row.userFacing);
  const regulated = [...new Set<Regulated>([
    ...input.regulatedData.filter((scope): scope is Regulated => scope !== "none"),
    ...userFacing.flatMap(row => row.regulatedData ?? []),
  ])];
  const classification = scoreTier({ share: input.audience.estUserSharePct, pricingChange: input.pricingChange,
    breaking: input.breaking, regulated, changes: userFacing.map(change => full ? change : { ...change, billingPathChanged: false }) });
  const { tier, tierTrace } = classification;
  // A frozen business decision is evaluated against the same changes and jurisdictions at readout time.
  const gates = assessGates(input, changes, tier, regulated, tierTrace.monetization, facts, full);
  const metrics = metricsFor(facts, gates);
  if (!metrics) return error("E_EVIDENCE_GATE_MISMATCH");
  const cut = cutScope(changes, gates, full);
  const blocked = gates.some(gate => gate.required && gate.status === "blocked"
    && (gate.blocksChangeIds ?? []).some(id => changes.some(change => change.changeId === id && change.inScope)));
  const mustDecide = blocked && target - today < minLeadDays[tier] * dayMilliseconds;
  const readiness = blocked ? mustDecide ? "decision-required" : "no-go" : cut ? "go-with-cut" : "go";
  const digest = hash(input);
  const options = mustDecide ? scheduleOptions(tier, target, today, holidays) : undefined;
  const projected = changes.map(({ changeId, refId, userFacing, breaking, inScope }) => ({ changeId, refId, userFacing, breaking, inScope }));
  return { packetId: `launch-${fingerprint.slice(0, 20)}`, launchName: input.launchName, targetDate: input.targetDate, inputDigest: digest,
    tier, tierTrace, changes: projected, gates, readiness, ...(options ? { dateOptions: options } : {}),
    rollout: rolloutPlan(tier, metrics), commsMatrix: commsPlan(input, tier, target, holidays), readouts: plannedReadouts(metrics),
    ...(readout ? evaluateReadout(readout, metrics, full) : {}), humanDecisionRequired: mustDecide };
}

function agent(policyVersion: string, full: boolean): LoopbackAgent {
  return { policyVersion, async run(input, tools) { return run(input as unknown as Input, tools, full); } };
}
export const s073ProductLaunchLoopback = agent("s073-evidence-launch-v1", true);
export const genericProductLaunchBaseline = agent("generic-launch-readiness-v1", false);
