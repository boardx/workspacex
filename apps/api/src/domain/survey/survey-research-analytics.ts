/**
 * User Research Rounds 1-4: Survey Response Analytics, Conditional Logic Graph Validator,
 * Anti-Spam / Response Quality Guard, Safe CSV Export, and K-Anonymity Cross-Tabulation.
 */
import { createHash } from "node:crypto";

export type ResearchSurveyQuestionKind = "single_choice" | "multi_choice" | "scale" | "nps" | "text" | "number";

export interface SurveyOptionSpec {
  readonly id: string;
  readonly label: string;
}

export interface SurveyJumpRule {
  readonly whenOptionId: string;
  readonly targetQuestionId: string;
}

export interface SurveyQuestionSpec {
  readonly id: string;
  readonly title: string;
  readonly type: ResearchSurveyQuestionKind;
  readonly required: boolean;
  readonly options?: readonly SurveyOptionSpec[];
  readonly min?: number;
  readonly max?: number;
  readonly jumpRules?: readonly SurveyJumpRule[];
}

export interface SurveySubmissionRecord {
  readonly id: string;
  readonly analysis: "included" | "excluded";
  readonly completed: boolean;
  readonly durationSec: number;
  readonly answers: Readonly<Record<string, unknown>>;
}

export interface NpsSummary {
  readonly promoters: number;
  readonly passives: number;
  readonly detractors: number;
  readonly total: number;
  readonly score: number;
}

export interface ScaleQuestionStat {
  readonly count: number;
  readonly mean: number;
  readonly stdDev: number;
  readonly top2BoxRate: number;
}

export interface FunnelStep {
  readonly questionId: string;
  readonly answeredCount: number;
  readonly dropOffRate: number;
}

export interface SurveyResponseAnalytics {
  readonly validCount: number;
  readonly excludedCount: number;
  readonly completedCount: number;
  readonly completionRate: number;
  readonly avgDurationSec: number;
  readonly medianDurationSec: number;
  readonly p90DurationSec: number;
  readonly hasSufficientData: boolean;
  readonly nps: NpsSummary | null;
  readonly scaleStats: Readonly<Record<string, ScaleQuestionStat>>;
  readonly choiceDistributions: Readonly<Record<string, Readonly<Record<string, { count: number; pct: number }>>>>;
  readonly funnel: readonly FunnelStep[];
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (idx - lo);
}

