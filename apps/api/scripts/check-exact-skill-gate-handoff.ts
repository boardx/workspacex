export interface SkillGateIdentity {
  readonly stableId: string;
  readonly subjectVersionDigest: string;
  readonly suiteDigest: string;
  readonly fixturesDigest: string;
  readonly graderVersion: string;
}

interface ExecutorRegistration {
  readonly identity: SkillGateIdentity;
  readonly executorRef: string;
}

interface ComparatorRecord {
  readonly identity: SkillGateIdentity;
  readonly subjectToolIds: readonly string[];
  readonly comparatorToolIds: readonly string[];
}

export function checkExactSkillGateHandoff(input: {
  readonly expected: SkillGateIdentity;
  readonly report?: SkillGateIdentity;
  readonly registration?: ExecutorRegistration;
  readonly comparator?: ComparatorRecord;
}) {
  const keys = ["stableId", "subjectVersionDigest", "suiteDigest", "fixturesDigest", "graderVersion"] as const;
  const compareIdentity = (candidate: SkillGateIdentity | undefined) =>
    candidate === undefined ? null : keys.filter(key => candidate[key] !== input.expected[key]);
  const reportDifferences = compareIdentity(input.report);
  const registrationDifferences = compareIdentity(input.registration?.identity);
  const comparatorDifferences = compareIdentity(input.comparator?.identity);

  const subjectTools = new Set(input.comparator?.subjectToolIds);
  const comparatorTools = new Set(input.comparator?.comparatorToolIds);
  const missingTools = [...subjectTools].filter(tool => !comparatorTools.has(tool)).sort();
  const extraTools = [...comparatorTools].filter(tool => !subjectTools.has(tool)).sort();

  return {
    report: reportDifferences === null ? "missing" : reportDifferences.length === 0 ? "matches" : "wrong-identity",
    reportDifferences,
    registration: registrationDifferences === null || !input.registration?.executorRef.trim() ? "missing"
      : registrationDifferences.length === 0 ? "matches" : "wrong-identity",
    registrationDifferences,
    comparator: comparatorDifferences === null ? "missing"
      : comparatorDifferences.length > 0 ? "wrong-identity"
      : missingTools.length > 0 || extraTools.length > 0 ? "unequal-declared-tools" : "equal-declared-tools",
    comparatorDifferences,
    missingTools,
    extraTools,
  } as const;
}
