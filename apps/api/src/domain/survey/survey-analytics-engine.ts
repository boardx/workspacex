export interface SurveyResponseRecord {
  id: string;
  analysis: "included" | "excluded";
  completed: boolean;
  durationSeconds: number;
  answers: Record<string, unknown>;
  meta?: { email?: string; orgId?: string };
}

export interface DescriptiveStats {
  validCount: number;
  excludedCount: number;
  hasData: boolean;
  mean: number | null;
  median: number | null;
  stdDev: number | null;
  min: number | null;
  max: number | null;
  p90: number | null;
  mode: string | null;
  distribution: Record<string, { count: number; pct: number }>;
}

export interface NpsMetrics {
  score: number | null;
  totalValid: number;
  promoters: number;
  passives: number;
  detractors: number;
  promoterPct: number;
  passivePct: number;
  detractorPct: number;
}

export interface CsatCesMetrics {
  validCount: number;
  mean: number | null;
  topTwoBoxPct: number;
}

export interface RankingBordaRow {
  option: string;
  meanRank: number;
  bordaScore: number;
  firstChoicePct: number;
  rankPosition: number;
}

export interface CrosstabCell {
  count: number;
  rowPct: number;
  suppressed: boolean;
}

export interface CrosstabResult {
  rows: string[];
  cols: string[];
  cells: Record<string, Record<string, CrosstabCell>>;
  rowTotals: Record<string, number>;
  colTotals: Record<string, number>;
  grandTotal: number;
  chiSquare: number;
  degreesOfFreedom: number;
  significant: boolean;
}

export interface OpenTextAnalysis {
  totalTexts: number;
  sentiment: { positive: number; neutral: number; negative: number };
  topKeywords: Array<{ term: string; count: number }>;
}

