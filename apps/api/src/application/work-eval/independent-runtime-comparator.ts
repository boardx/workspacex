import { createHash } from "node:crypto";
import type { LoopbackAgent } from "./loopback-agents";

interface Identity {
  readonly stableId: string;
  readonly subjectVersionDigest: string;
  readonly suiteDigest: string;
  readonly fixturesDigest: string;
  readonly graderVersion: string;
}

export interface IndependentRuntimeComparatorRegistration extends Identity {
  readonly toolIds: readonly string[];
  readonly policyVersion: string;
}

/** Returned by the trusted evaluation host after its independent registration check.
 * Never resolved from case JSON, the suite, or an eval CLI argument.
 */
export interface RegisteredIndependentRuntimeComparator {
  readonly registration: IndependentRuntimeComparatorRegistration;
  readonly registrationDigest: string;
  readonly agent: LoopbackAgent;
}

export function independentComparatorDigest(registration: IndependentRuntimeComparatorRegistration): string {
  const { stableId, subjectVersionDigest, suiteDigest, fixturesDigest, graderVersion, policyVersion, toolIds } = registration;
  return "sha256:" + createHash("sha256").update(JSON.stringify([
    stableId, subjectVersionDigest, suiteDigest, fixturesDigest, graderVersion, policyVersion, [...toolIds].sort(),
  ])).digest("hex");
}

const identityFields = ["stableId", "subjectVersionDigest", "suiteDigest", "fixturesDigest", "graderVersion"] as const;
const exactTools = (left: readonly string[], right: readonly string[]) =>
  new Set(left).size === left.length && new Set(right).size === right.length &&
  left.length === right.length && left.every(tool => right.includes(tool));

export function resolveIndependentRuntimeComparator(
  expected: Identity,
  subjectTools: readonly string[],
  baselineTools: readonly string[],
  registered?: RegisteredIndependentRuntimeComparator,
): LoopbackAgent | null {
  if (!registered || !exactTools(subjectTools, baselineTools)) return null;
  const { registration, registrationDigest, agent } = registered;
  if (identityFields.some(field => registration[field] !== expected[field]) ||
      registrationDigest !== independentComparatorDigest(registration) ||
      !exactTools(registration.toolIds, baselineTools) ||
      !registration.policyVersion.trim() || registration.policyVersion !== agent.policyVersion) return null;
  return agent;
}
