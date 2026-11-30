"use strict";

const key = (category, location) => JSON.stringify([category, location]);

function matrix(input) {
  const categories = new Set(input.categories.map(row => row.slug));
  const locations = new Set(input.locations.map(row => row.slug));
  if (categories.size !== input.categories.length || locations.size !== input.locations.length) throw Error("Duplicate dimension slug");
  if (input.excludedPairs.some(pair => !categories.has(pair.category) || !locations.has(pair.location))) {
    throw Error("Exclusion references an unknown dimension");
  }
  const excluded = new Set(input.excludedPairs.map(pair => key(pair.category, pair.location)));
  const occupied = new Set(input.occupiedPaths);
  const candidates = input.categories.flatMap(category => input.locations.map(location => {
    const path = "/" + [input.prefix, category.slug, location.slug].join("/");
    let state = "ready-for-review";
    if (!category.evidenceRef || !location.evidenceRef) state = "missing-evidence";
    if (occupied.has(path)) state = "path-occupied";
    if (excluded.has(key(category.slug, location.slug))) state = "excluded";
    const evidenceRefs = [category.evidenceRef, location.evidenceRef].filter(ref => ref !== null);
    return { category: category.slug, location: location.slug, path, state, evidenceRefs };
  }));
  return { candidates, humanReviewRequired: true };
}

module.exports = { matrix };
