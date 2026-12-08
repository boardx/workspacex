import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const properties = Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`);
  return `{${properties.join(",")}}`;
}

// Keep the normalized projection aligned with the S029 output contract.
export function digestChangeSet({ target, fields }) {
  if (!target || typeof target !== "object" || Array.isArray(target) || !Array.isArray(fields)) {
    throw new TypeError("A change set requires a target and fields.");
  }
  const writable = [];
  for (const row of fields) {
    if (row.status !== "writable") continue;
    const { field, after, currency, contactRef, precondition, approval, origin } = row;
    if (typeof field !== "string" || !Object.hasOwn(row, "after") || !precondition || !approval || !origin) {
      throw new TypeError("Every writable field requires an after value, precondition, approval and origin.");
    }
    writable.push({
      field, after, ...(currency && { currency }), ...(contactRef && { contactRef }),
      precondition, approval, origin,
    });
  }
  writable.sort((a, b) => a.field < b.field ? -1 : a.field > b.field ? 1 : 0);
  const changeSetDigest = createHash("sha256").update(canonical({ target, writable })).digest("hex");
  return { changeSetDigest, changeSetId: `ocs_${changeSetDigest.slice(0, 20)}`, writableCount: writable.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const plan = JSON.parse(readFileSync(0, "utf8"));
  process.stdout.write(JSON.stringify(digestChangeSet(plan)) + "\n");
}
