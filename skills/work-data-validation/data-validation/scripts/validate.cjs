'use strict';
const { createHash } = require('node:crypto');

function validate(request) {
  if (request.syntheticOnly !== true) throw new Error('SYNTHETIC_INPUT_REQUIRED');
  const datasetIds = new Set();
  let blocked = false;
  const datasets = request.datasets.map(({ datasetId, inlineRows, primaryKey, requiredColumns }) => {
    if (datasetIds.has(datasetId) || new Set(primaryKey).size !== primaryKey.length ||
        new Set(requiredColumns).size !== requiredColumns.length) {
      throw new Error('DUPLICATE_DATASET_OR_COLUMN_DECLARATION');
    }
    datasetIds.add(datasetId);

    const rules = requiredColumns.map(column => newRule('required-value', column));
    const keyRule = newRule('primary-key', null);
    const seenKeys = new Set();
    inlineRows.forEach((row, index) => {
      for (const rule of rules) {
        if (missing(row, rule.column)) recordFailure(rule, index + 1);
      }
      if (primaryKey.some(column => missing(row, column))) {
        recordFailure(keyRule, index + 1);
        return;
      }
      const key = JSON.stringify(primaryKey.map(column => row[column]));
      if (seenKeys.has(key)) recordFailure(keyRule, index + 1);
      seenKeys.add(key);
    });
    // Empty input cannot establish the required schema or primary key.
    blocked ||= inlineRows.length === 0 || [...rules, keyRule].some(rule => rule.failureCount > 0);
    const snapshot = inlineRows.map(row => Object.entries(row).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
    return {
      datasetId,
      rowCount: inlineRows.length,
      snapshotSha256: createHash('sha256').update(JSON.stringify(snapshot)).digest('hex'),
      rules: [...rules, keyRule],
    };
  });
  return { gate: blocked ? 'block' : 'pass', datasets };
}

function missing(row, column) {
  return !Object.hasOwn(row, column) || row[column] === null ||
    (typeof row[column] === 'string' && row[column].trim() === '');
}

function newRule(rule, column) {
  return { rule, column, failureCount: 0, sampleRows: [] };
}

function recordFailure(rule, rowNumber) {
  rule.failureCount++;
  if (rule.sampleRows.length < 50) rule.sampleRows.push(rowNumber);
}

module.exports = { validate };
