"use strict";

const fields = ["language", "focus", "output-format"];

function prepare(input) {
  const preferences = fields.map(field => {
    const rows = input.preferences.filter(item => item.field === field);
    const declared = rows.filter(item => item.source === "self-declared");
    const selected = declared.length ? declared : rows;
    const values = new Set(selected.map(item => item.value));
    let state = "missing";
    if (values.size > 1) state = "conflicting";
    if (values.size === 1) state = declared.length ? "confirmed-input" : "suggestion-only";
    return { field, state, value: values.size === 1 ? [...values][0] : null, refs: [...new Set(selected.map(item => item.ref))] };
  });
  return { preferences, humanReviewRequired: true };
}

module.exports = { prepare };
