/**
 * F162 -- "pick the first-triggered rule". Pure functions, no database access.
 *
 * ## What "first-triggered" means
 *
 * A single call may hit multiple rules simultaneously (user, team, model). Product needs to
 * state which specific rule blocked the call, not just a generic "limit exceeded". The rule
 * with the highest `observed / threshold` ratio reached its limit first and takes effect.
 *
 * ⚠ Semantics borrowed from phase-03 F14 (3-tier anomaly detection), without claiming F14's
 *   task-handling matrix or confidential-data downgrade ban (those require F14 sign-off).
 *
 * ## Why not "pick the strictest action"
 *
 * "Strictest" requires a total order over the four actions (block > require_approval > degrade >
 * warn), which depends on org policy rather than code. The ratio rule needs no such order and
 * yields an explainable verdict ("you reached 96% on rule X first").
 *
 * ## Deterministic tie-breaking
 *
 * Equal ratios break ties by ascending `ruleId` so identical inputs always produce the same
 * winning rule across machines.
 */

export interface EvaluableRule {
  readonly ruleId: string;
  readonly thresholdTokens: number;
  readonly observedTokens: number;
  readonly enabled: boolean;
}

export interface TriggeredRule<T extends EvaluableRule> {
  readonly rule: T;
  /** `observed / threshold`. Always >= 1 when triggered (see `pickFirstTriggered`). */
  readonly usedRatio: number;
}

/** `observed / threshold`; returns 0 if threshold is non-positive (DB CHECK blocks <= 0; avoids Infinity). */
export function usedRatio(rule: EvaluableRule): number {
  return rule.thresholdTokens > 0 ? rule.observedTokens / rule.thresholdTokens : 0;
}

/**
 * Returns the triggered rule (`observed >= threshold`) with the highest ratio, or `null` if none triggered.
 *
 * ⚠ Disabled rules are excluded. Disabling means the rule does not exist right now, not
 *   "infinite threshold" — letting it participate would risk logging a disabled rule as a blocker.
 */
export function pickFirstTriggered<T extends EvaluableRule>(
  rules: readonly T[],
): TriggeredRule<T> | null {
  const triggered = rules
    .filter((r) => r.enabled && r.thresholdTokens > 0 && r.observedTokens >= r.thresholdTokens)
    .map((rule) => ({ rule, usedRatio: usedRatio(rule) }));
  if (triggered.length === 0) return null;
  return triggered.reduce((best, cur) =>
    cur.usedRatio > best.usedRatio
      ? cur
      : cur.usedRatio < best.usedRatio
        ? best
        // Tie-breaker: ascending `ruleId` ensures deterministic results for identical inputs.
        : (cur.rule.ruleId < best.rule.ruleId ? cur : best),
  );
}

/** Exact admission ordering: counters must never round through Number. */
export interface ExactEvaluableRule {
 readonly ruleId:string; readonly thresholdTokens:bigint;
 readonly observedTokens:bigint; readonly enabled:boolean;
}
export function pickFirstTriggeredExact<T extends ExactEvaluableRule>(rules:readonly T[]):T|null {
 let best:T|null=null;
 for(const rule of rules){
  if(rule.observedTokens<0n||rule.thresholdTokens<=0n)throw new Error("INVALID_LIMIT_RULE_COUNTER");
  if(!rule.enabled||rule.observedTokens<rule.thresholdTokens)continue;
  if(best===null){best=rule;continue;}
  const left=rule.observedTokens*best.thresholdTokens,right=best.observedTokens*rule.thresholdTokens;
  if(left>right||(left===right&&rule.ruleId<best.ruleId))best=rule;
 }
 return best;
}
