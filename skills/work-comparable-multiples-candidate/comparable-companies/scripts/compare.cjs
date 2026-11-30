"use strict";

function compare(input) {
  if (new Set(input.peers.map(peer => peer.id)).size !== input.peers.length) throw Error("Duplicate peer identity");
  const peers = input.peers.map(peer => {
    const result = (status, multiple = null) => ({ id: peer.id, status, multiple });
    if (peer.currency !== input.currency || peer.window !== input.window) return result("basis-mismatch");
    if (peer.enterpriseValue === null || peer.revenue === null) return result("missing-data");
    if (peer.enterpriseValue < 0 || peer.revenue <= 0) return result("invalid-amount");
    return result("calculated", peer.enterpriseValue / peer.revenue);
  });
  const included = peers.flatMap(peer => peer.multiple === null ? [] : [peer.multiple]).sort((a, b) => a - b);
  const midpoint = Math.floor(included.length / 2);
  let median = null;
  if (included.length > 0) {
    median = included.length % 2 ? included[midpoint] : (included[midpoint - 1] + included[midpoint]) / 2;
  }
  return { peers, median, includedCount: included.length, humanReviewRequired: true };
}

module.exports = { compare };
