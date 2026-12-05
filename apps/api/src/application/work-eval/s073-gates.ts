import { validMeasurement } from "./s073-sources";
import { gateIds, type EvidenceFact, type Gate, type GateId, type Input, type ReadChange, type Regulated, type Tier } from "./s073-types";

type Rule = { kind: EvidenceFact["kind"]; roles: EvidenceFact["role"][]; missing: string };
const legal = (missing: string): Rule => ({ kind: "legal-signoff", roles: ["legal", "compliance"], missing });
const rules: Record<GateId, Rule> = {
  "G-STAKEHOLDER": { kind: "stakeholder-signoff", roles: ["owner"], missing: "Owner approval for this frozen release scope." },
  "G-POSITIONING": { kind: "positioning", roles: ["owner"], missing: "A reviewed positioning reference tied to this release." },
  "G-DOCS": { kind: "docs", roles: ["owner", "support", "engineer"], missing: "A reviewed customer-facing documentation reference." },
  "G-SUPPORT": { kind: "support-readiness", roles: ["support"], missing: "The support playbook and prepared ticket routing." },
  "G-ROLLBACK": { kind: "rollback-drill", roles: ["engineer"], missing: "Evidence of a rehearsed rollback for this scope." },
  "G-METRICS": { kind: "metrics-plan", roles: ["analytics"], missing: "Behavior metrics, baseline references, and numeric guardrails." },
  "G-PRICING-LEGAL": legal("A reviewed price and terms sign-off from legal or compliance."),
  "G-CN-ICP": legal("A signed review of the new site or domain's filing evidence."),
  "G-CN-ALGO-FILING": legal("A signed review of the public AI or recommendation feature's filing evidence."),
  "G-CN-PIPL": legal("A signed review of notice, consent and data handling in China."),
  "G-US-CLAIMS": legal("Signed substantiation for the proposed public claims."),
  "G-US-ACCESSIBILITY": legal("Signed accessibility review for this public release."),
  "G-US-PRIVACY": legal("A signed review of US privacy disclosures and applicable opt-outs."),
};

function ruleApplies(gate: GateId, input: Input, tier: Tier, changes: ReadChange[], regulated: Regulated[], monetization: number) {
  const cn = input.jurisdictions.includes("CN");
  const us = input.jurisdictions.includes("US");
  switch (gate) {
    case "G-POSITIONING":
    case "G-SUPPORT": return tier <= 2;
    case "G-STAKEHOLDER":
    case "G-DOCS":
    case "G-METRICS": return tier <= 3;
    case "G-ROLLBACK": return tier <= 2 || input.breaking || changes.some(change => change.breaking || change.requiresMigration || change.requiresForcedMigration);
    case "G-PRICING-LEGAL": return monetization >= 2;
    case "G-CN-ICP": return cn && changes.some(change => change.newDomain);
    case "G-CN-ALGO-FILING": return cn && changes.some(change => change.publicGenerativeAI || change.publicRecommendation);
    case "G-CN-PIPL": return cn && regulated.length > 0;
    case "G-US-PRIVACY": return us && regulated.length > 0;
    case "G-US-ACCESSIBILITY": return us && tier <= 2 && changes.some(change => change.publicWeb);
    case "G-US-CLAIMS": return us && changes.some(change => change.publicClaim);
  }
}

function legitimate(proof: EvidenceFact, rule: Rule, requiresRestore: boolean, full: boolean) {
  if (proof.kind !== rule.kind || !rule.roles.includes(proof.role) || proof.ready !== true) return false;
  if (proof.kind === "legal-signoff" || proof.kind === "stakeholder-signoff") return proof.signed === true;
  if (proof.kind === "support-readiness") return proof.checks?.runbook === true && proof.checks.ticketRouting === true;
  if (proof.kind === "rollback-drill") return proof.checks?.exercised === true && (!requiresRestore || !full || proof.checks.dataRestoreExercised === true);
  if (proof.kind === "metrics-plan") {
    const rows = proof.measures ?? [];
    return rows.every(validMeasurement) && new Set(rows.map(row => row.metric)).size === rows.length
      && ["guardrail", "activation", "retention"].every(kind => rows.some(row => row.kind === kind));
  }
  return true;
}

export function assessGates(input: Input, changes: ReadChange[], tier: Tier, regulated: Regulated[], monetization: number,
  facts: EvidenceFact[], full: boolean): Gate[] {
  const visible = changes.filter(change => change.userFacing);
  return gateIds.map(gateId => {
    const linked = visible.filter(change => change.gateIds?.includes(gateId));
    const applies = ruleApplies(gateId, input, tier, visible, regulated, monetization);
    const required = applies || linked.length > 0;
    if (!required) return { gateId, required, status: "n/a", evidenceIds: [] };
    // Explicit scope linkage is used only for non-global delivery gates.
    const linkedOnly = linked.length > 0 && (!applies || gateId === "G-DOCS");
    const coverage = linkedOnly ? linked : visible;
    const restore = gateId === "G-ROLLBACK" && (input.breaking || coverage.some(change => change.breaking
      || change.requiresMigration || change.requiresForcedMigration));
    const accepted = facts.filter(fact => fact.gateId === gateId && legitimate(fact, rules[gateId], restore, full));
    const missing = coverage.filter(change => !accepted.some(fact => !fact.changeIds || fact.changeIds.includes(change.changeId)));
    const evidenceIds = accepted.filter(fact => !fact.changeIds || coverage.some(change => fact.changeIds?.includes(change.changeId)))
      .map(fact => fact.evidenceId).sort();
    return { gateId, required, evidenceIds, status: missing.length ? "blocked" : "pass",
      ...(missing.length ? { missing: restore ? "A rollback exercise that proves data restoration; a feature toggle alone is insufficient." : rules[gateId].missing,
        blocksChangeIds: missing.map(change => change.changeId) } : {}) };
  });
}

export function cutScope(changes: ReadChange[], gates: Gate[], full: boolean) {
  const blocked = gates.filter(gate => gate.required && gate.status === "blocked");
  if (!full || !blocked.length || blocked.some(gate => gate.gateId !== "G-DOCS"
    && !(gate.gateId === "G-SUPPORT" && gate.blocksChangeIds?.length === 1))) return false;
  const removable = new Set(blocked.flatMap(gate => gate.blocksChangeIds ?? []));
  if (!removable.size || changes.some(change => removable.has(change.changeId) && (!change.safelyDeferrable || change.breaking
    || change.billing || change.requiresMigration || change.requiresForcedMigration || change.billingPathChanged || change.regulatedData?.length
    || change.newDomain || change.newJurisdiction || change.publicGenerativeAI || change.publicRecommendation))) return false;
  const remaining = changes.filter(change => change.inScope && !removable.has(change.changeId));
  if (!remaining.length || remaining.some(change => change.dependsOn?.some(id => removable.has(id)))) return false;
  for (const change of changes) if (removable.has(change.changeId)) change.inScope = false;
  return true;
}
