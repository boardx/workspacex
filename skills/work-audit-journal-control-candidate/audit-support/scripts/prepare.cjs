"use strict";

function prepare(input) {
  const postings = input.postings.entries;
  const approvals = input.approvals.entries;
  const entries = new Set(postings.map(posting => posting.entryId));
  if (entries.size !== postings.length || new Set(approvals.map(row => row.approvalId)).size !== approvals.length) {
    throw new Error("AUDIT_JOURNAL_DUPLICATE_COORDINATE");
  }

  const approvalsByPosting = new Map();
  const approvalIdsWithoutPosting = [];
  for (const approval of approvals) {
    if (!entries.has(approval.entryId)) {
      approvalIdsWithoutPosting.push(approval.approvalId);
      continue;
    }
    const grouped = approvalsByPosting.get(approval.entryId) ?? [];
    grouped.push(approval);
    approvalsByPosting.set(approval.entryId, grouped);
  }

  const conclusions = postings.map(posting => {
    const related = approvalsByPosting.get(posting.entryId) ?? [];
    const approvalIds = related.map(row => row.approvalId);
    if (!related.length) return { entryId: posting.entryId, status: "unknown", issues: ["missing-approval"], approvalIds };
    if (related.length > 1) return { entryId: posting.entryId, status: "unknown", issues: ["conflicting-approvals"], approvalIds };
    const [approval] = related;
    const issues = [];
    const incomplete = !posting.preparerId || !posting.postedAt || !approval.reviewerId || !approval.approvedAt;
    if (posting.preparerId && posting.preparerId === approval.reviewerId) issues.push("self-approval");
    // Inputs use canonical millisecond UTC instants, so lexicographic order is chronological.
    if (posting.postedAt && approval.approvedAt && approval.approvedAt > posting.postedAt) issues.push("approved-after-posting");
    const simultaneous = posting.postedAt && approval.approvedAt === posting.postedAt;
    const status = issues.length ? "exception" : incomplete || simultaneous ? "unknown" : "no-observed-exception";
    if (simultaneous) issues.push("ordering-indeterminate");
    if (incomplete) issues.push("missing-control-evidence");
    return { entryId: posting.entryId, status, issues, approvalIds };
  });

  return {
    projectId: input.projectId, sources: input.sources, status: "pending-review",
    conclusions, approvalIdsWithoutPosting, humanDecisionRequired: true,
  };
}

module.exports = { prepare };
