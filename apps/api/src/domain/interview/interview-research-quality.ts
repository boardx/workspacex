/**
 * User Research Rounds 5-8: Interview Guide Quality Auditor, Expert Panel Diversity &
 * Material Boundary Analyzer, Transcript Evidence Quote Verifier, and Cross-Expert
 * Consensus & Contradiction Matrix.
 */

export type InterviewPhase = "warmup" | "core" | "wrapup";

export interface InterviewGuideQuestion {
  readonly id: string;
  readonly phase: InterviewPhase;
  readonly text: string;
  readonly probes?: readonly string[];
}

export type GuideIssueCode =
  | "LEADING_QUESTION"
  | "DOUBLE_BARRELED"
  | "HIGH_CLOSED_RATIO"
  | "DUPLICATE_QUESTION"
  | "MISSING_WARMUP"
  | "MISSING_WRAPUP"
  | "OVERLY_LONG_QUESTION";

export interface GuideAuditIssue {
  readonly code: GuideIssueCode;
  readonly severity: "error" | "warning";
  readonly questionId?: string;
  readonly message: string;
  readonly suggestion?: string;
}

export interface InterviewGuideAuditResult {
  readonly issues: readonly GuideAuditIssue[];
  readonly closedQuestionRatio: number;
  readonly estimatedMinutes: number;
  readonly readinessScore: number;
}

