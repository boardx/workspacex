"use strict";

// Generic relational reference for two bounded journal tables.
function review(input) {
  const journal = input.postings.entries;
  const approvals = input.approvals.entries;
  if (new Set(journal.map(row => row.entryId)).size !== journal.length ||
      new Set(approvals.map(row => row.approvalId)).size !== approvals.length) return null;

  const conclusions = journal.map(({ entryId, preparerId, postedAt }) => {
    const joined = approvals.filter(row => row.entryId === entryId);
    const approvalIds = joined.map(row => row.approvalId);
    const [approval] = joined;
    if (joined.length !== 1) return {
      entryId, approvalIds, status: "unknown",
      issues: [joined.length === 0 ? "missing-approval" : "conflicting-approvals"],
    };
    const postingTime = postedAt === null ? null : Date.parse(postedAt);
    const reviewTime = approval.approvedAt === null ? null : Date.parse(approval.approvedAt);
    const comparable = postingTime !== null && reviewTime !== null;
    const issues = [];
    if (preparerId !== null && preparerId === approval.reviewerId) issues.push("self-approval");
    if (comparable && reviewTime > postingTime) issues.push("approved-after-posting");
    const hasException = issues.length > 0;
    if (comparable && reviewTime === postingTime) issues.push("ordering-indeterminate");
    if (!comparable || preparerId === null || approval.reviewerId === null) issues.push("missing-control-evidence");
    return {
      entryId, approvalIds, issues,
      status: hasException ? "exception" : issues.length ? "unknown" : "no-observed-exception",
    };
  });
  return {
    projectId: input.projectId, sources: input.sources, status: "pending-review", humanDecisionRequired: true,
    conclusions, approvalIdsWithoutPosting: approvals.filter(approval =>
      !journal.some(posting => posting.entryId === approval.entryId)).map(approval => approval.approvalId),
  };
}

module.exports = { review };