function isAnswered(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/** Round 1: Survey Response Analytics Engine (strictly excludes `analysis === 'excluded'`). */
export function computeSurveyResponseAnalytics(
  questions: readonly SurveyQuestionSpec[],
  submissions: readonly SurveySubmissionRecord[],
): SurveyResponseAnalytics {
  const valid = submissions.filter((s) => s.analysis !== "excluded");
  const excludedCount = submissions.length - valid.length;
  const completed = valid.filter((s) => s.completed);
  const validCount = valid.length;
  const completedCount = completed.length;
  const completionRate = validCount > 0 ? completedCount / validCount : 0;

  const durations = completed
    .map((s) => s.durationSec)
    .filter((d) => Number.isFinite(d) && d >= 0)
    .sort((a, b) => a - b);
  const avgDurationSec = durations.length > 0
    ? durations.reduce((sum, d) => sum + d, 0) / durations.length
    : 0;
  const medianDurationSec = percentile(durations, 0.5);
  const p90DurationSec = percentile(durations, 0.9);

  // NPS calculation
  const npsQuestion = questions.find((q) => q.type === "nps");
  let nps: NpsSummary | null = null;
  if (npsQuestion) {
    const scores = valid
      .map((s) => Number(s.answers[npsQuestion.id]))
      .filter((n) => Number.isFinite(n) && n >= 0 && n <= 10);
    if (scores.length > 0) {
      let promoters = 0;
      let passives = 0;
      let detractors = 0;
      for (const score of scores) {
        if (score >= 9) promoters++;
        else if (score >= 7) passives++;
        else detractors++;
      }
      nps = {
        promoters,
        passives,
        detractors,
        total: scores.length,
        score: Math.round(((promoters - detractors) / scores.length) * 100),
      };
    }
  }

  // Scale / Likert statistics
  const scaleStats: Record<string, ScaleQuestionStat> = {};
  for (const q of questions) {
    if (q.type !== "scale") continue;
    const min = q.min ?? 1;
    const max = q.max ?? 5;
    const nums = valid
      .map((s) => Number(s.answers[q.id]))
      .filter((n) => Number.isFinite(n) && n >= min && n <= max);
    if (nums.length === 0) continue;
    const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
    const variance = nums.reduce((acc, v) => acc + (v - mean) ** 2, 0) / nums.length;
    const top2Threshold = Math.max(min, max - 1);
    const top2Count = nums.filter((n) => n >= top2Threshold).length;
    scaleStats[q.id] = {
      count: nums.length,
      mean,
      stdDev: Math.sqrt(variance),
      top2BoxRate: top2Count / nums.length,
    };
  }

  // Choice distributions
  const choiceDistributions: Record<string, Record<string, { count: number; pct: number }>> = {};
  for (const q of questions) {
    if (q.type !== "single_choice" && q.type !== "multi_choice") continue;
    const counts: Record<string, number> = {};
    let answered = 0;
    for (const s of valid) {
      const val = s.answers[q.id];
      if (!isAnswered(val)) continue;
      answered++;
      const selected = Array.isArray(val) ? val : [val];
      for (const item of selected) {
        const key = String(item);
        counts[key] = (counts[key] ?? 0) + 1;
      }
    }
    const dist: Record<string, { count: number; pct: number }> = {};
    for (const [opt, count] of Object.entries(counts)) {
      dist[opt] = { count, pct: answered > 0 ? count / answered : 0 };
    }
    choiceDistributions[q.id] = dist;
  }

  // Drop-off funnel
  const funnel: FunnelStep[] = questions.map((q) => {
    const answeredCount = valid.filter((s) => isAnswered(s.answers[q.id])).length;
    return {
      questionId: q.id,
      answeredCount,
      dropOffRate: validCount > 0 ? 1 - answeredCount / validCount : 0,
    };
  });

  return {
    validCount,
    excludedCount,
    completedCount,
    completionRate,
    avgDurationSec,
    medianDurationSec,
    p90DurationSec,
    hasSufficientData: validCount >= 1,
    nps,
    scaleStats,
    choiceDistributions,
    funnel,
  };
}

function sanitizeCsvCell(raw: unknown): string {
  const str = raw === undefined || raw === null
    ? ""
    : Array.isArray(raw)
      ? raw.join("; ")
      : String(raw);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/** Round 1: Safe RFC-4180 CSV export with formula-injection neutralization and excluded-row filtering. */
export function exportSurveyResponsesCsv(
  questions: readonly SurveyQuestionSpec[],
  submissions: readonly SurveySubmissionRecord[],
): string {
  const valid = submissions.filter((s) => s.analysis !== "excluded");
  const header = ["response_id", "completed", "duration_sec", ...questions.map((q) => q.id)].map(sanitizeCsvCell).join(",");
  const rows = valid.map((s) =>
    [s.id, s.completed ? "true" : "false", s.durationSec, ...questions.map((q) => s.answers[q.id])]
      .map(sanitizeCsvCell)
      .join(","),
  );
  return `${[header, ...rows].join("\n")}\n`;
}

export type SurveyLogicIssueCode =
  | "DUPLICATE_QUESTION_ID"
  | "DUPLICATE_OPTION_ID"
  | "INSUFFICIENT_OPTIONS"
  | "INVALID_SCALE_BOUNDS"
  | "SELF_LOOP"
  | "DANGLING_TARGET"
  | "BACKWARD_JUMP"
  | "UNKNOWN_OPTION_REF"
  | "CYCLE_DETECTED"
  | "UNREACHABLE_QUESTION";

export interface SurveyLogicIssue {
  readonly code: SurveyLogicIssueCode;
  readonly severity: "error" | "warning";
  readonly questionId: string;
  readonly message: string;
}

export interface SurveyLogicValidationResult {
  readonly valid: boolean;
  readonly issues: readonly SurveyLogicIssue[];
  readonly estimatedSeconds: number;
  readonly readinessScore: number;
}

/** Round 2: Survey Conditional Logic & Skip-Branch Graph Validator. */
export function validateSurveyLogicGraph(questions: readonly SurveyQuestionSpec[]): SurveyLogicValidationResult {
  const issues: SurveyLogicIssue[] = [];
  const indexById = new Map<string, number>();

  for (let i = 0; i < questions.length; i++) {
    const q = questions[i]!;
    if (indexById.has(q.id)) {
      issues.push({ code: "DUPLICATE_QUESTION_ID", severity: "error", questionId: q.id, message: `Duplicate question ID: ${q.id}` });
    } else {
      indexById.set(q.id, i);
    }

    if (q.type === "single_choice" || q.type === "multi_choice") {
      const opts = q.options ?? [];
      if (opts.length < 2) {
        issues.push({ code: "INSUFFICIENT_OPTIONS", severity: "error", questionId: q.id, message: "Choice question requires at least 2 options" });
      }
      const seenOpt = new Set<string>();
      for (const opt of opts) {
        if (seenOpt.has(opt.id)) {
          issues.push({ code: "DUPLICATE_OPTION_ID", severity: "error", questionId: q.id, message: `Duplicate option ID: ${opt.id}` });
        }
        seenOpt.add(opt.id);
      }
    }

    if (q.type === "scale" || q.type === "nps") {
      const min = q.min ?? (q.type === "nps" ? 0 : 1);
      const max = q.max ?? (q.type === "nps" ? 10 : 5);
      if (min >= max) {
        issues.push({ code: "INVALID_SCALE_BOUNDS", severity: "error", questionId: q.id, message: `Invalid scale bounds: ${min} >= ${max}` });
      }
    }
  }

  // Adjacency for cycle & reachability analysis
  const jumpAdj = new Map<string, string[]>();
  const flowAdj = new Map<string, Set<string>>();

  for (let i = 0; i < questions.length; i++) {
    const q = questions[i]!;
    const validOptions = new Set((q.options ?? []).map((o) => o.id));
    const jumps = q.jumpRules ?? [];
    const targets: string[] = [];
    const flowTargets = new Set<string>();
    const optionsWithJump = new Set<string>();

    for (const rule of jumps) {
      if (validOptions.size > 0 && !validOptions.has(rule.whenOptionId)) {
        issues.push({ code: "UNKNOWN_OPTION_REF", severity: "error", questionId: q.id, message: `Unknown option ID in jump rule: ${rule.whenOptionId}` });
      } else {
        optionsWithJump.add(rule.whenOptionId);
      }
      if (rule.targetQuestionId === q.id) {
        issues.push({ code: "SELF_LOOP", severity: "error", questionId: q.id, message: "Question cannot jump to itself" });
        continue;
      }
      const targetIdx = indexById.get(rule.targetQuestionId);
      if (targetIdx === undefined) {
        issues.push({ code: "DANGLING_TARGET", severity: "error", questionId: q.id, message: `Jump target does not exist: ${rule.targetQuestionId}` });
        continue;
      }
      if (targetIdx < i) {
        issues.push({ code: "BACKWARD_JUMP", severity: "error", questionId: q.id, message: `Backward jump from ${q.id} to ${rule.targetQuestionId}` });
      }
      targets.push(rule.targetQuestionId);
      flowTargets.add(rule.targetQuestionId);
    }

    // Default fall-through to next question unless ALL options explicitly jump away
    const allOptionsJump = validOptions.size > 0 && optionsWithJump.size === validOptions.size;
    if (i + 1 < questions.length && !allOptionsJump) {
      flowTargets.add(questions[i + 1]!.id);
    }
    jumpAdj.set(q.id, targets);
    flowAdj.set(q.id, flowTargets);
  }

  // Cycle detection on jump graph via DFS
  const color = new Map<string, 0 | 1 | 2>();
  const dfs = (node: string) => {
    color.set(node, 1);
    for (const next of jumpAdj.get(node) ?? []) {
      const c = color.get(next) ?? 0;
      if (c === 1) {
        issues.push({ code: "CYCLE_DETECTED", severity: "error", questionId: node, message: `Cycle detected involving ${node} -> ${next}` });
      } else if (c === 0) {
        dfs(next);
      }
    }
    color.set(node, 2);
  };
  for (const q of questions) {
    if ((color.get(q.id) ?? 0) === 0) dfs(q.id);
  }

  // Reachability from first question
  if (questions.length > 0) {
    const visited = new Set<string>();
    const stack = [questions[0]!.id];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      if (visited.has(cur)) continue;
      visited.add(cur);
      for (const next of flowAdj.get(cur) ?? []) {
        if (!visited.has(next)) stack.push(next);
      }
    }
    for (const q of questions) {
      if (!visited.has(q.id)) {
        issues.push({ code: "UNREACHABLE_QUESTION", severity: "warning", questionId: q.id, message: `Question ${q.id} is unreachable` });
      }
    }
  }

  const estimatedSeconds = questions.reduce((sum, q) => {
    if (q.type === "text") return sum + 25;
    if (q.type === "multi_choice") return sum + 12;
    return sum + 8;
  }, 0);

  const errorCount = issues.filter((i) => i.severity === "error").length;
  const warningCount = issues.filter((i) => i.severity === "warning").length;
  const readinessScore = Math.max(0, 100 - errorCount * 20 - warningCount * 8);

  return {
    valid: errorCount === 0,
    issues,
    estimatedSeconds,
    readinessScore,
  };
}

export type SubmissionQualityFlag =
  | "SPEEDER"
  | "STRAIGHT_LINING"
  | "GIBBERISH_TEXT"
  | "MISSING_REQUIRED"
  | "OUT_OF_RANGE"
  | "ANONYMOUS_PII_DETECTED"
  | "DUPLICATE_RESPONSE"
  | "INVALID_DURATION";

export interface SubmissionQualityAudit {
  readonly flags: readonly SubmissionQualityFlag[];
  readonly qualityScore: number;
  readonly recommendExclude: boolean;
  readonly fingerprint: string;
}

const PII_EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const PII_PHONE_RE = /(?:\+?\d{1,3}[\s-]?)?(?:1[3-9]\d{9}|\d{3}[\s-]\d{3,4}[\s-]\d{4})/;

function isGibberish(text: string): boolean {
  const clean = text.trim();
  if (clean.length < 8) return false;
  if (/(.)\1{5,}/.test(clean)) return true;
  if (/^([a-z]{2,5})\1{2,}$/i.test(clean.replace(/\s+/g, ""))) return true;
  return false;
}

/** Round 3: Survey Response Quality & Anti-Spam Guard. */
export function auditSurveySubmissionQuality(
  questions: readonly SurveyQuestionSpec[],
  submission: SurveySubmissionRecord,
  options: { anonymous?: boolean; seenFingerprints?: Set<string> } = {},
): SubmissionQualityAudit {
  const flags: SubmissionQualityFlag[] = [];
  let penalty = 0;

  if (!Number.isFinite(submission.durationSec) || submission.durationSec < 0) {
    flags.push("INVALID_DURATION");
    penalty += 30;
  } else {
    const minReasonableSec = Math.max(5, questions.length * 2.5);
    if (submission.completed && submission.durationSec < minReasonableSec) {
      flags.push("SPEEDER");
      penalty += 30;
    }
  }

  const scaleValues: number[] = [];
  let hasMissingRequired = false;
  let hasOutOfRange = false;
  let hasGibberish = false;
  let hasAnonymousPii = false;

  for (const q of questions) {
    const val = submission.answers[q.id];
    if (submission.completed && q.required && !isAnswered(val)) {
      hasMissingRequired = true;
    }
    if (!isAnswered(val)) continue;

    if (q.type === "scale" || q.type === "nps" || q.type === "number") {
      const num = Number(val);
      const min = q.min ?? (q.type === "nps" ? 0 : q.type === "scale" ? 1 : -Infinity);
      const max = q.max ?? (q.type === "nps" ? 10 : q.type === "scale" ? 5 : Infinity);
      if (!Number.isFinite(num) || num < min || num > max) {
        hasOutOfRange = true;
      } else if (q.type === "scale") {
        scaleValues.push(num);
      }
    }

    if (q.type === "text" && typeof val === "string") {
      if (isGibberish(val)) hasGibberish = true;
      if (options.anonymous && (PII_EMAIL_RE.test(val) || PII_PHONE_RE.test(val))) {
        hasAnonymousPii = true;
      }
    }
  }

  if (hasMissingRequired) { flags.push("MISSING_REQUIRED"); penalty += 25; }
  if (hasOutOfRange) { flags.push("OUT_OF_RANGE"); penalty += 25; }
  if (scaleValues.length >= 4 && new Set(scaleValues).size === 1) {
    flags.push("STRAIGHT_LINING");
    penalty += 30;
  }
  if (hasGibberish) { flags.push("GIBBERISH_TEXT"); penalty += 25; }
  if (hasAnonymousPii) { flags.push("ANONYMOUS_PII_DETECTED"); penalty += 15; }

  const canonicalAnswers = questions.map((q) => [q.id, submission.answers[q.id] ?? null]);
  const fingerprint = createHash("sha256").update(JSON.stringify(canonicalAnswers)).digest("hex").slice(0, 16);
  if (options.seenFingerprints) {
    if (options.seenFingerprints.has(fingerprint)) {
      flags.push("DUPLICATE_RESPONSE");
      penalty += 35;
    } else {
      options.seenFingerprints.add(fingerprint);
    }
  }

  const qualityScore = Math.max(0, 100 - penalty);
  return {
    flags,
    qualityScore,
    recommendExclude: qualityScore < 50,
    fingerprint,
  };
}

export interface CrossTabCell {
  readonly count: number;
  readonly rowPct: number;
  readonly colPct: number;
  readonly suppressed: boolean;
  readonly displayCount: string;
}

export interface SurveyCrossTabResult {
  readonly totalCount: number;
  readonly rowKeys: readonly string[];
  readonly colKeys: readonly string[];
  readonly rowTotals: Readonly<Record<string, number>>;
  readonly colTotals: Readonly<Record<string, number>>;
  readonly cells: Readonly<Record<string, Readonly<Record<string, CrossTabCell>>>>;
  readonly chiSquare: number;
  readonly significant: boolean;
  readonly maxColumnDelta: Readonly<Record<string, number>>;
  readonly markdownTable: string;
}

/** Round 4: Survey Cross-Tabulation, Chi-Square Significance & K-Anonymity Suppression. */
export function computeSurveyCrossTab(
  submissions: readonly SurveySubmissionRecord[],
  rowQuestionId: string,
  colQuestionId: string,
  options: { minCellSize?: number } = {},
): SurveyCrossTabResult {
  const minCellSize = options.minCellSize ?? 0;
  const valid = submissions.filter((s) => s.analysis !== "excluded");
  const rowTotals: Record<string, number> = {};
  const colTotals: Record<string, number> = {};
  const rawCounts: Record<string, Record<string, number>> = {};
  let totalCount = 0;

  for (const s of valid) {
    const r = s.answers[rowQuestionId];
    const c = s.answers[colQuestionId];
    if (!isAnswered(r) || !isAnswered(c)) continue;
    const rk = String(r);
    const ck = String(c);
    totalCount++;
    rowTotals[rk] = (rowTotals[rk] ?? 0) + 1;
    colTotals[ck] = (colTotals[ck] ?? 0) + 1;
    const rowMap = rawCounts[rk] ?? {};
    rowMap[ck] = (rowMap[ck] ?? 0) + 1;
    rawCounts[rk] = rowMap;
  }

  const rowKeys = Object.keys(rowTotals).sort();
  const colKeys = Object.keys(colTotals).sort();
  const cells: Record<string, Record<string, CrossTabCell>> = {};
  let chiSquare = 0;

  for (const rk of rowKeys) {
    cells[rk] = {};
    for (const ck of colKeys) {
      const count = rawCounts[rk]?.[ck] ?? 0;
      const rTot = rowTotals[rk] ?? 0;
      const cTot = colTotals[ck] ?? 0;
      const expected = totalCount > 0 ? (rTot * cTot) / totalCount : 0;
      if (expected > 0) chiSquare += ((count - expected) ** 2) / expected;
      const suppressed = minCellSize > 0 && count > 0 && count < minCellSize;
      cells[rk]![ck] = {
        count,
        rowPct: rTot > 0 ? count / rTot : 0,
        colPct: cTot > 0 ? count / cTot : 0,
        suppressed,
        displayCount: suppressed ? `<${minCellSize}` : String(count),
      };
    }
  }

  // Approximate p < 0.05 critical values for df = (R-1)*(C-1)
  const df = Math.max(0, (rowKeys.length - 1) * (colKeys.length - 1));
  const criticalMap: Record<number, number> = { 1: 3.841, 2: 5.991, 3: 7.815, 4: 9.488, 6: 12.592, 9: 16.919 };
  const critical = criticalMap[df] ?? (df > 0 ? df + 1.645 * Math.sqrt(2 * df) : Infinity);
  const significant = df > 0 && chiSquare > critical;

  const maxColumnDelta: Record<string, number> = {};
  for (const ck of colKeys) {
    const pcts = rowKeys.map((rk) => cells[rk]?.[ck]?.rowPct ?? 0);
    maxColumnDelta[ck] = pcts.length >= 2 ? Math.max(...pcts) - Math.min(...pcts) : 0;
  }

  const header = `| ${rowQuestionId} \\ ${colQuestionId} | ${colKeys.join(" | ")} | Total |`;
  const sep = `|---|${colKeys.map(() => "---:").join("|")}|---:|`;
  const body = rowKeys.map((rk) => {
    const cols = colKeys.map((ck) => {
      const cell = cells[rk]![ck]!;
      return cell.suppressed ? cell.displayCount : `${cell.displayCount} (${Math.round(cell.rowPct * 100)}%)`;
    });
    return `| ${rk} | ${cols.join(" | ")} | ${rowTotals[rk]} |`;
  });
  const markdownTable = [header, sep, ...body].join("\n");

  return {
    totalCount,
    rowKeys,
    colKeys,
    rowTotals,
    colTotals,
    cells,
    chiSquare,
    significant,
    maxColumnDelta,
    markdownTable,
  };
}