export interface DropOffFunnel {
  completionRatePct: number;
  medianDurationSeconds: number | null;
  bottleneckQuestionId: string | null;
  steps: Array<{ questionId: string; answeredCount: number; dropOffFromPrevPct: number }>;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function medianOf(sorted: number[]): number | null {
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return round2((sorted[mid - 1]! + sorted[mid]!) / 2);
}

function filterValidResponses(
  responses: readonly SurveyResponseRecord[],
  includeIncomplete = false,
): { valid: SurveyResponseRecord[]; excludedCount: number } {
  let excludedCount = 0;
  const valid: SurveyResponseRecord[] = [];
  for (const r of responses) {
    if (r.analysis === "excluded") {
      excludedCount += 1;
      continue;
    }
    if (!includeIncomplete && !r.completed) continue;
    valid.push(r);
  }
  return { valid, excludedCount };
}

/** Computes descriptive statistics and categorical distribution strictly over included completed responses. */
export function computeDescriptiveStats(
  responses: readonly SurveyResponseRecord[],
  questionId: string,
): DescriptiveStats {
  const { valid, excludedCount } = filterValidResponses(responses);
  const nums: number[] = [];
  const freq = new Map<string, number>();
  let respondentWithAnswer = 0;

  for (const r of valid) {
    const val = r.answers[questionId];
    if (val === undefined || val === null || val === "") continue;
    respondentWithAnswer += 1;
    if (typeof val === "number" && Number.isFinite(val)) {
      nums.push(val);
      const k = String(val);
      freq.set(k, (freq.get(k) ?? 0) + 1);
    } else if (Array.isArray(val)) {
      for (const item of val) {
        const k = String(item);
        freq.set(k, (freq.get(k) ?? 0) + 1);
      }
    } else {
      const k = String(val);
      freq.set(k, (freq.get(k) ?? 0) + 1);
    }
  }

  const distribution: Record<string, { count: number; pct: number }> = {};
  let mode: string | null = null;
  let maxCount = 0;
  for (const [k, count] of freq.entries()) {
    distribution[k] = {
      count,
      pct: respondentWithAnswer > 0 ? round2((count / respondentWithAnswer) * 100) : 0,
    };
    if (count > maxCount) {
      maxCount = count;
      mode = k;
    }
  }

  if (nums.length === 0) {
    return {
      validCount: respondentWithAnswer,
      excludedCount,
      hasData: respondentWithAnswer > 0,
      mean: null,
      median: null,
      stdDev: null,
      min: null,
      max: null,
      p90: null,
      mode,
      distribution,
    };
  }

  const sorted = [...nums].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const mean = round2(sum / sorted.length);
  const variance = sorted.reduce((acc, v) => acc + (v - mean) ** 2, 0) / sorted.length;
  const p90Idx = Math.min(sorted.length - 1, Math.ceil(0.9 * sorted.length) - 1);

  return {
    validCount: respondentWithAnswer,
    excludedCount,
    hasData: true,
    mean,
    median: medianOf(sorted),
    stdDev: round2(Math.sqrt(variance)),
    min: sorted[0]!,
    max: sorted[sorted.length - 1]!,
    p90: sorted[p90Idx]!,
    mode,
    distribution,
  };
}

/** Computes standard NPS (-100..+100) ignoring excluded and out-of-range values. */
export function computeNpsMetrics(
  responses: readonly SurveyResponseRecord[],
  questionId: string,
): NpsMetrics {
  const { valid } = filterValidResponses(responses);
  let promoters = 0;
  let passives = 0;
  let detractors = 0;

  for (const r of valid) {
    const val = r.answers[questionId];
    if (typeof val !== "number" || !Number.isFinite(val) || val < 0 || val > 10) continue;
    if (val >= 9) promoters += 1;
    else if (val >= 7) passives += 1;
    else detractors += 1;
  }

  const totalValid = promoters + passives + detractors;
  if (totalValid === 0) {
    return { score: null, totalValid: 0, promoters: 0, passives: 0, detractors: 0, promoterPct: 0, passivePct: 0, detractorPct: 0 };
  }

  const promoterPct = Math.round((promoters / totalValid) * 100);
  const detractorPct = Math.round((detractors / totalValid) * 100);
  const passivePct = Math.max(0, 100 - promoterPct - detractorPct);

  return {
    score: promoterPct - detractorPct,
    totalValid,
    promoters,
    passives,
    detractors,
    promoterPct,
    passivePct,
    detractorPct,
  };
}

/** Computes CSAT or CES mean and Top-2-Box percentage. */
export function computeCsatCesMetrics(
  responses: readonly SurveyResponseRecord[],
  questionId: string,
  options?: { scaleMax?: number },
): CsatCesMetrics {
  const scaleMax = options?.scaleMax ?? 5;
  const threshold = scaleMax - 1;
  const { valid } = filterValidResponses(responses);
  const scores: number[] = [];

  for (const r of valid) {
    const val = r.answers[questionId];
    if (typeof val === "number" && Number.isFinite(val) && val >= 1 && val <= scaleMax) {
      scores.push(val);
    }
  }

  if (scores.length === 0) {
    return { validCount: 0, mean: null, topTwoBoxPct: 0 };
  }

  const mean = round2(scores.reduce((a, b) => a + b, 0) / scores.length);
  const topTwo = scores.filter((s) => s >= threshold).length;
  return {
    validCount: scores.length,
    mean,
    topTwoBoxPct: round2((topTwo / scores.length) * 100),
  };
}

/** Computes Borda score, mean rank, first-choice share, and tie-preserving rank positions. */
export function computeRankingBorda(
  responses: readonly SurveyResponseRecord[],
  questionId: string,
): RankingBordaRow[] {
  const { valid } = filterValidResponses(responses);
  const rankSums = new Map<string, number>();
  const rankCounts = new Map<string, number>();
  const bordaTotals = new Map<string, number>();
  const firstChoices = new Map<string, number>();
  let totalBallots = 0;

  for (const r of valid) {
    const arr = r.answers[questionId];
    if (!Array.isArray(arr) || arr.length === 0) continue;
    totalBallots += 1;
    const n = arr.length;
    arr.forEach((rawOpt, idx) => {
      const opt = String(rawOpt);
      const position = idx + 1;
      rankSums.set(opt, (rankSums.get(opt) ?? 0) + position);
      rankCounts.set(opt, (rankCounts.get(opt) ?? 0) + 1);
      bordaTotals.set(opt, (bordaTotals.get(opt) ?? 0) + (n - idx));
      if (idx === 0) {
        firstChoices.set(opt, (firstChoices.get(opt) ?? 0) + 1);
      }
    });
  }

  if (totalBallots === 0) return [];

  const rows: RankingBordaRow[] = Array.from(rankCounts.keys()).map((option) => {
    const count = rankCounts.get(option)!;
    return {
      option,
      meanRank: round2(rankSums.get(option)! / count),
      bordaScore: bordaTotals.get(option)!,
      firstChoicePct: round2(((firstChoices.get(option) ?? 0) / totalBallots) * 100),
      rankPosition: 1,
    };
  });

  rows.sort((a, b) => b.bordaScore - a.bordaScore || a.meanRank - b.meanRank || a.option.localeCompare(b.option));

  for (let i = 0; i < rows.length; i++) {
    if (i > 0 && rows[i]!.meanRank === rows[i - 1]!.meanRank && rows[i]!.bordaScore === rows[i - 1]!.bordaScore) {
      rows[i]!.rankPosition = rows[i - 1]!.rankPosition;
    } else {
      rows[i]!.rankPosition = i + 1;
    }
  }

  return rows;
}

/** Builds a 2D crosstab with k-anonymity cell suppression and Pearson Chi-Square test. */
export function computeCrosstab(
  responses: readonly SurveyResponseRecord[],
  rowQuestionId: string,
  colQuestionId: string,
  options?: { minCellCount?: number },
): CrosstabResult {
  const minCellCount = options?.minCellCount ?? 0;
  const { valid } = filterValidResponses(responses);
  const rowSet = new Set<string>();
  const colSet = new Set<string>();
  const counts = new Map<string, Map<string, number>>();
  const rowTotals: Record<string, number> = {};
  const colTotals: Record<string, number> = {};
  let grandTotal = 0;

  for (const r of valid) {
    const rawRow = r.answers[rowQuestionId];
    const rawCol = r.answers[colQuestionId];
    if (rawRow === undefined || rawRow === null || rawCol === undefined || rawCol === null) continue;

    const rowVals = Array.isArray(rawRow) ? rawRow.map(String) : [String(rawRow)];
    const colVals = Array.isArray(rawCol) ? rawCol.map(String) : [String(rawCol)];

    for (const rv of rowVals) {
      rowSet.add(rv);
      if (!counts.has(rv)) counts.set(rv, new Map());
      for (const cv of colVals) {
        colSet.add(cv);
        counts.get(rv)!.set(cv, (counts.get(rv)!.get(cv) ?? 0) + 1);
        rowTotals[rv] = (rowTotals[rv] ?? 0) + 1;
        colTotals[cv] = (colTotals[cv] ?? 0) + 1;
        grandTotal += 1;
      }
    }
  }

  const rows = Array.from(rowSet);
  const cols = Array.from(colSet);
  const cells: Record<string, Record<string, CrosstabCell>> = {};
  let chiSquare = 0;

  for (const rv of rows) {
    cells[rv] = {};
    for (const cv of cols) {
      const count = counts.get(rv)?.get(cv) ?? 0;
      const rTotal = rowTotals[rv] ?? 0;
      const cTotal = colTotals[cv] ?? 0;
      const expected = grandTotal > 0 ? (rTotal * cTotal) / grandTotal : 0;
      if (expected > 0) {
        chiSquare += ((count - expected) ** 2) / expected;
      }
      const suppressed = minCellCount > 0 && count < minCellCount;
      cells[rv]![cv] = {
        count: suppressed ? 0 : count,
        rowPct: suppressed || rTotal === 0 ? 0 : round2((count / rTotal) * 100),
        suppressed,
      };
    }
  }

  const df = Math.max(0, (rows.length - 1) * (cols.length - 1));
  const criticalValue95 = df === 1 ? 3.841 : df === 2 ? 5.991 : df === 3 ? 7.815 : 3.841 + df * 1.5;

  return {
    rows,
    cols,
    cells,
    rowTotals,
    colTotals,
    grandTotal,
    chiSquare: round2(chiSquare),
    degreesOfFreedom: df,
    significant: df > 0 && chiSquare >= criticalValue95,
  };
}

const STOPWORDS = new Set([
  "the", "and", "but", "for", "with", "that", "this", "from", "are", "was", "were", "have", "has", "our", "your", "very", "too", "can", "all",
]);
const POSITIVE_WORDS = ["great", "love", "fast", "clear", "helpful", "excellent", "smooth", "好", "清晰", "快捷", "满意", "优秀"];
const NEGATIVE_WORDS = ["slow", "buggy", "frustrating", "bad", "broken", "crash", "慢", "卡顿", "糟糕", "难用", "报错"];

/** Extracts sentiment polarity buckets and top non-stopword keywords over included open-text responses. */
export function analyzeOpenTextResponses(
  responses: readonly SurveyResponseRecord[],
  questionId: string,
): OpenTextAnalysis {
  const { valid } = filterValidResponses(responses);
  const sentiment = { positive: 0, neutral: 0, negative: 0 };
  const termFreq = new Map<string, number>();
  let totalTexts = 0;

  for (const r of valid) {
    const raw = r.answers[questionId];
    if (typeof raw !== "string" || raw.trim().length === 0) continue;
    totalTexts += 1;
    const lower = raw.toLowerCase();

    const posHits = POSITIVE_WORDS.filter((w) => lower.includes(w)).length;
    const negHits = NEGATIVE_WORDS.filter((w) => lower.includes(w)).length;
    if (posHits > negHits) sentiment.positive += 1;
    else if (negHits > posHits) sentiment.negative += 1;
    else sentiment.neutral += 1;

    const tokens = lower.match(/[a-z]{3,}|[\u4e00-\u9fa5]{2,4}/g) ?? [];
    for (const token of tokens) {
      if (STOPWORDS.has(token)) continue;
      termFreq.set(token, (termFreq.get(token) ?? 0) + 1);
    }
  }

  const topKeywords = Array.from(termFreq.entries())
    .map(([term, count]) => ({ term, count }))
    .sort((a, b) => b.count - a.count || a.term.localeCompare(b.term))
    .slice(0, 15);

  return { totalTexts, sentiment, topKeywords };
}

/** Computes question-by-question drop-off funnel, completion rate, and median duration. */
export function computeDropOffFunnel(
  responses: readonly SurveyResponseRecord[],
  questionIds: readonly string[],
): DropOffFunnel {
  const { valid: allIncluded } = filterValidResponses(responses, true);
  const completed = allIncluded.filter((r) => r.completed);
  const completionRatePct = allIncluded.length > 0 ? round2((completed.length / allIncluded.length) * 100) : 0;
  const durations = completed.map((r) => r.durationSeconds).filter((d) => Number.isFinite(d) && d >= 0).sort((a, b) => a - b);

  const steps: Array<{ questionId: string; answeredCount: number; dropOffFromPrevPct: number }> = [];
  let prevCount = allIncluded.length;
  let maxDrop = -1;
  let bottleneckQuestionId: string | null = null;

  for (const qId of questionIds) {
    const answeredCount = allIncluded.filter((r) => {
      const v = r.answers[qId];
      return v !== undefined && v !== null && v !== "";
    }).length;
    const dropOffFromPrevPct = prevCount > 0 ? round2(((prevCount - answeredCount) / prevCount) * 100) : 0;
    steps.push({ questionId: qId, answeredCount, dropOffFromPrevPct });
    if (dropOffFromPrevPct > maxDrop && dropOffFromPrevPct > 0) {
      maxDrop = dropOffFromPrevPct;
      bottleneckQuestionId = qId;
    }
    prevCount = answeredCount;
  }

  return {
    completionRatePct,
    medianDurationSeconds: medianOf(durations),
    bottleneckQuestionId,
    steps,
  };
}

function sanitizeCsvCell(raw: unknown): string {
  let text: string;
  if (raw === undefined || raw === null) text = "";
  else if (Array.isArray(raw)) text = raw.map(String).join("; ");
  else if (typeof raw === "object") text = JSON.stringify(raw);
  else text = String(raw);

  // Neutralize Excel/Sheets formula injection payloads
  if (/^[=+\-@]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

/** Exports survey responses to UTF-8 BOM RFC 4180 formula-safe CSV with optional PII redaction. */
export function exportResponsesToCsv(
  responses: readonly SurveyResponseRecord[],
  questionIds: readonly string[],
  options?: { includeExcluded?: boolean; includeEmail?: boolean; redactPii?: boolean },
): string {
  const rowsToExport = options?.includeExcluded
    ? [...responses]
    : responses.filter((r) => r.analysis === "included" && r.completed);

  const headers = ["response_id", "analysis", "duration_seconds"];
  if (options?.includeEmail) headers.push("email");
  headers.push(...questionIds);

  const lines = [headers.map(sanitizeCsvCell).join(",")];
  for (const r of rowsToExport) {
    const cells: unknown[] = [r.id, r.analysis, r.durationSeconds];
    if (options?.includeEmail) {
      cells.push(options.redactPii ? "[REDACTED]" : (r.meta?.email ?? ""));
    }
    for (const qId of questionIds) {
      cells.push(r.answers[qId]);
    }
    lines.push(cells.map(sanitizeCsvCell).join(","));
  }

  return `\uFEFF${lines.join("\n")}\n`;
}

/** Generates an executive Markdown report summarizing valid samples, NPS, and drop-off funnel. */
export function exportSurveyReportMarkdown(params: {
  title: string;
  responses: readonly SurveyResponseRecord[];
  questionIds: readonly string[];
  npsQuestionId?: string;
}): string {
  const { valid, excludedCount } = filterValidResponses(params.responses);
  const funnel = computeDropOffFunnel(params.responses, params.questionIds);
  const lines: string[] = [
    `# ${params.title}`,
    "",
    `- **Valid Completed Responses**: ${valid.length}`,
    `- **Excluded Responses**: ${excludedCount}`,
    `- **Completion Rate**: ${funnel.completionRatePct}%`,
  ];

  if (valid.length === 0) {
    lines.push("", "> No valid responses available yet for statistical conclusions.");
    return `${lines.join("\n")}\n`;
  }

  if (params.npsQuestionId) {
    const nps = computeNpsMetrics(params.responses, params.npsQuestionId);
    lines.push(
      "",
      "## NPS Summary",
      `- **NPS Score**: ${nps.score ?? "N/A"} (Promoters ${nps.promoterPct}% / Passives ${nps.passivePct}% / Detractors ${nps.detractorPct}%)`,
    );
  }

  if (funnel.steps.length > 0) {
    lines.push("", "## Completion Funnel");
    for (const step of funnel.steps) {
      lines.push(`- \`${step.questionId}\`: ${step.answeredCount} answered (drop-off ${step.dropOffFromPrevPct}%)`);
    }
  }

  return `${lines.join("\n")}\n`;
}
