const dayMs = 86_400_000;
const dayMinutes = 1_440;
export const scriptVersion = "1.0.0";

export function isMature(subject, cutoff, days) {
  return Date.parse(subject.joinedAt) + days * dayMs <= Date.parse(cutoff);
}

export function observedMinutes(subject, cutoff) {
  return (Date.parse(cutoff) - Date.parse(subject.joinedAt)) / 60_000;
}

export function reaches(subject, candidate, cutoff, after = 0) {
  const limit = Math.min(observedMinutes(subject, cutoff), candidate.windowDays * dayMinutes);
  const matching = subject.events.filter(row => row.event === candidate.event && row.minute >= after && row.minute < limit);
  if (matching.length < candidate.threshold) return false;
  if (!candidate.accountRule) return true;
  return new Set(matching.flatMap(row => row.pseudonym ? [row.pseudonym] : [])).size >= candidate.accountRule.minUsers;
}

function retained(subject, windowDays, retention) {
  const start = retention.horizonDays * dayMinutes;
  const end = start + windowDays * dayMinutes;
  const count = subject.events.filter(event => event.event === retention.event && event.minute >= start && event.minute < end).length;
  return count >= (retention.activeRule === "any" ? 1 : retention.activeRule.minCount);
}

function wilson(success, denominator) {
  const z = 1.959963984540054;
  const ratio = success / denominator;
  const center = (ratio + z * z / (2 * denominator)) / (1 + z * z / denominator);
  const radius = z * Math.sqrt(ratio * (1 - ratio) / denominator + z * z / (4 * denominator ** 2)) / (1 + z * z / denominator);
  return [center - radius, center + radius];
}

export function scoreCandidate(subjects, candidate, retention, cutoff, k) {
  const maturity = candidate.windowDays + retention.horizonDays;
  const eligible = subjects.filter(subject => isMature(subject, cutoff, maturity));
  const result = { candidate, eligible: eligible.length, censored: subjects.length - eligible.length };
  if (!eligible.length) return { ...result, reason: "small-cell" };
  let both = 0;
  let reachedOnly = 0;
  let retainedOnly = 0;
  let neither = 0;
  for (const subject of eligible) {
    const reach = reaches(subject, candidate, cutoff);
    const retain = retained(subject, candidate.windowDays, retention);
    if (reach && retain) both++;
    else if (reach) reachedOnly++;
    else if (retain) retainedOnly++;
    else neither++;
  }
  const reached = both + reachedOnly;
  const notReached = retainedOnly + neither;
  const coverage = reached / eligible.length;
  if (coverage > .85) return { ...result, reason: "bar-too-low" };
  if (coverage < .15) return { ...result, reason: "bar-too-high" };
  if (eligible.length < 5 * k || Math.min(both, reachedOnly, retainedOnly, neither) < k) return { ...result, reason: "small-cell" };
  const retainedIfReached = both / reached;
  const retainedIfNot = retainedOnly / notReached;
  const lift = retainedIfReached - retainedIfNot;
  const [aLow, aHigh] = wilson(both, reached);
  const [bLow, bHigh] = wilson(retainedOnly, notReached);
  const low = lift - Math.hypot(retainedIfReached - aLow, bHigh - retainedIfNot);
  const high = lift + Math.hypot(aHigh - retainedIfReached, retainedIfNot - bLow);
  if (low <= 0) return { ...result, reason: "no-lift" };
  const precision = retainedIfReached;
  const recall = both / (both + retainedOnly);
  const f1 = 2 * precision * recall / (precision + recall);
  return { ...result, evidence: { coverage, retainedIfReached, retainedIfNot, lift: lift * 100, liftCi95: [low * 100, high * 100], precision, recall, f1 } };
}

export function median(values) {
  if (!values.length) return null;
  const ordered = [...values].sort((a, b) => a - b);
  const half = Math.floor(ordered.length / 2);
  return ordered.length % 2 ? ordered[half] : (ordered[half - 1] + ordered[half]) / 2;
}

export function experimentDirection(test) {
  if (!test || test.pValue > test.alpha) return 0;
  if (test.ciLow > 0) return 1;
  if (test.ciHigh < 0) return -1;
  return 0;
}
