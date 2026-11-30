"use strict";

function normalized(value) {
  return value.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
}

function indexField(pages, field) {
  const index = new Map();
  for (const page of pages) {
    if (page.evidenceRef === null || page[field] === null) continue;
    const key = normalized(page[field]);
    if (!key) continue;
    const ids = index.get(key) ?? [];
    ids.push(page.id);
    index.set(key, ids);
  }
  return index;
}

function inspect(page, field, index) {
  if (page.evidenceRef === null || page[field] === null) return { state: "unknown", duplicates: [] };
  const key = normalized(page[field]);
  if (!key) return { state: "observed-empty", duplicates: [] };
  const duplicates = index.get(key).filter(id => id !== page.id);
  return { state: duplicates.length ? "duplicate" : "distinct", duplicates };
}

function audit(input) {
  if (new Set(input.pages.map(page => page.id)).size !== input.pages.length) throw Error("Duplicate metadata page ID");
  const titles = indexField(input.pages, "title");
  const descriptions = indexField(input.pages, "description");
  return {
    pages: input.pages.map(page => ({
      id: page.id, evidenceRef: page.evidenceRef,
      title: inspect(page, "title", titles), description: inspect(page, "description", descriptions),
    })),
    humanReviewRequired: true,
  };
}

module.exports = { audit };
