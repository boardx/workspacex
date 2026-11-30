"use strict";

function classify(page) {
  if (page.status !== null && page.status !== 200) return "excluded-status";
  if (page.indexable === false) return "excluded-indexability";
  if (page.canonicalPath !== null && page.canonicalPath !== page.path) return "excluded-canonical";
  if (page.status === null || page.indexable === null || page.canonicalPath === null) return "incomplete";
  return "eligible";
}

function review(input) {
  const documented = new Set(input.pages.map(page => page.path));
  if (documented.size !== input.pages.length) throw Error("Duplicate documented path");
  const listed = new Set();
  const duplicateListed = new Set();
  for (const path of input.sitemapPaths) {
    if (listed.has(path)) duplicateListed.add(path);
    listed.add(path);
  }
  const pages = input.pages.map(page => ({ path: page.path, listed: listed.has(page.path), state: classify(page) }));
  return {
    pages,
    eligibleMissing: pages.filter(page => !page.listed && page.state === "eligible").map(page => page.path),
    knownInvalidListed: pages.filter(page => page.listed && page.state.startsWith("excluded-")).map(page => page.path),
    undocumentedListed: [...listed].filter(path => !documented.has(path)),
    duplicateListed: [...duplicateListed],
    humanReviewRequired: true,
  };
}

module.exports = { review };
