"use strict";

function reviewCustomerFacts(input) {
  if (input.syntheticOnly !== true) throw new Error("S021_SYNTHETIC_INPUT_REQUIRED");
  const { subjectRef, topics, observations } = input;
  const scopedTopics = new Set(topics);
  if (scopedTopics.size !== topics.length || new Set(observations.map(row => row.sourceId)).size !== observations.length) {
    throw new Error("S021_DUPLICATE_TOPIC_OR_SOURCE");
  }
  if (observations.some(row => row.subjectRef !== subjectRef || !scopedTopics.has(row.topic))) {
    throw new Error("S021_SUBJECT_OR_TOPIC_MISMATCH");
  }
  if (observations.some(row => row.publishedAt && row.publishedAt > row.retrievedAt)) {
    throw new Error("S021_INVALID_SOURCE_CHRONOLOGY");
  }

  const coverage = topics.map(topic => {
    const observed = observations.filter(row => row.topic === topic);
    const evidence = observed.filter(row => row.readLevel === "full-text");
    const statements = new Set(evidence.map(row => row.statement));
    const firstStatement = evidence[0]?.statement ?? null;
    return {
      topic,
      status: statements.size > 1 ? "conflicting" : statements.size === 1 ? "fact-present" : "no-full-text",
      fact: statements.size === 1 ? firstStatement : null,
      evidence,
      independentGroups: [...new Set(evidence.map(row => row.independentGroup))].sort(),
      excludedSnippetIds: observed.filter(row => row.readLevel === "snippet-only").map(row => row.sourceId),
    };
  });
  return {
    subjectRef, coverage,
    summary: "Review supported synthetic company facts and unresolved coverage.",
    assumptions: ["synthetic-identity-and-observations-only"],
    validation: "checked-subject-scope-and-full-text-coverage",
    riskFlags: ["human-source-review-required"],
    recommendation: "review-conflicts-and-uncovered-topics", humanReviewRequired: true,
  };
}
module.exports = { reviewCustomerFacts };
