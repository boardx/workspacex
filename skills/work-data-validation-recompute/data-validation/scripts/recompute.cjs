'use strict';
const { createHash } = require('node:crypto');

function recompute({ syntheticOnly, claim, definition, snapshot }) {
  if (syntheticOnly !== true) throw new Error('SYNTHETIC_INPUT_REQUIRED');
  const base = {
    definitionRef: claim.definitionRef,
    snapshotRef: null,
    snapshotSha256: null,
    claimedValue: claim.value,
    recomputedValue: null,
    difference: null,
  };
  const unavailable = reason => ({ ...base, status: 'unverifiable', reason });
  if (definition.status === 'missing') return unavailable('definition-missing');
  if (definition.status !== 'synthetic-fixture') return unavailable('definition-unreadable');
  if (definition.ref !== claim.definitionRef) return unavailable('definition-mismatch');
  if (!snapshot) return unavailable('observation-missing');
  if (definition.unit !== claim.unit || snapshot.unit !== claim.unit) return unavailable('unit-mismatch');
  const [start, end] = claim.window.map(Date.parse);
  const sameWindow = window => Date.parse(window[0]) === start && Date.parse(window[1]) === end;
  if (!(start < end) || !sameWindow(definition.window) || !sameWindow(snapshot.window)) {
    return unavailable('window-mismatch');
  }
  const actualDigest = createHash('sha256')
    .update(JSON.stringify([snapshot.ref, snapshot.unit, snapshot.window, snapshot.rows])).digest('hex');
  if (actualDigest !== snapshot.sha256) return unavailable('snapshot-mismatch');
  base.snapshotRef = snapshot.ref;
  base.snapshotSha256 = actualDigest;
  const groups = new Set(definition.groups);
  if (groups.size !== definition.groups.length || snapshot.rows.length !== groups.size ||
      !snapshot.rows.every(([group]) => groups.delete(group))) {
    return unavailable('group-coverage-mismatch');
  }
  const total = snapshot.rows.reduce((sum, [, value]) => sum + BigInt(value), 0n);
  const difference = BigInt(claim.value) - total;
  if (![total, difference].every(n => Number.isSafeInteger(Number(n)))) return unavailable('integer-overflow');
  return {
    ...base,
    status: difference === 0n ? 'match' : 'mismatch',
    reason: null,
    recomputedValue: Number(total),
    difference: Number(difference),
  };
}

module.exports = { recompute };
