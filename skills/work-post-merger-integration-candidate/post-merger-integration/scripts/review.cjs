"use strict";

function exactSource(expected, actual) {
  return expected.sourceId === actual.sourceId && expected.versionId === actual.versionId &&
    expected.sha256 === actual.sha256 && expected.anchor === actual.anchor;
}

function planIntegrationReview(input) {
  if (input.syntheticOnly !== true) throw new Error("S123_SYNTHETIC_INPUT_REQUIRED");
  const { projectId, planSource, tasks, receipts } = input;
  const taskById = new Map(tasks.map(task => [task.taskId, task]));
  const receiptByTask = new Map(receipts.map(receipt => [receipt.taskId, receipt]));
  if (taskById.size !== tasks.length || receiptByTask.size !== receipts.length ||
      tasks.some(task => new Set(task.prerequisites).size !== task.prerequisites.length ||
        task.prerequisites.some(prerequisite => !taskById.has(prerequisite)))) {
    throw new Error("S123_INVALID_PLAN");
  }
  if (receipts.some(receipt => receipt.projectId !== projectId || !taskById.has(receipt.taskId))) {
    throw new Error("S123_SCOPE_OR_PLAN_MISMATCH");
  }

  const evaluated = new Map();
  const visiting = new Set();
  function evaluate(taskId) {
    if (evaluated.has(taskId)) return evaluated.get(taskId);
    if (visiting.has(taskId)) throw new Error("S123_DEPENDENCY_CYCLE");
    visiting.add(taskId);
    const task = taskById.get(taskId);
    const blockedBy = task.prerequisites.filter(prerequisite => evaluate(prerequisite).status !== "ready-for-review");
    const evidence = receiptByTask.get(taskId)?.evidence ?? null;
    let status = "ready-for-review";
    if (blockedBy.length) status = "prerequisites-held";
    else if (!evidence) status = "evidence-missing";
    else if (!exactSource(task.expectedEvidence, evidence)) status = "evidence-mismatch";
    else if (task.ownerRole === null) status = "owner-role-unknown";
    const result = { ...task, status, blockedBy, observedEvidence: evidence };
    evaluated.set(taskId, result);
    visiting.delete(taskId);
    return result;
  }
  tasks.forEach(task => evaluate(task.taskId));

  return {
    summary: "Review evidence and predecessor holds in this synthetic integration plan.",
    projectId, planSource, tasks: [...evaluated.values()],
    validation: "exact-coordinates-and-dependency-order-checked",
    assumptions: ["synthetic-operational-records-only"],
    riskFlags: ["source-authority-unverified", "review-draft-no-actions"],
    recommendation: "review-gaps-before-manually-assigning-work",
    humanReviewRequired: true,
  };
}

module.exports = { planIntegrationReview };
