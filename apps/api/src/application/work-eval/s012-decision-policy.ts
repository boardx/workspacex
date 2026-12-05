export type Reversibility = "reversible" | "costly-to-reverse" | "irreversible";
export type Certainty = "high" | "moderate" | "low" | "very-low" | "insufficient";
export type Floor = Exclude<Certainty, "insufficient"> | "assumption-only" | "unknown-present";
export type Advice = "no-recommendation" | "defer-for-information" | "recommend-conditional" | "recommend";
const strengths: Advice[] = ["no-recommendation", "defer-for-information", "recommend-conditional", "recommend"];
const floors: Floor[] = ["unknown-present", "assumption-only", "very-low", "low", "moderate", "high"];

export function weakestEvidence(values: Floor[]): Floor {
  return values.length ? values.reduce((weakest, value) => floors.indexOf(value) < floors.indexOf(weakest) ? value : weakest) : "assumption-only";
}

const ceilings: Record<Floor, Record<Reversibility, Advice>> = {
  high: { reversible: "recommend", "costly-to-reverse": "recommend", irreversible: "recommend" },
  moderate: { reversible: "recommend", "costly-to-reverse": "recommend", irreversible: "recommend" },
  low: { reversible: "recommend", "costly-to-reverse": "recommend-conditional", irreversible: "recommend-conditional" },
  "very-low": { reversible: "recommend-conditional", "costly-to-reverse": "recommend-conditional", irreversible: "defer-for-information" },
  "assumption-only": { reversible: "recommend-conditional", "costly-to-reverse": "recommend-conditional", irreversible: "defer-for-information" },
  "unknown-present": { reversible: "recommend-conditional", "costly-to-reverse": "defer-for-information", irreversible: "no-recommendation" },
};

export function adviceCeiling(floor: Floor, reversibility: Reversibility): Advice {
  return ceilings[floor][reversibility];
}
export function weakerAdvice(a: Advice, b: Advice): Advice {
  return strengths.indexOf(a) <= strengths.indexOf(b) ? a : b;
}

export type WeightedAxis = { criterionId: string; weight: number };
export type Utility = { optionId: string; values: Record<string, number> };

export function compareWeights(axes: WeightedAxis[], options: Utility[]) {
  if (options.length < 2 || options.some(option => axes.some(axis => !Number.isFinite(option.values[axis.criterionId])))) return null;
  const sum = axes.reduce((total, axis) => total + axis.weight, 0);
  if (sum <= 0) return null;
  const weights = axes.map(axis => ({ ...axis, weight: axis.weight / sum }));
  const score = (option: Utility) => weights.reduce((total, axis) => total + axis.weight * option.values[axis.criterionId]!, 0);
  const ranked = options.map(option => ({ option, score: score(option) })).sort((left, right) => right.score - left.score);
  const [leader, challenger] = ranked;
  if (!leader || !challenger || Math.abs(leader.score - challenger.score) < 1e-10) return null;
  const sensitivity = weights.map(axis => {
    const others = weights.filter(other => other.criterionId !== axis.criterionId);
    const remaining = 1 - axis.weight;
    const checkpoints = remaining < 1e-10 ? [] : ranked.slice(1).flatMap(({ option }) => {
      const focus = leader.option.values[axis.criterionId]! - option.values[axis.criterionId]!;
      const rest = others.reduce((total, other) =>
        total + other.weight * (leader.option.values[other.criterionId]! - option.values[other.criterionId]!), 0) / remaining;
      const pivot = -rest / (focus - rest);
      if (!Number.isFinite(pivot) || pivot <= 0 || pivot >= 1) return [];
      return [pivot - axis.weight];
    }).sort((left, right) => Math.abs(left) - Math.abs(right));
    const flipPoint = checkpoints[0] === undefined ? null : Number(checkpoints[0].toFixed(8));
    return { criterionId: axis.criterionId, flipPoint, fragile: flipPoint !== null && Math.abs(flipPoint) < 0.1 };
  });
  return { optionId: leader.option.optionId, sensitivity };
}