const LEADING_PATTERNS = [
  /\b(don'?t you think|wouldn'?t you agree|isn'?t it true|obviously|clearly better|much easier)\b/i,
  /(难道不觉得|是不是更好|显然|肯定更|不觉得.*更)/,
];

const DOUBLE_BARRELED_PATTERNS = [
  /\b(and how do you|and what do you|and why do you)\b/i,
  /(以及你如何|并且你怎么|还有你为什么)/,
];

const CLOSED_STARTER_RE = /^(do you|did you|is |are |was |were |have you|has |can you|could you|will you|would you|是否|是不是|有没有|能不能)/i;

function normalizeQuestionText(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Round 5: Interview Guide & Question Quality Auditor (CN + EN). */
export function auditInterviewGuide(questions: readonly InterviewGuideQuestion[]): InterviewGuideAuditResult {
  const issues: GuideAuditIssue[] = [];
  const seenNormalized = new Set<string>();
  let closedCount = 0;
  let totalMinutes = 0;

  for (const q of questions) {
    const trimmed = q.text.trim();
    const norm = normalizeQuestionText(trimmed);

    if (seenNormalized.has(norm)) {
      issues.push({
        code: "DUPLICATE_QUESTION",
        severity: "warning",
        questionId: q.id,
        message: `Duplicate question detected: ${q.id}`,
        suggestion: "Merge or differentiate overlapping questions to preserve interview time.",
      });
    } else {
      seenNormalized.add(norm);
    }

    if (LEADING_PATTERNS.some((re) => re.test(trimmed))) {
      issues.push({
        code: "LEADING_QUESTION",
        severity: "error",
        questionId: q.id,
        message: `Leading wording detected in ${q.id}`,
        suggestion: "Reframe neutrally, e.g., 'How did you experience X?' or 'Walk me through the last time you used X.'",
      });
    }

    if (DOUBLE_BARRELED_PATTERNS.some((re) => re.test(trimmed)) || (trimmed.match(/[?？]/g)?.length ?? 0) >= 2) {
      issues.push({
        code: "DOUBLE_BARRELED",
        severity: "warning",
        questionId: q.id,
        message: `Question ${q.id} combines multiple distinct questions`,
        suggestion: "Split into two separate questions or move the second part into a follow-up probe.",
      });
    }

    if (trimmed.length > 180) {
      issues.push({
        code: "OVERLY_LONG_QUESTION",
        severity: "warning",
        questionId: q.id,
        message: `Question ${q.id} exceeds 180 characters (${trimmed.length})`,
        suggestion: "Shorten to one clear prompt and move details into probes.",
      });
    }

    if (CLOSED_STARTER_RE.test(trimmed)) {
      closedCount++;
    }

    totalMinutes += q.phase === "core" ? 5 : 3;
    totalMinutes += (q.probes?.length ?? 0) * 2;
  }

  const closedQuestionRatio = questions.length > 0 ? closedCount / questions.length : 0;
  if (questions.length >= 2 && closedQuestionRatio > 0.4) {
    issues.push({
      code: "HIGH_CLOSED_RATIO",
      severity: "warning",
      message: `Closed yes/no question ratio is ${Math.round(closedQuestionRatio * 100)}% (> 40%)`,
      suggestion: "Convert yes/no prompts into open-ended behavioral prompts ('Tell me about...', 'Walk me through...').",
    });
  }

  if (questions.length >= 4) {
    if (!questions.some((q) => q.phase === "warmup")) {
      issues.push({ code: "MISSING_WARMUP", severity: "warning", message: "Interview guide lacks a warm-up question" });
    }
    if (!questions.some((q) => q.phase === "wrapup")) {
      issues.push({ code: "MISSING_WRAPUP", severity: "warning", message: "Interview guide lacks a wrap-up question" });
    }
  }

  const errorCount = issues.filter((i) => i.severity === "error").length;
  const warningCount = issues.filter((i) => i.severity === "warning").length;
  const readinessScore = Math.max(0, 100 - errorCount * 18 - warningCount * 8);

  return {
    issues,
    closedQuestionRatio,
    estimatedMinutes: Math.max(questions.length > 0 ? 5 : 0, totalMinutes),
    readinessScore,
  };
}

export type ExpertSeniority = "junior" | "mid" | "senior" | "executive";

export interface ExpertPanelMember {
  readonly id: string;
  readonly role: string;
  readonly domain: string;
  readonly seniority: ExpertSeniority;
  readonly simulated: boolean;
  readonly materialSources: readonly string[];
}

export interface ExpertPanelCoverageReport {
  readonly totalExperts: number;
  readonly simulatedCount: number;
  readonly realCount: number;
  readonly requiresSimulatedDisclosure: boolean;
  readonly missingDomains: readonly string[];
  readonly duplicateRoles: readonly string[];
  readonly roleDiversityScore: number;
  readonly seniorityCounts: Readonly<Record<ExpertSeniority, number>>;
  readonly echoChamberRisk: boolean;
  readonly materialGroundedCount: number;
  readonly ungroundedSimulatedIds: readonly string[];
  readonly coverageScore: number;
}

/** Round 6: Expert Panel Diversity, Simulated Disclosure & Material Boundary Analyzer. */
export function analyzeExpertPanelCoverage(
  experts: readonly ExpertPanelMember[],
  targetDomains: readonly string[],
): ExpertPanelCoverageReport {
  const seniorityCounts: Record<ExpertSeniority, number> = { junior: 0, mid: 0, senior: 0, executive: 0 };
  if (experts.length === 0) {
    return {
      totalExperts: 0,
      simulatedCount: 0,
      realCount: 0,
      requiresSimulatedDisclosure: false,
      missingDomains: [...targetDomains],
      duplicateRoles: [],
      roleDiversityScore: 0,
      seniorityCounts,
      echoChamberRisk: false,
      materialGroundedCount: 0,
      ungroundedSimulatedIds: [],
      coverageScore: 0,
    };
  }

  let simulatedCount = 0;
  let realCount = 0;
  let materialGroundedCount = 0;
  const ungroundedSimulatedIds: string[] = [];
  const roleCounts = new Map<string, number>();
  const coveredDomains = new Set<string>();
  const seniorities = new Set<ExpertSeniority>();

  for (const e of experts) {
    if (e.simulated) {
      simulatedCount++;
      if (e.materialSources.length > 0) materialGroundedCount++;
      else ungroundedSimulatedIds.push(e.id);
    } else {
      realCount++;
      if (e.materialSources.length > 0) materialGroundedCount++;
    }
    const normRole = e.role.trim().toLowerCase();
    roleCounts.set(normRole, (roleCounts.get(normRole) ?? 0) + 1);
    coveredDomains.add(e.domain.trim().toLowerCase());
    seniorityCounts[e.seniority]++;
    seniorities.add(e.seniority);
  }

  const duplicateRoles = [...roleCounts.entries()].filter(([, c]) => c > 1).map(([r]) => r);
  const roleDiversityScore = roleCounts.size / experts.length;
  const missingDomains = targetDomains.filter((d) => !coveredDomains.has(d.trim().toLowerCase()));
  const echoChamberRisk = experts.length >= 2 && coveredDomains.size === 1 && seniorities.size === 1;

  const domainCoverage = targetDomains.length > 0
    ? (targetDomains.length - missingDomains.length) / targetDomains.length
    : 1;
  const groundingRatio = simulatedCount > 0 ? (simulatedCount - ungroundedSimulatedIds.length) / simulatedCount : 1;
  const rawScore = domainCoverage * 50 + roleDiversityScore * 30 + groundingRatio * 20 - (echoChamberRisk ? 15 : 0);
  const coverageScore = Math.max(0, Math.min(100, Math.round(rawScore)));

  return {
    totalExperts: experts.length,
    simulatedCount,
    realCount,
    requiresSimulatedDisclosure: simulatedCount > 0,
    missingDomains,
    duplicateRoles,
    roleDiversityScore,
    seniorityCounts,
    echoChamberRisk,
    materialGroundedCount,
    ungroundedSimulatedIds,
    coverageScore,
  };
}

export interface SavedInterviewAnswer {
  readonly expertId: string;
  readonly questionId: string;
  readonly simulated: boolean;
  readonly text: string;
}

export interface InterviewReportCitation {
  readonly expertId: string;
  readonly quote: string;
}

export interface InterviewReportFinding {
  readonly id: string;
  readonly claim: string;
  readonly citations: readonly InterviewReportCitation[];
}

export type CitationIssueCode =
  | "UNKNOWN_EXPERT_ANCHOR"
  | "TRIVIAL_QUOTE"
  | "UNVERIFIED_QUOTE"
  | "MISATTRIBUTED_EXPERT"
  | "FABRICATED_URL"
  | "UNSUPPORTED_FINDING"
  | "MISSING_SIMULATED_DISCLOSURE";

export interface CitationVerificationIssue {
  readonly code: CitationIssueCode;
  readonly findingId: string;
  readonly message: string;
}

export interface InterviewCitationVerificationResult {
  readonly valid: boolean;
  readonly issues: readonly CitationVerificationIssue[];
  readonly verifiedQuoteCount: number;
  readonly findingCoverageRate: number;
}

function normalizeWs(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

const RAW_URL_RE = /https?:\/\/[^\s)]+/i;

/** Round 7: Interview Transcript Evidence Grounding & Quote Verifier. */
export function verifyInterviewReportCitations(
  report: { hasSimulatedNotice: boolean; findings: readonly InterviewReportFinding[] },
  savedAnswers: readonly SavedInterviewAnswer[],
): InterviewCitationVerificationResult {
  const issues: CitationVerificationIssue[] = [];
  const answersByExpert = new Map<string, SavedInterviewAnswer[]>();
  for (const a of savedAnswers) {
    const arr = answersByExpert.get(a.expertId) ?? [];
    arr.push(a);
    answersByExpert.set(a.expertId, arr);
  }

  let verifiedQuoteCount = 0;
  let supportedFindings = 0;
  let citedSimulatedAnswer = false;

  for (const f of report.findings) {
    if (RAW_URL_RE.test(f.claim)) {
      issues.push({ code: "FABRICATED_URL", findingId: f.id, message: `Fabricated external URL inside finding ${f.id}` });
    }
    if (f.citations.length === 0) {
      issues.push({ code: "UNSUPPORTED_FINDING", findingId: f.id, message: `Finding ${f.id} has zero citations` });
      continue;
    }

    let findingHasVerifiedQuote = false;
    for (const c of f.citations) {
      const normQuote = normalizeWs(c.quote);
      if (normQuote.length < 6) {
        issues.push({ code: "TRIVIAL_QUOTE", findingId: f.id, message: `Quote too short (${normQuote.length} chars) in ${f.id}` });
        continue;
      }
      const expertAnswers = answersByExpert.get(c.expertId);
      if (!expertAnswers) {
        issues.push({ code: "UNKNOWN_EXPERT_ANCHOR", findingId: f.id, message: `Unknown expert anchor: ${c.expertId}` });
        continue;
      }
      const matched = expertAnswers.find((a) => normalizeWs(a.text).includes(normQuote));
      if (matched) {
        verifiedQuoteCount++;
        findingHasVerifiedQuote = true;
        if (matched.simulated) citedSimulatedAnswer = true;
        continue;
      }
      const otherOwner = savedAnswers.find((a) => a.expertId !== c.expertId && normalizeWs(a.text).includes(normQuote));
      if (otherOwner) {
        issues.push({
          code: "MISATTRIBUTED_EXPERT",
          findingId: f.id,
          message: `Quote attributed to ${c.expertId} actually belongs to ${otherOwner.expertId}`,
        });
      } else {
        issues.push({
          code: "UNVERIFIED_QUOTE",
          findingId: f.id,
          message: `Quote not found verbatim in ${c.expertId}'s saved answers`,
        });
      }
    }
    if (findingHasVerifiedQuote) supportedFindings++;
  }

  if (citedSimulatedAnswer && !report.hasSimulatedNotice) {
    issues.push({
      code: "MISSING_SIMULATED_DISCLOSURE",
      findingId: report.findings[0]?.id ?? "report",
      message: "Report cites simulated interview answers without a simulated-evidence disclosure",
    });
  }

  const findingCoverageRate = report.findings.length > 0 ? supportedFindings / report.findings.length : 0;
  return {
    valid: issues.length === 0,
    issues,
    verifiedQuoteCount,
    findingCoverageRate,
  };
}

export type ExpertStance = "agree" | "disagree" | "neutral";

export interface ConsensusResponseItem {
  readonly expertId: string;
  readonly stance: ExpertStance;
  readonly theme: string;
  readonly summary: string;
}

export interface ConsensusQuestionInput {
  readonly questionId: string;
  readonly questionTitle: string;
  readonly responses: readonly ConsensusResponseItem[];
}

export interface ConsensusMatrixRow {
  readonly questionId: string;
  readonly questionTitle: string;
  readonly classification: "consensus" | "contested" | "mixed" | "insufficient";
  readonly agreementScore: number;
  readonly missingExpertIds: readonly string[];
  readonly dissentingViews: readonly ConsensusResponseItem[];
}

export interface InterviewConsensusMatrix {
  readonly rows: readonly ConsensusMatrixRow[];
  readonly overallCompletionRate: number;
  readonly consensusCount: number;
  readonly contestedCount: number;
  readonly insufficientCount: number;
  readonly themeFrequency: Readonly<Record<string, number>>;
  readonly markdownTable: string;
}

/** Round 8: Cross-Expert Consensus, Dissent Preservation & Contradiction Matrix. */
export function buildInterviewConsensusMatrix(
  expertIds: readonly string[],
  questions: readonly ConsensusQuestionInput[],
): InterviewConsensusMatrix {
  const themeFrequency: Record<string, number> = {};
  let totalAnswered = 0;
  const totalSlots = expertIds.length * questions.length;
  let consensusCount = 0;
  let contestedCount = 0;
  let insufficientCount = 0;

  const rows: ConsensusMatrixRow[] = questions.map((q) => {
    const respondedSet = new Set(q.responses.map((r) => r.expertId));
    totalAnswered += q.responses.length;
    const missingExpertIds = expertIds.filter((id) => !respondedSet.has(id));

    const stanceCounts: Record<ExpertStance, number> = { agree: 0, disagree: 0, neutral: 0 };
    for (const r of q.responses) {
      stanceCounts[r.stance]++;
      if (r.theme) themeFrequency[r.theme] = (themeFrequency[r.theme] ?? 0) + 1;
    }

    const maxStance = (Object.entries(stanceCounts) as Array<[ExpertStance, number]>)
      .sort((a, b) => b[1] - a[1])[0]!;
    const agreementScore = q.responses.length > 0 ? maxStance[1] / q.responses.length : 0;

    let classification: ConsensusMatrixRow["classification"];
    if (expertIds.length === 0 || q.responses.length / expertIds.length < 0.5) {
      classification = "insufficient";
      insufficientCount++;
    } else if (stanceCounts.agree > 0 && stanceCounts.disagree > 0) {
      classification = "contested";
      contestedCount++;
    } else if (agreementScore >= 0.75) {
      classification = "consensus";
      consensusCount++;
    } else {
      classification = "mixed";
    }

    const dissentingViews = classification === "contested"
      ? q.responses.filter((r) => r.stance === "disagree")
      : q.responses.filter((r) => r.stance !== maxStance[0]);

    return {
      questionId: q.questionId,
      questionTitle: q.questionTitle,
      classification,
      agreementScore,
      missingExpertIds,
      dissentingViews,
    };
  });

  const mdLines = [
    "| Question | Classification | Agreement | Missing Experts |",
    "|---|---|---:|---|",
    ...rows.map((r) => `| ${r.questionTitle} | ${r.classification} | ${Math.round(r.agreementScore * 100)}% | ${r.missingExpertIds.join(", ") || "None"} |`),
  ];

  return {
    rows,
    overallCompletionRate: totalSlots > 0 ? totalAnswered / totalSlots : 0,
    consensusCount,
    contestedCount,
    insufficientCount,
    themeFrequency,
    markdownTable: mdLines.join("\n"),
  };
}
